/**
 * Sumo Party — Animated Japanese Dojo Startup & Smart Connection Screen
 * Accurate connection stages, bounded exponential backoff, zero duplicate health loops,
 * stops immediately on 404 misconfiguration, and supports clean Retry without page refresh.
 */
(function (global) {
  'use strict';

  var rootEl = null;
  var msgEl = null;
  var subEl = null;
  var pctEl = null;
  var barFillEl = null;
  var actionsEl = null;
  var retryBtn = null;
  var offlineBtn = null;
  var stageBadgeEl = null;

  var initialized = false;
  var dismissed = false;
  var requireWs = true;
  var allowOfflineContinue = false;
  var wsReady = false;
  var backendReady = false;
  var currentPct = 14;
  var retryHandler = null;
  var onOfflineContinueHandler = null;

  var msgRotateTimer = null;
  var wakeTimer = null;
  var offlineOfferTimer = null;
  var timeoutTimer = null;
  var healthRetryTimer = null;
  var healthAbort = null;
  var pollAttempt = 0;
  var MAX_HEALTH_ATTEMPTS = 8;

  var FUN_TIPS = [
    'Warming up the sumo wrestlers...',
    'Sweeping the clay Dohyo ring...',
    'Preparing the battle ring...',
    'Tightening silk Mawashi belts...',
    'Lighting the dojo paper lanterns...'
  ];
  var tipIdx = 0;

  function injectStyles() {
    if (document.getElementById('sumo-loader-styles')) return;
    var st = document.createElement('style');
    st.id = 'sumo-loader-styles';
    st.textContent = [
      '#sumoLoadingScreen {',
      '  position: fixed; inset: 0; z-index: 12000;',
      '  display: flex; align-items: center; justify-content: center; overflow: hidden;',
      '  padding: max(16px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));',
      '  background:',
      '    radial-gradient(ellipse at 50% 24%, rgba(255, 224, 150, 0.28) 0%, transparent 56%),',
      '    repeating-linear-gradient(90deg, rgba(46, 20, 6, 0.22) 0px, rgba(46, 20, 6, 0.22) 2px, transparent 2px, transparent 74px),',
      '    linear-gradient(180deg, #8c562c 0%, #633818 55%, #3d1d09 100%);',
      '  font-family: "Nunito", "Trebuchet MS", Arial, sans-serif;',
      '  transition: opacity 0.34s ease, transform 0.34s ease;',
      '}',
      '#sumoLoadingScreen.is-hiding { opacity: 0; transform: scale(1.025); pointer-events: none; }',
      '#sumoLoadingScreen.hidden { display: none !important; }',
      '.sl-lantern { position: absolute; top: -6px; width: 62px; opacity: 0.92; pointer-events: none; transform-origin: top center; animation: slLanternSway 4.2s ease-in-out infinite alternate; filter: drop-shadow(0 10px 18px rgba(255, 165, 38, 0.4)); }',
      '.sl-lantern-l { left: clamp(14px, 6vw, 72px); }',
      '.sl-lantern-r { right: clamp(14px, 6vw, 72px); animation-delay: -2.1s; }',
      '.sl-petal { position: absolute; top: -18px; width: 12px; height: 9px; border-radius: 70% 10% 70% 10%; background: rgba(255, 198, 220, 0.85); pointer-events: none; animation: slPetalFall 7.5s linear infinite; }',
      '.sl-p1 { left: 16%; animation-delay: 0s; }',
      '.sl-p2 { left: 38%; animation-delay: -2.3s; width: 10px; height: 7px; }',
      '.sl-p3 { left: 66%; animation-delay: -4.1s; }',
      '.sl-p4 { left: 84%; animation-delay: -1.4s; width: 9px; height: 7px; }',
      '.sumo-loader-card {',
      '  position: relative; z-index: 2; width: min(440px, 100%);',
      '  background: linear-gradient(180deg, #fffdf7 0%, #f9ebd1 100%);',
      '  border: 4px solid #32c27b; outline: 3px solid #0f5d39; border-radius: 28px;',
      '  padding: 20px 22px 22px; text-align: center;',
      '  box-shadow: 0 9px 0 #198d56, 0 13px 0 #0f5d39, 0 26px 52px rgba(22, 9, 2, 0.56), inset 0 3px 0 #ffffff;',
      '}',
      '.sl-brand-pill {',
      '  display: inline-flex; align-items: center; gap: 7px; padding: 5px 14px; border-radius: 999px;',
      '  background: linear-gradient(180deg, #ffb42c 0%, #ff7300 100%);',
      '  border: 2.5px solid #8a2c00; color: #fff;',
      '  font-family: "Fredoka", "Trebuchet MS", Arial, sans-serif; font-size: 13px; font-weight: 700; letter-spacing: 0.04em;',
      '  box-shadow: 0 3px 0 #7a2600, inset 0 2px 0 rgba(255,255,255,0.55);',
      '  margin-bottom: 10px;',
      '}',
      '.sl-stage {',
      '  position: relative; width: 170px; height: 134px; margin: 2px auto 8px;',
      '  display: flex; align-items: center; justify-content: center;',
      '}',
      '.sl-dohyo {',
      '  position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%);',
      '  width: 146px; height: 34px; border-radius: 50%;',
      '  background: radial-gradient(ellipse at center, #f3d7a0 0%, #cfa262 72%, #9a6d33 100%);',
      '  border: 3px solid #74491b; box-shadow: 0 5px 0 #56320f, inset 0 2px 0 rgba(255,255,255,0.5);',
      '}',
      '.sl-wrestler {',
      '  position: relative; z-index: 2; width: 104px; height: 104px;',
      '  transform-origin: bottom center; animation: slSumoWarmup 1.05s cubic-bezier(0.37, 0, 0.63, 1) infinite;',
      '}',
      '.sl-leg-l { transform-origin: 40px 84px; animation: slStompL 1.05s ease-in-out infinite; }',
      '.sl-leg-r { transform-origin: 64px 84px; animation: slStompR 1.05s ease-in-out infinite; }',
      '.sl-dust {',
      '  position: absolute; bottom: 16px; width: 16px; height: 10px; border-radius: 50%;',
      '  background: rgba(255, 248, 226, 0.85); pointer-events: none;',
      '}',
      '.sl-dust-l { left: 32px; animation: slDustPopL 1.05s ease-out infinite; }',
      '.sl-dust-r { right: 32px; animation: slDustPopR 1.05s ease-out infinite; }',
      '.sumo-loader-title {',
      '  font-family: "Fredoka", "Trebuchet MS", Arial, sans-serif; font-size: 30px; font-weight: 700;',
      '  color: #ff6b00; text-shadow: 0 2.5px 0 #7a2600; margin: 0 0 6px; line-height: 1.05;',
      '}',
      '.sl-stage-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; padding: 0 2px; }',
      '.sumo-loader-status { font-size: 15px; font-weight: 800; color: #3b2010; text-align: left; }',
      '.sl-pct { font-family: "Fredoka", Arial, sans-serif; font-size: 15px; font-weight: 700; color: #15804d; min-width: 44px; text-align: right; }',
      '.sumo-loader-track {',
      '  position: relative; width: 100%; height: 20px; border-radius: 999px;',
      '  background: #e6d0ac; border: 2.5px solid #198d56;',
      '  box-shadow: inset 0 3px 5px rgba(59, 32, 16, 0.28); overflow: hidden; margin-bottom: 8px;',
      '}',
      '.sumo-loader-fill {',
      '  position: relative; width: 16%; height: 100%; border-radius: 999px;',
      '  background: linear-gradient(90deg, #ff8f1a 0%, #ff6b00 55%, #ffd24a 100%);',
      '  box-shadow: inset 0 2px 0 rgba(255,255,255,0.65), 0 0 12px rgba(255, 145, 26, 0.45);',
      '  transition: width 0.38s cubic-bezier(0.22, 1, 0.36, 1); overflow: hidden;',
      '}',
      '.sumo-loader-fill::after {',
      '  content: ""; position: absolute; inset: 0;',
      '  background: linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.42) 50%, transparent 70%);',
      '  animation: slSheen 1.4s linear infinite;',
      '}',
      '.sumo-loader-fill.is-error { background: linear-gradient(90deg, #ef4444, #b91c1c); }',
      '.sumo-loader-sub { font-size: 12.5px; font-weight: 700; color: #7a5230; min-height: 18px; line-height: 1.4; }',
      '.sl-actions { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }',
      '.sl-actions.hidden { display: none !important; }',
      '.sl-btn {',
      '  display: inline-flex; align-items: center; justify-content: center; width: 100%; padding: 12px 16px;',
      '  border-radius: 15px; cursor: pointer; font-family: "Fredoka", Arial, sans-serif; font-size: 15px; font-weight: 700; color: #fff;',
      '  transition: transform 0.12s ease;',
      '}',
      '.sl-btn-orange { background: linear-gradient(180deg, #ff9e1b 0%, #ff6b00 100%); border: 3px solid #9d3400; box-shadow: 0 5px 0 #7b2d00, inset 0 2px 0 rgba(255,255,255,0.55); }',
      '.sl-btn-mint { background: linear-gradient(180deg, #40d48a 0%, #198d56 100%); border: 3px solid #0f5d39; box-shadow: 0 5px 0 #0c4b2e, inset 0 2px 0 rgba(255,255,255,0.45); }',
      '.sl-btn:active { transform: translateY(3px); box-shadow: 0 2px 0 #5b2200; }',
      '.sl-btn.hidden { display: none !important; }',
      '@keyframes slLanternSway { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }',
      '@keyframes slPetalFall { 0% { transform: translateY(-10px) translateX(0) rotate(0deg); opacity: 0; } 12% { opacity: 0.9; } 100% { transform: translateY(105vh) translateX(48px) rotate(320deg); opacity: 0; } }',
      '@keyframes slSumoWarmup { 0%,100% { transform: translateY(0) scaleY(1); } 25% { transform: translateY(-6px) scaleY(1.03); } 50% { transform: translateY(2px) scaleY(0.95); } 75% { transform: translateY(-5px) scaleY(1.03); } }',
      '@keyframes slStompL { 0%,55%,100% { transform: translateY(0); } 22% { transform: translateY(-8px) rotate(-8deg); } }',
      '@keyframes slStompR { 0%,45%,100% { transform: translateY(0); } 72% { transform: translateY(-8px) rotate(8deg); } }',
      '@keyframes slDustPopL { 0%,40%,100% { transform: scale(0.3); opacity: 0; } 50% { transform: scale(1.1); opacity: 0.85; } 72% { transform: scale(1.5) translateX(-10px); opacity: 0; } }',
      '@keyframes slDustPopR { 0%,85%,100% { transform: scale(1.4) translateX(10px); opacity: 0; } 5% { transform: scale(1.05); opacity: 0.85; } }',
      '@keyframes slSheen { from { transform: translateX(-100%); } to { transform: translateX(100%); } }',
      '@media (max-width: 480px) { .sumo-loader-card { padding: 16px 16px 18px; } .sumo-loader-title { font-size: 26px; } .sl-stage { height: 118px; } .sl-lantern { width: 46px; } }',
      '@media (max-height: 520px) { .sl-stage { height: 92px; transform: scale(0.84); margin: 0 auto 2px; } .sumo-loader-title { font-size: 24px; } }',
      '@media (prefers-reduced-motion: reduce) { .sl-lantern,.sl-petal,.sl-wrestler,.sl-leg-l,.sl-leg-r,.sl-dust,.sumo-loader-fill::after { animation: none !important; } }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function makeMiniLanternSvg(side) {
    return '<svg class="sl-lantern sl-lantern-' + side + '" viewBox="0 0 70 110" aria-hidden="true">'
      + '<line x1="35" y1="0" x2="35" y2="18" stroke="#2c1306" stroke-width="3"/>'
      + '<rect x="19" y="17" width="32" height="8" rx="3" fill="#4e230c"/>'
      + '<ellipse cx="35" cy="54" rx="22" ry="30" fill="#ffae2b" stroke="#6c2909" stroke-width="2.5"/>'
      + '<ellipse cx="28" cy="44" rx="6" ry="13" fill="rgba(255,255,255,0.45)"/>'
      + '<rect x="19" y="82" width="32" height="7" rx="3" fill="#4e230c"/>'
      + '<line x1="35" y1="89" x2="35" y2="104" stroke="#b91c1c" stroke-width="3.5" stroke-linecap="round"/>'
      + '</svg>';
  }

  function makeMascotSvg() {
    return '<svg class="sl-wrestler" viewBox="0 0 104 104" aria-hidden="true">'
      + '<ellipse cx="52" cy="18" rx="10" ry="7" fill="#1e140e"/>'
      + '<circle cx="52" cy="28" r="17" fill="#1e140e"/>'
      + '<circle cx="52" cy="34" r="16" fill="#f1ba8e" stroke="#6c3917" stroke-width="2.4"/>'
      + '<ellipse cx="36" cy="35" rx="3.2" ry="4" fill="#e5a273" stroke="#6c3917" stroke-width="1.6"/>'
      + '<ellipse cx="68" cy="35" rx="3.2" ry="4" fill="#e5a273" stroke="#6c3917" stroke-width="1.6"/>'
      + '<circle cx="46" cy="33" r="2.6" fill="#1c120c"/><circle cx="58" cy="33" r="2.6" fill="#1c120c"/>'
      + '<path d="M 42 28 L 48 30 M 62 28 L 56 30" stroke="#1c120c" stroke-width="2" stroke-linecap="round"/>'
      + '<ellipse cx="42" cy="38" rx="3.2" ry="1.8" fill="rgba(239,68,68,0.35)"/>'
      + '<ellipse cx="62" cy="38" rx="3.2" ry="1.8" fill="rgba(239,68,68,0.35)"/>'
      + '<path d="M 47 40 Q 52 44 57 40" fill="none" stroke="#6c3917" stroke-width="2.2" stroke-linecap="round"/>'
      + '<g class="sl-leg-l"><rect x="33" y="75" width="14" height="19" rx="7" fill="#e8ab7c" stroke="#6c3917" stroke-width="2.2"/></g>'
      + '<g class="sl-leg-r"><rect x="57" y="75" width="14" height="19" rx="7" fill="#e8ab7c" stroke="#6c3917" stroke-width="2.2"/></g>'
      + '<ellipse cx="52" cy="61" rx="26" ry="20" fill="#f1ba8e" stroke="#6c3917" stroke-width="2.5"/>'
      + '<ellipse cx="26" cy="59" rx="9" ry="6.5" fill="#f1ba8e" stroke="#6c3917" stroke-width="2.2" transform="rotate(-18 26 59)"/>'
      + '<ellipse cx="78" cy="59" rx="9" ry="6.5" fill="#f1ba8e" stroke="#6c3917" stroke-width="2.2" transform="rotate(18 78 59)"/>'
      + '<path d="M 27 61 Q 52 72 77 61 L 74 75 Q 52 84 30 75 Z" fill="#ef4444" stroke="#7f1d1d" stroke-width="2.2"/>'
      + '<rect x="44" y="65" width="16" height="13" rx="4" fill="#dc2626" stroke="#7f1d1d" stroke-width="2"/>'
      + '<line x1="48" y1="68" x2="48" y2="79" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>'
      + '<line x1="52" y1="69" x2="52" y2="80" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>'
      + '<line x1="56" y1="68" x2="56" y2="79" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>'
      + '</svg>';
  }

  function ensureMounted() {
    if (rootEl && document.body && document.body.contains(rootEl)) return rootEl;
    if (!document.body) return null;
    injectStyles();

    rootEl = document.createElement('div');
    rootEl.id = 'sumoLoadingScreen';
    rootEl.setAttribute('role', 'status');
    rootEl.setAttribute('aria-live', 'polite');
    rootEl.innerHTML = [
      makeMiniLanternSvg('l'),
      makeMiniLanternSvg('r'),
      '<span class="sl-petal sl-p1"></span><span class="sl-petal sl-p2"></span><span class="sl-petal sl-p3"></span><span class="sl-petal sl-p4"></span>',
      '<div class="sumo-loader-card">',
      '  <div class="sl-brand-pill" id="sumoLoaderStageBadge">SUMO DOJO</div>',
      '  <div class="sl-stage">',
      '    <div class="sl-dohyo"></div>',
      '    <div class="sl-dust sl-dust-l"></div><div class="sl-dust sl-dust-r"></div>',
      makeMascotSvg(),
      '  </div>',
      '  <h2 class="sumo-loader-title">Sumo Party</h2>',
      '  <div class="sl-stage-row">',
      '    <div class="sumo-loader-status" id="sumoLoaderStatus">Initializing game...</div>',
      '    <div class="sl-pct" id="sumoLoaderPct">18%</div>',
      '  </div>',
      '  <div class="sumo-loader-track"><div class="sumo-loader-fill" id="sumoLoaderBar"></div></div>',
      '  <div class="sumo-loader-sub" id="sumoLoaderSub">Preparing the dojo...</div>',
      '  <div class="sl-actions hidden" id="sumoLoaderActions">',
      '    <button type="button" class="sl-btn sl-btn-mint hidden" id="sumoLoaderOfflineBtn">Enter Dojo Now (Play vs AI)</button>',
      '    <button type="button" class="sl-btn sl-btn-orange hidden" id="sumoLoaderRetryBtn">Retry Connection</button>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.insertBefore(rootEl, document.body.firstChild);

    msgEl = rootEl.querySelector('#sumoLoaderStatus');
    subEl = rootEl.querySelector('#sumoLoaderSub');
    pctEl = rootEl.querySelector('#sumoLoaderPct');
    barFillEl = rootEl.querySelector('#sumoLoaderBar');
    stageBadgeEl = rootEl.querySelector('#sumoLoaderStageBadge');
    actionsEl = rootEl.querySelector('#sumoLoaderActions');
    retryBtn = rootEl.querySelector('#sumoLoaderRetryBtn');
    offlineBtn = rootEl.querySelector('#sumoLoaderOfflineBtn');

    retryBtn.addEventListener('click', function () {
      startFlow(true);
    });
    offlineBtn.addEventListener('click', function () {
      dismissWithOfflineBanner();
    });

    rootEl.addEventListener('pointerdown', function () {
      if (global.SumoAudio && typeof global.SumoAudio.unlock === 'function') {
        global.SumoAudio.unlock();
      }
    }, { once: true, passive: true });

    return rootEl;
  }

  function updateProgress(pct, statusText, subText, isError) {
    if (!ensureMounted()) return;
    if (typeof pct === 'number') {
      currentPct = Math.max(currentPct, Math.min(100, Math.round(pct)));
      if (isError) currentPct = 100;
    }
    if (msgEl && statusText) msgEl.textContent = statusText;
    if (subEl && subText !== undefined) subEl.textContent = subText;
    if (pctEl) pctEl.textContent = isError ? '!' : (currentPct + '%');
    if (barFillEl) {
      barFillEl.style.width = Math.max(10, currentPct) + '%';
      barFillEl.classList.toggle('is-error', Boolean(isError));
    }
  }

  function clearTimers() {
    clearInterval(msgRotateTimer);
    clearTimeout(wakeTimer);
    clearTimeout(offlineOfferTimer);
    clearTimeout(timeoutTimer);
    clearTimeout(healthRetryTimer);
    if (healthAbort) {
      try { healthAbort.abort(); } catch (_) {}
      healthAbort = null;
    }
  }

  function showFailureState(titleText, detailText) {
    clearTimers();
    updateProgress(100, titleText, detailText, true);
    if (stageBadgeEl) stageBadgeEl.textContent = 'OFFLINE';
    if (actionsEl) actionsEl.classList.remove('hidden');
    if (retryBtn) retryBtn.classList.remove('hidden');
    if (allowOfflineContinue && offlineBtn) offlineBtn.classList.remove('hidden');
  }

  function hideOverlay() {
    if (dismissed) return;
    dismissed = true;
    clearTimers();
    if (!rootEl) return;
    rootEl.classList.add('is-hiding');
    setTimeout(function () {
      if (rootEl) rootEl.classList.add('hidden');
    }, 340);
  }

  function dismissWithOfflineBanner() {
    if (typeof onOfflineContinueHandler === 'function') {
      try { onOfflineContinueHandler(); } catch (_) {}
    }
    hideOverlay();
  }

  function finishReady() {
    if (dismissed) return;
    updateProgress(100, 'Ready to play!', 'Multiplayer server connected', false);
    if (stageBadgeEl) stageBadgeEl.textContent = 'READY!';
    setTimeout(hideOverlay, 160);
  }

  function checkReadyToDismiss() {
    if (dismissed) return;
    if (requireWs) {
      if (wsReady) finishReady();
    } else if (backendReady) {
      finishReady();
    }
  }

  function pingBackendHealth() {
    if (dismissed) return;
    clearTimeout(healthRetryTimer);

    var healthUrl = (global.SumoConfig && typeof global.SumoConfig.getHealthUrl === 'function')
      ? global.SumoConfig.getHealthUrl()
      : '/health';

    if (typeof AbortController !== 'undefined') healthAbort = new AbortController();
    var abortTimer = setTimeout(function () {
      if (healthAbort) { try { healthAbort.abort(); } catch (_) {} }
    }, 8000);

    fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: healthAbort ? healthAbort.signal : undefined
    })
      .then(function (res) {
        clearTimeout(abortTimer);
        if (res.status === 404) {
          var err404 = new Error('HTTP_404');
          err404.fatal = true;
          throw err404;
        }
        if (!res.ok) throw new Error('HTTP_' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || data.ok === false) throw new Error('SERVER_WARMING');
        backendReady = true;
        if (requireWs && !wsReady) {
          updateProgress(84, 'Establishing secure connection...', 'Preparing the game...', false);
        }
        checkReadyToDismiss();
      })
      .catch(function (err) {
        clearTimeout(abortTimer);
        if (dismissed) return;
        if (err && err.fatal) {
          showFailureState(
            'Multiplayer endpoint not found',
            'Could not find the backend health endpoint. Please check server URL or tap Retry.'
          );
          return;
        }
        pollAttempt++;
        if (pollAttempt < MAX_HEALTH_ATTEMPTS) {
          var delay = Math.min(8000, 2000 * Math.pow(1.4, pollAttempt - 1));
          healthRetryTimer = setTimeout(pingBackendHealth, Math.round(delay));
        } else {
          showFailureState(
            'Multiplayer server is temporarily unavailable',
            allowOfflineContinue
              ? 'Play offline vs AI immediately or tap Retry to reconnect.'
              : 'Could not reach multiplayer server. Tap Retry to try again.'
          );
        }
      });
  }

  function startFlow(isRetry) {
    dismissed = false;
    backendReady = false;
    pollAttempt = 0;
    currentPct = 18;
    clearTimers();
    if (!ensureMounted()) return;

    rootEl.classList.remove('hidden', 'is-hiding');
    if (actionsEl) actionsEl.classList.add('hidden');
    if (retryBtn) retryBtn.classList.add('hidden');
    if (offlineBtn) offlineBtn.classList.add('hidden');
    if (stageBadgeEl) stageBadgeEl.textContent = 'SUMO DOJO';

    updateProgress(22, 'Initializing game...', 'Preparing the dojo...', false);

    if (isRetry && typeof retryHandler === 'function') {
      try { retryHandler(); } catch (_) {}
    }

    if (document.readyState === 'interactive' || document.readyState === 'complete') {
      updateProgress(48, 'Connecting to multiplayer server...', 'Preparing the battle ring...', false);
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        if (!dismissed && !wsReady && !backendReady) {
          updateProgress(48, 'Connecting to multiplayer server...', 'Preparing the battle ring...', false);
        }
      }, { once: true });
    }

    msgRotateTimer = setInterval(function () {
      if (dismissed) return;
      if (!backendReady && !wsReady && subEl) {
        tipIdx = (tipIdx + 1) % FUN_TIPS.length;
        subEl.textContent = FUN_TIPS[tipIdx];
      }
    }, 2600);

    wakeTimer = setTimeout(function () {
      if (dismissed) return;
      if (!(requireWs ? wsReady : backendReady)) {
        updateProgress(
          64,
          'Waking up the game server...',
          allowOfflineContinue
            ? 'Free cloud hosting is waking up — enter now for AI mode or wait for online.'
            : 'Waking up the game server. Connecting automatically...',
          false
        );
      }
    }, 2400);

    if (allowOfflineContinue) {
      offlineOfferTimer = setTimeout(function () {
        if (dismissed || wsReady) return;
        if (actionsEl) actionsEl.classList.remove('hidden');
        if (offlineBtn) offlineBtn.classList.remove('hidden');
      }, 2800);
    }

    timeoutTimer = setTimeout(function () {
      if (dismissed) return;
      var ready = requireWs ? wsReady : backendReady;
      if (!ready) {
        showFailureState(
          'Multiplayer server is temporarily unavailable',
          allowOfflineContinue
            ? 'Play offline vs AI immediately or tap Retry to reconnect online.'
            : 'The server is still starting up or unreachable. Tap Retry to try again.'
        );
      }
    }, allowOfflineContinue ? 16000 : 42000);

    pingBackendHealth();
    checkReadyToDismiss();
  }

  function init(opts) {
    opts = opts || {};
    requireWs = opts.requireWs !== undefined ? Boolean(opts.requireWs) : true;
    allowOfflineContinue = Boolean(opts.allowOfflineContinue);
    retryHandler = typeof opts.onRetry === 'function' ? opts.onRetry : null;
    onOfflineContinueHandler = typeof opts.onOfflineContinue === 'function' ? opts.onOfflineContinue : null;
    if (initialized) {
      checkReadyToDismiss();
      return;
    }
    initialized = true;
    startFlow(false);
  }

  function markWsReady() {
    wsReady = true;
    backendReady = true;
    checkReadyToDismiss();
  }

  function notifyWsDisconnected() {
    wsReady = false;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', clearTimers);
  }

  if (document.body) {
    ensureMounted();
  } else {
    document.addEventListener('DOMContentLoaded', ensureMounted);
  }

  global.SumoLoader = {
    init: init,
    markWsReady: markWsReady,
    notifyWsDisconnected: notifyWsDisconnected,
    retry: function () { startFlow(true); },
    isDismissed: function () { return dismissed; }
  };
})(window);
