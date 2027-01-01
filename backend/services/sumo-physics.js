/**
 * Canonical Deterministic Sumo Party Physics & Match Rules Engine.
 * Shared identically by Node.js server-authoritative room simulation
 * and browser client-side prediction / offline vs-AI simulation.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SumoPhysics = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const ARENA_WIDTH = 500;
  const ARENA_HEIGHT = 420;
  const centerX = 250;
  const centerY = 210;
  const RING_OUT_RADIUS = 180;

  const WALK_STEP = 5.5;
  const CONTACT_SHOVE = 3.6;
  const CONTACT_ADVANCE = 2.4;
  const FRICTION = 0.86;
  const MAX_SPEED = 7.5;
  const SPIN_THRESHOLD = 0.8;
  const SPIN_DEG_PER_TICK = 3.4;
  const CONTACT_DIST = 52;
  const LUNGE_COOLDOWN_MS = 130;
  const PUSH_VISUAL_MS = 160;
  const FIXED_STEP_MS = 1000 / 60;
  const ANGLE_HISTORY_LEN = 48; // ~800ms window at 60 Hz, covers high-ping mobile players

  const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Purple', 'Pink', 'Gold', 'Cyan', 'Orange'];
  const DEFAULT_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#a855f7', '#f472b6', '#fbbf24'];

  const BASE_POS_2 = [
    { x: 170, y: 210, angle: 0 },
    { x: 330, y: 210, angle: 180 }
  ];
  const BASE_POS_4 = [
    { x: 180, y: 140, angle: 0 },
    { x: 320, y: 140, angle: 90 },
    { x: 180, y: 280, angle: 180 },
    { x: 320, y: 280, angle: 270 }
  ];
  const BASE_POS_6 = (function () {
    const pos = [];
    for (let i = 0; i < 6; i++) {
      const deg = -90 + i * 60;
      const rad = (deg * Math.PI) / 180;
      pos.push({
        x: centerX + 115 * Math.cos(rad),
        y: centerY + 115 * Math.sin(rad),
        angle: (deg + 180 + 360) % 360
      });
    }
    return pos;
  })();

  function basePosFor(n) {
    if (n === 2) return BASE_POS_2;
    if (n === 4) return BASE_POS_4;
    return BASE_POS_6;
  }

  function normAngle(a) {
    return ((a % 360) + 360) % 360;
  }

  function absAngleDiff(a, b) {
    return Math.abs(((a - b + 540) % 360) - 180);
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function getDisplayName(sim, index) {
    const raw = (sim.playerNames && sim.playerNames[index]) ? String(sim.playerNames[index]).trim() : '';
    if (!raw || /^P\d+$/i.test(raw) || raw === `Host (P${index + 1})`) {
      const hostIdx = (sim.hostSlot !== null && sim.hostSlot !== undefined)
        ? sim.hostSlot
        : (sim.hostPlaysAsP1 ? 0 : null);
      if (hostIdx !== null && index === hostIdx && sim.hostUsername) {
        return sim.hostUsername;
      }
      return `Player ${index + 1}`;
    }
    return raw;
  }

  function createSim(opts) {
    opts = opts || {};
    const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
    const maxPlayers = Math.min(Math.max(parseInt(opts.maxPlayers, 10) || 2, 2), 6);
    const teamMode = maxPlayers !== 2 && !!opts.teamMode;
    const matchRule = ['rounds', 'time', 'endless'].includes(opts.matchRule) ? opts.matchRule : 'rounds';
    const targetWins = Math.max(1, parseInt(opts.targetWins, 10) || 5);
    const matchDuration = Math.max(10, parseInt(opts.matchDuration, 10) || 60);
    const colors = Array.isArray(opts.colors) && opts.colors.length ? opts.colors.slice(0, 6) : DEFAULT_COLORS.slice();
    const playerNames = Array.isArray(opts.playerNames) ? opts.playerNames.slice(0, maxPlayers) : Array.from({ length: maxPlayers }, (_, i) => `P${i + 1}`);
    const basePos = basePosFor(maxPlayers);

    const players = [];
    for (let i = 0; i < maxPlayers; i++) {
      const bp = basePos[i] || BASE_POS_6[i % 6];
      players.push({
        index: i,
        x: bp.x,
        y: bp.y,
        angle: bp.angle,
        vx: 0,
        vy: 0,
        score: 0,
        eliminated: false,
        lastLunge: 0,
        pushUntil: 0,
        lastAckSeq: 0,
        color: colors[i] || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
        colorName: COLOR_NAMES[i % COLOR_NAMES.length],
        team: teamMode ? (i % 2 === 0 ? 'L' : 'R') : null,
        angleHistory: [bp.angle],
        _lastCollAt: 0,
        _stepSide: false
      });
    }

    return {
      maxPlayers,
      teamMode,
      matchRule,
      targetWins,
      matchDuration,
      timeRemaining: matchRule === 'time' ? matchDuration : null,
      timeMsLeft: matchRule === 'time' ? matchDuration * 1000 : 0,
      colors,
      playerNames,
      hostPlaysAsP1: !!opts.hostPlaysAsP1 || (opts.hostSlot !== null && opts.hostSlot !== undefined),
      hostSlot: (opts.hostSlot !== null && opts.hostSlot !== undefined) ? opts.hostSlot : (opts.hostPlaysAsP1 ? 0 : null),
      hostUsername: opts.hostUsername || '',
      slot0Controller: !!opts.slot0Controller,
      players,
      status: opts.status || 'playing',
      matchOver: false,
      winner: null,
      roundLock: false,
      roundResetAt: 0,
      pendingWinners: null,
      roundStartTime: nowMs,
      tick: 0,
      seq: 0,
      dirtyCritical: false,
      pendingDust: [],
      pendingSfx: [],
      callout: null
    };
  }

  function resetPositions(sim, nowMs) {
    const basePos = basePosFor(sim.maxPlayers);
    sim.roundStartTime = nowMs;
    for (let i = 0; i < sim.players.length; i++) {
      const p = sim.players[i];
      const bp = basePos[i] || BASE_POS_6[i % 6];
      p.x = bp.x;
      p.y = bp.y;
      p.angle = bp.angle;
      p.vx = 0;
      p.vy = 0;
      p.pushUntil = 0;
      p.eliminated = false;
      p.angleHistory = [bp.angle];
    }
    sim.dirtyCritical = true;
  }

  function resetMatch(sim, nowMs) {
    for (const p of sim.players) {
      p.score = 0;
      p.lastLunge = 0;
    }
    sim.matchOver = false;
    sim.winner = null;
    sim.status = 'playing';
    sim.roundLock = false;
    sim.roundResetAt = 0;
    sim.pendingWinners = null;
    sim.timeMsLeft = sim.matchRule === 'time' ? sim.matchDuration * 1000 : 0;
    sim.timeRemaining = sim.matchRule === 'time' ? sim.matchDuration : null;
    sim.callout = 'Scores reset!';
    resetPositions(sim, nowMs);
  }

  function getTouchingOpponents(players, playerIndex) {
    const p1 = players[playerIndex];
    if (!p1 || p1.eliminated) return [];
    const touching = [];
    for (let j = 0; j < players.length; j++) {
      if (j === playerIndex) continue;
      const p2 = players[j];
      if (!p2 || p2.eliminated) continue;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy);
      if (dist < CONTACT_DIST + 4) {
        touching.push({
          player: p2,
          index: j,
          dist,
          nx: dx / (dist || 0.001),
          ny: dy / (dist || 0.001)
        });
      }
    }
    return touching;
  }

  /**
   * Aligns server facing angle with a lag-compensated client angle only if the
   * client's angle is within allowable drift or matches recent authoritative spin history.
   */
  function isValidAimAngle(player, reqAngle) {
    if (absAngleDiff(reqAngle, player.angle) <= 30) return true;
    if (Array.isArray(player.angleHistory)) {
      for (let i = player.angleHistory.length - 1; i >= 0; i--) {
        if (absAngleDiff(reqAngle, player.angleHistory[i]) <= 12) return true;
      }
    }
    return false;
  }

  function applyLunge(sim, index, nowMs, requestedAngle, inputSeq, opts) {
    opts = opts || {};
    if (!sim || sim.matchOver) return { applied: false };
    if (index < 0 || index >= sim.players.length) return { applied: false };
    const p = sim.players[index];
    if (!p || p.eliminated) return { applied: false };

    if (typeof inputSeq === 'number' && inputSeq > p.lastAckSeq) {
      p.lastAckSeq = inputSeq;
    }

    if (!opts.ignoreCooldown && (nowMs - p.lastLunge < LUNGE_COOLDOWN_MS)) {
      return { applied: false, ackOnly: true };
    }

    p.lastLunge = nowMs;
    sim.roundStartTime = 0;

    if (typeof requestedAngle === 'number' && Number.isFinite(requestedAngle)) {
      const reqA = normAngle(requestedAngle);
      if (opts.predictOnly || isValidAimAngle(p, reqA)) {
        p.angle = reqA;
      }
    }

    const rad = (p.angle * Math.PI) / 180;
    const fx = Math.cos(rad);
    const fy = Math.sin(rad);

    // Only opponents in front of the hands get shoved (within about 75 degrees of the facing direction)
    const touching = opts.predictOnly ? [] : getTouchingOpponents(sim.players, index)
      .filter((t) => t.nx * fx + t.ny * fy > 0.25);
    if (touching.length > 0) {
      for (let k = 0; k < touching.length; k++) {
        const opp = touching[k].player;
        opp.vx += fx * CONTACT_SHOVE;
        opp.vy += fy * CONTACT_SHOVE;
        p.vx += fx * CONTACT_ADVANCE;
        p.vy += fy * CONTACT_ADVANCE;
        if (sim.pendingDust.length < 6) {
          sim.pendingDust.push({
            x: Math.round((p.x + opp.x) / 2 + fx * 8),
            y: Math.round((p.y + opp.y) / 2 + fy * 8)
          });
        }
      }
      if (sim.pendingSfx) sim.pendingSfx.push({ k: 'push', i: index });
      sim.dirtyCritical = true;
    } else {
      p.vx += fx * WALK_STEP;
      p.vy += fy * WALK_STEP;
    }

    const speed = Math.hypot(p.vx, p.vy);
    if (speed > MAX_SPEED) {
      p.vx = (p.vx / speed) * MAX_SPEED;
      p.vy = (p.vy / speed) * MAX_SPEED;
    }

    p.pushUntil = nowMs + PUSH_VISUAL_MS;
    if (!opts.predictOnly && touching.length === 0) {
      // Push visual state immediately for crisp lunge animation sync across clients
      sim.dirtyCritical = true;
    }
    return { applied: true, hit: touching.length > 0 };
  }

  function stepSinglePlayerMotion(p, nowMs, inOpeningStance) {
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > MAX_SPEED) {
      p.vx = (p.vx / speed) * MAX_SPEED;
      p.vy = (p.vy / speed) * MAX_SPEED;
    }
    if (speed < SPIN_THRESHOLD && !inOpeningStance) {
      p.angle = (p.angle + SPIN_DEG_PER_TICK) % 360;
    }
    if (p.angleHistory) {
      p.angleHistory.push(p.angle);
      if (p.angleHistory.length > ANGLE_HISTORY_LEN) p.angleHistory.shift();
    }
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= FRICTION;
    p.vy *= FRICTION;
  }

  function declareWinner(sim, title, subtitle) {
    sim.matchOver = true;
    sim.status = 'finished';
    const finalTitle = title.includes('!') || title.includes('Tie') ? title : `${title} Wins!`;
    sim.winner = { title: finalTitle, subtitle };
    sim.callout = 'Match Finished!';
    sim.dirtyCritical = true;
  }

  function checkRoundsWinCondition(sim) {
    if (sim.matchRule !== 'rounds' || sim.matchOver) return false;
    if (sim.teamMode) {
      const teamL = sim.players.filter((p) => p.team === 'L').reduce((s, p) => s + p.score, 0);
      const teamR = sim.players.filter((p) => p.team === 'R').reduce((s, p) => s + p.score, 0);
      if (teamL >= sim.targetWins) {
        declareWinner(sim, 'Team Left Wins!', `First team to reach ${sim.targetWins} round points!`);
        return true;
      }
      if (teamR >= sim.targetWins) {
        declareWinner(sim, 'Team Right Wins!', `First team to reach ${sim.targetWins} round points!`);
        return true;
      }
    } else {
      for (const p of sim.players) {
        if (p.score >= sim.targetWins) {
          const wName = getDisplayName(sim, p.index);
          declareWinner(sim, `${wName} Wins!`, `First to reach ${sim.targetWins} round wins!`);
          return true;
        }
      }
    }
    return false;
  }

  function endMatchByTime(sim) {
    if (sim.matchOver) return;
    if (sim.teamMode) {
      const teamL = sim.players.filter((p) => p.team === 'L').reduce((s, p) => s + p.score, 0);
      const teamR = sim.players.filter((p) => p.team === 'R').reduce((s, p) => s + p.score, 0);
      if (teamL > teamR) declareWinner(sim, 'Team Left Wins!', `Time expired! Won ${teamL} to ${teamR}`);
      else if (teamR > teamL) declareWinner(sim, 'Team Right Wins!', `Time expired! Won ${teamR} to ${teamL}`);
      else declareWinner(sim, "It's a Tie!", `Time expired! Both teams scored ${teamL} points`);
    } else {
      let maxScore = -1;
      let topPlayers = [];
      for (const p of sim.players) {
        if (p.score > maxScore) {
          maxScore = p.score;
          topPlayers = [p];
        } else if (p.score === maxScore) {
          topPlayers.push(p);
        }
      }
      if (topPlayers.length === 1 && maxScore > 0) {
        declareWinner(sim, `${getDisplayName(sim, topPlayers[0].index)} Wins!`, `Time expired! Won with ${maxScore} points`);
      } else if (maxScore <= 0) {
        declareWinner(sim, 'No Winners!', 'Time ran out without any ring outs!');
      } else {
        const names = topPlayers.map((p) => getDisplayName(sim, p.index)).join(' & ');
        declareWinner(sim, `Tie: ${names}!`, `Time expired! Tied with ${maxScore} points each`);
      }
    }
  }

  function handleRingOut(sim, outPlayer, nowMs) {
    outPlayer.eliminated = true;
    outPlayer.vx = 0;
    outPlayer.vy = 0;
    outPlayer.pushUntil = 0;
    const outName = getDisplayName(sim, outPlayer.index);

    if (sim.teamMode) {
      const aliveL = sim.players.filter((p) => !p.eliminated && p.team === 'L');
      const aliveR = sim.players.filter((p) => !p.eliminated && p.team === 'R');
      if (aliveL.length > 0 && aliveR.length > 0) {
        sim.callout = `${outName} out! (${aliveL.length}v${aliveR.length} left)`;
        sim.roundLock = false;
        sim.dirtyCritical = true;
        return;
      }
      const winningTeam = aliveL.length > 0 ? 'L' : (aliveR.length > 0 ? 'R' : (outPlayer.team === 'L' ? 'R' : 'L'));
      sim.pendingWinners = sim.players.filter((p) => p.team === winningTeam).map((p) => p.index);
      sim.roundResetAt = nowMs + 34;
      sim.callout = `${winningTeam === 'L' ? 'Team Left' : 'Team Right'} wins the round!`;
      sim.dirtyCritical = true;
      return;
    }

    const alivePlayers = sim.players.filter((p) => !p.eliminated);
    if (alivePlayers.length > 1) {
      sim.callout = `${outName} out! (${alivePlayers.length} left)`;
      sim.roundLock = false;
      sim.dirtyCritical = true;
      return;
    }

    const winners = alivePlayers.length === 1
      ? alivePlayers
      : sim.players.filter((p) => p.index !== outPlayer.index);
    sim.pendingWinners = winners.map((p) => p.index);
    sim.roundResetAt = nowMs + 34;
    sim.callout = alivePlayers.length === 1
      ? `${getDisplayName(sim, alivePlayers[0].index)} wins the round!`
      : `${outName} pushed out of the ring!`;
    sim.dirtyCritical = true;
  }

  function stepTick(sim, nowMs, dtMs) {
    if (!sim || sim.status !== 'playing' || sim.matchOver) return;
    sim.tick++;

    // Handle scheduled round reset deterministically inside tick loop
    if (sim.roundResetAt && nowMs >= sim.roundResetAt) {
      sim.roundResetAt = 0;
      const winIndices = sim.pendingWinners || [];
      sim.pendingWinners = null;
      if (!sim.matchOver) {
        for (const idx of winIndices) {
          if (sim.players[idx]) sim.players[idx].score++;
        }
        resetPositions(sim, nowMs);
        sim.roundLock = false;
        checkRoundsWinCondition(sim);
      }
      return;
    }

    // Authoritative timed match countdown
    if (sim.matchRule === 'time' && !sim.matchOver) {
      sim.timeMsLeft = Math.max(0, sim.timeMsLeft - (dtMs || FIXED_STEP_MS));
      const nextSec = Math.ceil(sim.timeMsLeft / 1000);
      if (nextSec !== sim.timeRemaining) {
        sim.timeRemaining = nextSec;
        sim.dirtyCritical = true;
      }
      if (sim.timeMsLeft <= 0) {
        endMatchByTime(sim);
        return;
      }
    }

    const inOpeningStance = (sim.roundStartTime > 0) && (nowMs - sim.roundStartTime < 800);
    for (let i = 0; i < sim.players.length; i++) {
      const p = sim.players[i];
      if (!p.eliminated) stepSinglePlayerMotion(p, nowMs, inOpeningStance);
    }

    // Solid body collision & physical separation
    for (let i = 0; i < sim.players.length; i++) {
      const p1 = sim.players[i];
      if (p1.eliminated) continue;
      for (let j = i + 1; j < sim.players.length; j++) {
        const p2 = sim.players[j];
        if (p2.eliminated) continue;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        if (dist < CONTACT_DIST) {
          const nx = dx / dist;
          const ny = dy / dist;
          const relSpeed = Math.hypot(p1.vx - p2.vx, p1.vy - p2.vy);
          const lastColl = Math.max(p1._lastCollAt || 0, p2._lastCollAt || 0);
          if (relSpeed > 1.25 && (nowMs - lastColl) > 360) {
            p1._lastCollAt = nowMs;
            p2._lastCollAt = nowMs;
            if (sim.pendingSfx) sim.pendingSfx.push({ k: relSpeed > 3.6 ? 'coll_heavy' : 'coll' });
          }
          const overlap = CONTACT_DIST - dist;
          p1.x -= nx * overlap * 0.5;
          p1.y -= ny * overlap * 0.5;
          p2.x += nx * overlap * 0.5;
          p2.y += ny * overlap * 0.5;
        }
      }
    }

    if (!sim.roundLock && !sim.matchOver) {
      for (let i = 0; i < sim.players.length; i++) {
        const p = sim.players[i];
        if (p.eliminated) continue;
        const distFromCenter = Math.hypot(p.x - centerX, p.y - centerY);
        if (distFromCenter > RING_OUT_RADIUS) {
          sim.roundLock = true;
          handleRingOut(sim, p, nowMs);
          break;
        }
      }
    }
  }

  function buildSnapshot(sim, nowMs, includeMeta) {
    const compactPlayers = new Array(sim.players.length);
    for (let i = 0; i < sim.players.length; i++) {
      const p = sim.players[i];
      const obj = {
        i: p.index,
        x: round1(p.x),
        y: round1(p.y),
        a: round1(p.angle),
        s: p.score
      };
      if (p.pushUntil && nowMs < p.pushUntil) obj.push = true;
      if (p.eliminated) obj.elim = true;
      if (p.lastAckSeq > 0) obj.ak = p.lastAckSeq;
      if (Math.abs(p.vx) > 0.08 || Math.abs(p.vy) > 0.08) {
        obj.vx = Math.round(p.vx * 20) / 20;
        obj.vy = Math.round(p.vy * 20) / 20;
      }
      compactPlayers[i] = obj;
    }

    const payload = {
      type: 'game_state',
      seq: ++sim.seq,
      ts: Date.now(),
      status: sim.matchOver ? 'finished' : sim.status,
      players: compactPlayers
    };

    if (sim.matchRule === 'time' && typeof sim.timeRemaining === 'number') {
      payload.timeRemaining = sim.timeRemaining;
    }
    if (sim.teamMode) {
      payload.teamL = sim.players.filter((p) => p.team === 'L').reduce((s, p) => s + p.score, 0);
      payload.teamR = sim.players.filter((p) => p.team === 'R').reduce((s, p) => s + p.score, 0);
    }
    if (sim.matchOver && sim.winner) payload.winner = sim.winner;
    if (sim.callout) {
      payload.callout = sim.callout;
      sim.callout = null;
    }
    if (sim.pendingDust && sim.pendingDust.length) {
      payload.dust = sim.pendingDust.splice(0, 6);
    }
    if (sim.pendingSfx && sim.pendingSfx.length) {
      payload.sfx = sim.pendingSfx.splice(0, 6);
    }
    if (includeMeta) {
      payload.playerNames = sim.playerNames.slice(0, sim.maxPlayers);
      payload.colors = sim.colors.slice(0, sim.maxPlayers);
      payload.matchConfig = {
        maxPlayers: sim.maxPlayers,
        teamMode: sim.teamMode,
        matchRule: sim.matchRule,
        targetWins: sim.targetWins,
        matchDuration: sim.matchDuration
      };
    }
    return payload;
  }

  return {
    ARENA_WIDTH,
    ARENA_HEIGHT,
    centerX,
    centerY,
    RING_OUT_RADIUS,
    WALK_STEP,
    CONTACT_SHOVE,
    CONTACT_ADVANCE,
    FRICTION,
    MAX_SPEED,
    SPIN_THRESHOLD,
    SPIN_DEG_PER_TICK,
    CONTACT_DIST,
    LUNGE_COOLDOWN_MS,
    PUSH_VISUAL_MS,
    FIXED_STEP_MS,
    COLOR_NAMES,
    DEFAULT_COLORS,
    basePosFor,
    normAngle,
    absAngleDiff,
    getDisplayName,
    createSim,
    resetPositions,
    resetMatch,
    getTouchingOpponents,
    applyLunge,
    stepSinglePlayerMotion,
    stepTick,
    buildSnapshot
  };
});
