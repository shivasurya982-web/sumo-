/**
 * Sumo Party — Client-Side Prediction, Server Reconciliation, Remote Snapshot Interpolation
 * & Development-Only Network Diagnostics HUD.
 * Shared identically by host.html and controller.html for zero Host/Guest asymmetry.
 */
(function (global) {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function normAngle(a) {
    return ((a % 360) + 360) % 360;
  }

  function lerpAngle(cur, target, t) {
    const diff = ((((target - cur) % 360) + 540) % 360) - 180;
    return normAngle(cur + diff * t);
  }

  function createSession(opts) {
    opts = opts || {};
    const getWs = typeof opts.getWs === 'function' ? opts.getWs : function () { return null; };
    const getStatus = typeof opts.getStatus === 'function' ? opts.getStatus : function () { return 'waiting'; };
    const getMaxPlayers = typeof opts.getMaxPlayers === 'function' ? opts.getMaxPlayers : function () { return 2; };
    const isServerAuth = typeof opts.isServerAuth === 'function' ? opts.isServerAuth : function () { return true; };

    const SNAP_BUFFER_MAX = 28;
    const snapshots = [];
    const predSlots = [];      // Local predicted / smoothed slot states
    const pendingBySlot = [];  // Pending unacknowledged inputs per slot
    const inputSeqBySlot = []; // Strictly monotonic input seq per slot
    const lastLungeAtBySlot = [];

    let lastServerSeq = 0;
    let lastSnapRecvPerf = 0;
    let lastSnapServerTs = 0;
    let monoOffsetMs = null;
    let baseOffsetMs = null;   // Clock offset of the fastest packets (ignores spikes)
    const rttSamples = [];     // Recent pings; the lowest one ignores spikes
    let hasReceivedSnap = false;

    const perf = {
      debugEnabled: new URLSearchParams(global.location.search).get('debug') === '1',
      rttMs: 0,
      prevRttMs: 0,
      jitterMs: 0,
      netJitterMs: 0,
      fps: 0,
      rxHz: 0,
      txHz: 0,
      rxCount: 0,
      txCount: 0,
      staleDropped: 0,
      snapExpected: 0,
      snapMissed: 0,
      packetLossPct: 0,
      inputAckMs: 0,
      reconcileCount: 0,
      reconcileHz: 0,
      snapshotAgeMs: 0,
      interpDelayMs: 46,
      bufferedBytes: 0,
      wsState: 'CLOSED',
      reconnectCount: 0,
      serverPerf: null,
      _winStart: performance.now(),
      _winRx: 0,
      _winTx: 0,
      _winRecon: 0,
      _winFrames: 0,
      _lossWinStart: performance.now(),
      _lossWinExp: 0,
      _lossWinMiss: 0
    };

    if (global.SumoPerf) {
      Object.assign(perf, {
        debugEnabled: perf.debugEnabled || !!global.SumoPerf.debugEnabled
      });
    }
    global.SumoPerf = perf;

    function reset() {
      snapshots.length = 0;
      predSlots.length = 0;
      pendingBySlot.length = 0;
      inputSeqBySlot.length = 0;
      lastLungeAtBySlot.length = 0;
      lastServerSeq = 0;
      lastSnapRecvPerf = 0;
      lastSnapServerTs = 0;
      monoOffsetMs = null;
      baseOffsetMs = null;
      hasReceivedSnap = false;
    }

    function ensureSlotState(idx, fallbackPlayer) {
      if (!predSlots[idx]) {
        const bp = fallbackPlayer || { x: 250, y: 210, a: 0, vx: 0, vy: 0, s: 0, elim: false };
        predSlots[idx] = {
          x: bp.x,
          y: bp.y,
          a: bp.a,
          vx: bp.vx || 0,
          vy: bp.vy || 0,
          pushUntil: 0,
          elim: !!bp.elim,
          errX: 0,
          errY: 0,
          rx: -999,
          ry: -999,
          ra: -999,
          rpush: false,
          relim: false,
          _stepSide: false
        };
      }
      return predSlots[idx];
    }

    function predictLunge(playerIndex, nowPerf, optsLunge) {
      optsLunge = optsLunge || {};
      const P = global.SumoPhysics;
      const cooldown = P ? P.LUNGE_COOLDOWN_MS : 130;
      const lastAt = lastLungeAtBySlot[playerIndex] || 0;
      if (nowPerf - lastAt < cooldown - 4) return null;
      lastLungeAtBySlot[playerIndex] = nowPerf;

      const seq = (inputSeqBySlot[playerIndex] || 0) + 1;
      inputSeqBySlot[playerIndex] = seq;

      const slot = predSlots[playerIndex];
      const aimAngle = slot ? normAngle(slot.a) : 0;

      if (!pendingBySlot[playerIndex]) pendingBySlot[playerIndex] = [];
      const queue = pendingBySlot[playerIndex];
      queue.push({ seq: seq, angle: aimAngle, at: nowPerf });
      if (queue.length > 24) queue.shift();

      let nearOpp = false;
      if (slot && !slot.elim && P) {
        const rad = (aimAngle * Math.PI) / 180;
        const fx = Math.cos(rad);
        const fy = Math.sin(rad);
        const maxP = getMaxPlayers();

        for (let j = 0; j < maxP; j++) {
          if (j === playerIndex) continue;
          const opp = predSlots[j];
          if (opp && !opp.elim && Math.hypot(opp.x - slot.x, opp.y - slot.y) < P.CONTACT_DIST + 5 &&
              (opp.x - slot.x) * fx + (opp.y - slot.y) * fy > 0.25 * Math.hypot(opp.x - slot.x, opp.y - slot.y)) {
            nearOpp = true;
            break;
          }
        }

        const stepImpulse = nearOpp ? P.CONTACT_ADVANCE : P.WALK_STEP;
        slot.vx += fx * stepImpulse;
        slot.vy += fy * stepImpulse;
        const spd = Math.hypot(slot.vx, slot.vy);
        if (spd > P.MAX_SPEED) {
          slot.vx = (slot.vx / spd) * P.MAX_SPEED;
          slot.vy = (slot.vy / spd) * P.MAX_SPEED;
        }
        slot.pushUntil = nowPerf + P.PUSH_VISUAL_MS;
      } else if (slot && !slot.elim) {
        slot.pushUntil = nowPerf + 160;
      }

      // Immediate audio feedback for local player regardless of RTT
      if (!optsLunge.muteSfx && global.SumoAudio && slot && !slot.elim) {
        if (nearOpp) {
          global.SumoAudio.playSfx('push_impact');
          if (Math.random() < 0.3) {
            setTimeout(function () { if (global.SumoAudio) global.SumoAudio.playSfx('char_effort'); }, 45);
          }
        } else {
          slot._stepSide = !slot._stepSide;
          global.SumoAudio.playSfx(slot._stepSide ? 'step_left' : 'step_right');
        }
      }

      const ws = getWs();
      if (ws && ws.readyState === 1) {
        const pkt = {
          type: 'lunge',
          seq: seq,
          a: Math.round(aimAngle * 10) / 10
        };
        if (typeof optsLunge.sendIndex === 'number') pkt.index = optsLunge.sendIndex;
        ws.send(JSON.stringify(pkt));
        perf.txCount++;
        perf._winTx++;
      }

      return { seq: seq, angle: aimAngle, nearOpp: nearOpp };
    }

    function reconcileOwnedSlot(serverP, nowPerf, serverTs) {
      const P = global.SumoPhysics;
      const idx = serverP.i;
      const slot = ensureSlotState(idx, serverP);
      const isOut = !!serverP.elim;

      // Drop acknowledged inputs and measure real client-to-server-to-client Input Ack RTT
      const ackSeq = typeof serverP.ak === 'number' ? serverP.ak : 0;
      const q = pendingBySlot[idx];
      if (q && ackSeq > 0) {
        let lastAckedAt = 0;
        while (q.length && q[0].seq <= ackSeq) {
          lastAckedAt = q.shift().at;
        }
        if (lastAckedAt > 0) {
          const sampleAck = Math.max(1, Math.round(nowPerf - lastAckedAt));
          perf.inputAckMs = perf.inputAckMs ? Math.round(perf.inputAckMs * 0.65 + sampleAck * 0.35) : sampleAck;
        }
      }

      // Compare the server with where we predicted ourselves one round trip ago.
      // (Comparing with our present position would drag the wrestler backwards.)
      const hist = slot.hist || (slot.hist = []);
      // Use the server's own timestamp, so a late snapshot is compared with an older position.
      const rtt = rttSamples.length
        ? Math.min.apply(null, rttSamples)
        : 150;
      const target = Math.min(nowPerf, serverTs + baseOffsetMs - rtt);
      // A push made before that moment but not yet seen by the server (slow upload):
      // the server position is out of date, so do not pull the wrestler back to it.
      const waitingForServer = !!(q && q.some(function (inp) {
        return inp.at <= target && nowPerf - inp.at < 3000;
      }));
      let past = null;
      for (let k = hist.length - 1; k >= 0; k--) {
        past = hist[k];
        if (past.t <= target) break;
      }

      const prevElim = slot.elim;
      slot.elim = isOut;
      const dx = past ? serverP.x - past.x : 0;
      const dy = past ? serverP.y - past.y : 0;

      if (!hasReceivedSnap || !past || isOut || prevElim || Math.hypot(dx, dy) > 60) {
        slot.x = serverP.x;
        slot.y = serverP.y;
        slot.a = serverP.a;
        slot.vx = serverP.vx || 0;
        slot.vy = serverP.vy || 0;
        slot.errX = 0;
        slot.errY = 0;
        hist.length = 0;
      } else if (waitingForServer) {
        slot.errX = 0;
        slot.errY = 0;
      } else {
        // Ignore tiny differences, correct real ones gradually
        const off = Math.hypot(dx, dy) >= 1.5;
        slot.errX = off ? dx : 0;
        slot.errY = off ? dy : 0;
        if (off) {
          perf.reconcileCount++;
          perf._winRecon++;
        }
        const angDiff = ((((serverP.a - past.a) % 360) + 540) % 360) - 180;
        if (Math.abs(angDiff) > 6) {
          const fix = angDiff * 0.15;
          slot.a = normAngle(slot.a + fix);
          for (let k = 0; k < hist.length; k++) hist[k].a = normAngle(hist[k].a + fix);
        }
      }

      if (serverP.push) {
        slot.pushUntil = Math.max(slot.pushUntil || 0, nowPerf + 110);
      }
    }

    function onSnapshot(state, ownedSet) {
      if (!state || !Array.isArray(state.players)) return false;
      const recvPerf = performance.now();
      perf.rxCount++;
      perf._winRx++;

      const seq = typeof state.seq === 'number' ? state.seq : 0;
      if (seq > 0) {
        const isMatchReset = seq <= 3 && lastServerSeq > 20;
        if (!isMatchReset && seq <= lastServerSeq) {
          perf.staleDropped++;
          return false;
        }
        if (!isMatchReset && lastServerSeq > 0) {
          const gap = seq - lastServerSeq;
          perf.snapExpected += gap;
          perf._lossWinExp += gap;
          if (gap > 1) {
            perf.snapMissed += (gap - 1);
            perf._lossWinMiss += (gap - 1);
          }
        } else {
          perf.snapExpected += 1;
          perf._lossWinExp += 1;
        }
        lastServerSeq = seq;
      }

      const serverTs = typeof state.ts === 'number' ? state.ts : Date.now();
      if (lastSnapRecvPerf > 0 && lastSnapServerTs > 0 && serverTs > lastSnapServerTs) {
        const dtServer = serverTs - lastSnapServerTs;
        const dtLocal = recvPerf - lastSnapRecvPerf;
        const netJitterSample = Math.abs(dtLocal - dtServer);
        perf.netJitterMs = perf.netJitterMs
          ? (perf.netJitterMs * 0.85 + netJitterSample * 0.15)
          : Math.min(40, netJitterSample);
      }

      const rawOffset = recvPerf - serverTs;
      if (monoOffsetMs === null || Math.abs(rawOffset - monoOffsetMs) > 600) {
        monoOffsetMs = rawOffset;
      } else {
        // Track fast arrivals slightly more closely so delayed spikes don't push baseline forward
        const alpha = rawOffset < monoOffsetMs ? 0.15 : 0.03;
        monoOffsetMs = monoOffsetMs + (rawOffset - monoOffsetMs) * alpha;
      }

      if (baseOffsetMs === null || rawOffset < baseOffsetMs) baseOffsetMs = rawOffset;
      else baseOffsetMs += (rawOffset - baseOffsetMs) * 0.002;

      lastSnapRecvPerf = recvPerf;
      lastSnapServerTs = serverTs;

      const monoTs = serverTs + monoOffsetMs;
      const byIdx = [];
      for (let i = 0; i < state.players.length; i++) {
        const sp = state.players[i];
        byIdx[sp.i] = sp;
        if (ownedSet && ownedSet.has(sp.i) && isServerAuth()) {
          reconcileOwnedSlot(sp, recvPerf, serverTs);
        } else {
          ensureSlotState(sp.i, sp);
        }
      }

      snapshots.push({
        seq: seq,
        monoTs: monoTs,
        recvPerf: recvPerf,
        status: state.status || 'playing',
        byIdx: byIdx
      });
      if (snapshots.length > SNAP_BUFFER_MAX) snapshots.shift();
      hasReceivedSnap = true;
      updatePerfWindow(recvPerf);
      return true;
    }

    function onPongRtt(msg) {
      if (!msg || typeof msg.t !== 'number') return 0;
      const rtt = Math.max(1, Date.now() - msg.t);
      if (perf.prevRttMs > 0) {
        const diff = Math.abs(rtt - perf.prevRttMs);
        perf.jitterMs = Math.round((perf.jitterMs ? (perf.jitterMs * 0.8 + diff * 0.2) : diff) * 10) / 10;
      }
      perf.prevRttMs = rtt;
      perf.rttMs = rtt;
      rttSamples.push(rtt);
      if (rttSamples.length > 5) rttSamples.shift();
      if (msg.perf) perf.serverPerf = msg.perf;
      updatePerfWindow(performance.now());
      return rtt;
    }

    function sampleFrame(nowPerf, ownedSet, lastDtMs) {
      const P = global.SumoPhysics;
      const dt = clamp(lastDtMs || 16.67, 4, 50);
      const frames = dt / 16.6667;
      perf._winFrames++;

      if (lastSnapRecvPerf > 0) {
        perf.snapshotAgeMs = Math.round(nowPerf - lastSnapRecvPerf);
      }

      const maxP = getMaxPlayers();
      const status = getStatus();
      const jitterForDelay = Math.max(perf.netJitterMs || 0, perf.jitterMs || 0);
      const interpDelay = clamp(44 + jitterForDelay * 1.25, 38, 115);
      perf.interpDelayMs = Math.round(interpDelay);
      const renderTime = nowPerf - interpDelay;

      // Find bracketing snapshots [s0, s1] for smooth remote interpolation
      let s0 = null;
      let s1 = null;
      if (snapshots.length >= 2) {
        for (let i = snapshots.length - 1; i >= 1; i--) {
          if (snapshots[i - 1].monoTs <= renderTime && snapshots[i].monoTs >= renderTime) {
            s0 = snapshots[i - 1];
            s1 = snapshots[i];
            break;
          }
        }
        if (!s0) {
          if (renderTime < snapshots[0].monoTs) {
            s0 = snapshots[0];
            s1 = snapshots[1];
          } else {
            s0 = snapshots[snapshots.length - 2];
            s1 = snapshots[snapshots.length - 1];
          }
        }
      } else if (snapshots.length === 1) {
        s0 = snapshots[0];
        s1 = snapshots[0];
      }

      const out = [];
      const corrBlend = 1 - Math.exp(-dt * 0.008);

      for (let i = 0; i < maxP; i++) {
        const slot = ensureSlotState(i);
        const isOwned = !!(ownedSet && ownedSet.has(i) && isServerAuth());

        if (isOwned && status === 'playing' && !slot.elim) {
          // Local prediction step
          const spd = Math.hypot(slot.vx, slot.vy);
          const spinThr = P ? P.SPIN_THRESHOLD : 0.8;
          const spinRate = P ? P.SPIN_DEG_PER_TICK : 3.4;
          const fric = P ? P.FRICTION : 0.86;
          if (spd < spinThr) {
            slot.a = normAngle(slot.a + spinRate * frames);
          }
          slot.x += slot.vx * frames;
          slot.y += slot.vy * frames;
          const damp = Math.pow(fric, frames);
          slot.vx *= damp;
          slot.vy *= damp;

          // Prevent ghosting inside nearby opponents during prediction
          const contactDist = P ? P.CONTACT_DIST : 52;
          for (let j = 0; j < maxP; j++) {
            if (j === i) continue;
            const opp = predSlots[j];
            if (!opp || opp.elim) continue;
            const dx = slot.x - opp.x;
            const dy = slot.y - opp.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            if (dist < contactDist) {
              const pushOut = (contactDist - dist) * 0.65;
              slot.x += (dx / dist) * pushOut;
              slot.y += (dy / dist) * pushOut;
            }
          }

          // Smooth reconciliation error absorption (zero sudden snap)
          if (slot.errX || slot.errY) {
            const stepX = slot.errX * corrBlend;
            const stepY = slot.errY * corrBlend;
            slot.x += stepX;
            slot.y += stepY;
            slot.errX -= stepX;
            slot.errY -= stepY;
            // Keep history in step so the same error is not corrected twice
            const h = slot.hist || [];
            for (let k = 0; k < h.length; k++) { h[k].x += stepX; h[k].y += stepY; }
            if (Math.hypot(slot.errX, slot.errY) < 0.25) {
              slot.errX = 0;
              slot.errY = 0;
            }
          }

          const hs = slot.hist || (slot.hist = []);
          hs.push({ t: nowPerf, x: slot.x, y: slot.y, a: slot.a });
          if (hs.length > 360) hs.shift(); // 3 s even on 120 Hz phones

          out[i] = {
            i: i,
            x: slot.x,
            y: slot.y,
            a: slot.a,
            push: nowPerf < (slot.pushUntil || 0),
            elim: !!slot.elim
          };
          continue;
        }

        // Smooth timestamped snapshot interpolation for remote wrestlers
        if (s0 && s1) {
          const p0 = s0.byIdx[i];
          const p1 = s1.byIdx[i] || p0;
          if (p1) {
            const isOut = !!p1.elim;
            let ix = p1.x;
            let iy = p1.y;
            let ia = p1.a;
            const isPush = !!p1.push || (nowPerf < (slot.pushUntil || 0));

            if (p0 && s1 !== s0 && renderTime <= s1.monoTs && !(p0.elim && !p1.elim) && Math.hypot(p1.x - p0.x, p1.y - p0.y) < 95) {
              const span = Math.max(1, s1.monoTs - s0.monoTs);
              const t = clamp((renderTime - s0.monoTs) / span, 0, 1);
              ix = p0.x + (p1.x - p0.x) * t;
              iy = p0.y + (p1.y - p0.y) * t;
              ia = lerpAngle(p0.a, p1.a, t);
            } else if (!isOut && renderTime > s1.monoTs) {
              // Brief bounded velocity-aware extrapolation only if snapshot arrived slightly late (max 85ms)
              const overMs = Math.min(85, renderTime - s1.monoTs);
              const overFrames = overMs / 16.6667;
              const vx = typeof p1.vx === 'number' ? p1.vx : 0;
              const vy = typeof p1.vy === 'number' ? p1.vy : 0;
              const speed = Math.hypot(vx, vy);
              ix = clamp(p1.x + vx * overFrames * 0.72, 12, 488);
              iy = clamp(p1.y + vy * overFrames * 0.72, 12, 408);
              if (status === 'playing' && speed < 0.8) {
                ia = normAngle(p1.a + 3.4 * overFrames);
              }
            }

            // Smooth tiny delta onto rendered slot to eliminate any extrapolation step seam
            const jump = Math.hypot(ix - slot.x, iy - slot.y);
            if (!hasReceivedSnap || jump > 85 || (slot.elim && !isOut)) {
              slot.x = ix;
              slot.y = iy;
              slot.a = ia;
            } else {
              const alpha = clamp(1 - Math.exp(-dt * 0.042), 0.2, 1);
              slot.x += (ix - slot.x) * alpha;
              slot.y += (iy - slot.y) * alpha;
              slot.a = lerpAngle(slot.a, ia, clamp(1 - Math.exp(-dt * 0.055), 0.25, 1));
            }
            slot.elim = isOut;
            if (p1.push) slot.pushUntil = Math.max(slot.pushUntil || 0, nowPerf + 100);

            out[i] = {
              i: i,
              x: slot.x,
              y: slot.y,
              a: slot.a,
              push: isPush,
              elim: isOut
            };
            continue;
          }
        }

        out[i] = {
          i: i,
          x: slot.x,
          y: slot.y,
          a: slot.a,
          push: nowPerf < (slot.pushUntil || 0),
          elim: !!slot.elim
        };
      }

      updatePerfWindow(nowPerf);
      return out;
    }

    function updatePerfWindow(nowPerf) {
      const ws = getWs();
      if (ws) {
        const states = ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'];
        perf.wsState = states[ws.readyState] || 'CLOSED';
        perf.bufferedBytes = ws.bufferedAmount || 0;
      } else {
        perf.wsState = 'CLOSED';
        perf.bufferedBytes = 0;
      }

      if (nowPerf - perf._winStart >= 1000) {
        const sec = (nowPerf - perf._winStart) / 1000;
        perf.rxHz = Math.round(perf._winRx / sec);
        perf.txHz = Math.round(perf._winTx / sec);
        perf.reconcileHz = Math.round(perf._winRecon / sec);
        perf.fps = Math.round(perf._winFrames / sec);
        perf._winStart = nowPerf;
        perf._winRx = 0;
        perf._winTx = 0;
        perf._winRecon = 0;
        perf._winFrames = 0;
      }

      if (nowPerf - perf._lossWinStart >= 3000) {
        if (perf._lossWinExp > 0) {
          perf.packetLossPct = Math.round((perf._lossWinMiss / perf._lossWinExp) * 1000) / 10;
        } else {
          perf.packetLossPct = 0;
        }
        perf._lossWinStart = nowPerf;
        perf._lossWinExp = 0;
        perf._lossWinMiss = 0;
      }

      renderHud(nowPerf);
    }

    function renderHud(nowPerf) {
      if (typeof nowPerf !== 'number') nowPerf = performance.now();
      let hud = global.document && global.document.getElementById('sumoNetDebugHud');
      if (!perf.debugEnabled) {
        if (hud) hud.classList.add('hidden');
        return;
      }
      if (!global.document || !global.document.body) return;
      if (!hud) {
        hud = global.document.createElement('div');
        hud.id = 'sumoNetDebugHud';
        hud.style.cssText = [
          'position:fixed;bottom:8px;left:8px;z-index:9990;',
          'background:rgba(12,10,8,0.88);border:1.5px solid #f59e0b;border-radius:10px;',
          'padding:7px 10px;font:600 11px/1.45 "JetBrains Mono",monospace;color:#86efac;',
          'pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,0.45);max-width:94vw;'
        ].join('');
        global.document.body.appendChild(hud);
      }
      hud.classList.remove('hidden');
      const sp = perf.serverPerf;
      const srvLine = sp
        ? ` | SRV ${sp.tickHz || 60}Hz (${sp.avgTickMs || 0}ms avg/${sp.maxTickMs || 0}ms max) | SrvSnap:${sp.snapHz || 0}Hz | Skip:${sp.congestedSkipped || 0}`
        : '';
      hud.textContent =
        `[NET DEV] WS:${perf.wsState} Buf:${perf.bufferedBytes}B | FPS:${perf.fps} | ` +
        `RTT:${perf.rttMs}ms Ack:${perf.inputAckMs}ms Jit:${perf.jitterMs}ms Loss:${perf.packetLossPct}% | ` +
        `RX:${perf.rxHz}Hz (age:${perf.snapshotAgeMs}ms, interp:${perf.interpDelayMs}ms) TX:${perf.txHz}/s Recon:${perf.reconcileHz}/s | ` +
        `Stale:${perf.staleDropped} Reconn:${perf.reconnectCount}${srvLine}`;
    }

    function toggleDebug() {
      perf.debugEnabled = !perf.debugEnabled;
      renderHud(performance.now());
      return perf.debugEnabled;
    }

    return {
      perf: perf,
      reset: reset,
      predictLunge: predictLunge,
      onSnapshot: onSnapshot,
      onPongRtt: onPongRtt,
      sampleFrame: sampleFrame,
      updatePerfWindow: updatePerfWindow,
      renderHud: renderHud,
      toggleDebug: toggleDebug
    };
  }

  global.SumoNetSync = {
    createSession: createSession
  };
})(window);
