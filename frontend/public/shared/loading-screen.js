/**
 * Sumo Party — Minimal Cinematic Dojo Loading Screen
 * Strictly renders TWO visual components during loading:
 *   1. Full-screen Japanese Sumo Dojo background image (/assets/dojo-loading-bg.webp)
 *   2. One thin horizontal orange-to-gold loading line (~88% down) with percentage beside it (0% -> 100%)
 * Preserves real milestone tracking, backend /health check, WebSocket readiness, and retry recovery.
 */
(function (global) {
  'use strict';

  var BG_URL = '/assets/dojo-loading-bg.webp';

  var rootEl = null;
  var barWrapEl = null;
  var pctEl = null;
  var barFillEl = null;
  var trackEl = null;
  var errorBoxEl = null;

  var initialized = false;
  var dismissed = false;
  var failed = false;
  var requireWs = true;
  var allowOfflineContinue = false;
  var wsReady = false;
  var backendReady = false;
  var domReady = false;
  var bgLoaded = false;
  var currentPct = 0;

  var retryHandler = null;
  var onOfflineContinueHandler = null;
  var timeoutTimer = null;
  var healthRetryTimer = null;
  var healthAbort = null;
  var pollAttempt = 0;
  var MAX_HEALTH_ATTEMPTS = 8;

  function injectStyles() {
    if (document.getElementById('sumo-loader-styles')) return;
    var st = document.createElement('style');
    st.id = 'sumo-loader-styles';
    st.textContent = [
      '#sumoLoadingScreen {',
      '  position: fixed; inset: 0; width: 100%; height: 100vh; height: 100dvh; z-index: 12000; overflow: hidden;',
      '  background-color: #2b1004;',
      '  background-image: url("' + BG_URL + '"), linear-gradient(180deg, #9a4515 0%, #5c250b 55%, #240c03 100%);',
      '  background-position: center center, center center;',
      '  background-size: cover, cover;',
      '  background-repeat: no-repeat, no-repeat;',
      '  font-family: "Fredoka", "Trebuchet MS", Arial, sans-serif;',
      '  opacity: 1;',
      '  transition: opacity 0.36s ease;',
      '}',
      '#sumoLoadingScreen.is-hiding { opacity: 0; pointer-events: none; }',
      '#sumoLoadingScreen.hidden { display: none !important; }',

      /* Falling Sakura / Rose Petals (matching dashboard .dojo-petals) */
      '.sl-petals {',
      '  position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 2;',
      '}',
      '.sl-petal {',
      '  position: absolute; top: -20px; width: 12px; height: 8px;',
      '  border-radius: 80% 10% 80% 10%;',
      '  background: linear-gradient(135deg, #ffe4ef 0%, #ff9ec2 100%);',
      '  box-shadow: 0 1px 3px rgba(70, 20, 40, 0.28);',
      '  opacity: 0;',
      '  animation: slPetalDrift 14s linear infinite;',
      '}',
      '.sl-petal.p1 { left: 10%; animation-delay: -1s; animation-duration: 13s; }',
      '.sl-petal.p2 { left: 24%; animation-delay: -4.5s; animation-duration: 16s; width: 11px; height: 7px; }',
      '.sl-petal.p3 { left: 39%; animation-delay: -8s; animation-duration: 14s; }',
      '.sl-petal.p4 { left: 54%; animation-delay: -2.5s; animation-duration: 15s; width: 13px; height: 9px; }',
      '.sl-petal.p5 { left: 68%; animation-delay: -10s; animation-duration: 12.5s; }',
      '.sl-petal.p6 { left: 82%; animation-delay: -6s; animation-duration: 15.5s; width: 10px; height: 7px; }',
      '.sl-petal.p7 { left: 91%; animation-delay: -11.5s; animation-duration: 13.5s; }',
      '.sl-petal.p8 { left: 16%; animation-delay: -7s; animation-duration: 17s; width: 13px; height: 8px; }',
      '@keyframes slPetalDrift {',
      '  0% { opacity: 0; transform: translate3d(0, -10px, 0) rotate(0deg); }',
      '  12% { opacity: 0.82; }',
      '  85% { opacity: 0.72; }',
      '  100% { opacity: 0; transform: translate3d(-90px, 98vh, 0) rotate(260deg); }',
      '}',

      /* Centered Sumo Party Logo Medallion (matching dashboard emblem) */
      '.sl-logo-center {',
      '  position: absolute; left: 50%; top: 47%; transform: translate(-50%, -50%);',
      '  z-index: 3; pointer-events: none; overflow: hidden;',
      '  width: clamp(114px, 14vw, 152px); height: clamp(114px, 14vw, 152px);',
      '  border-radius: 50%; padding: 10px;',
      '  background: linear-gradient(180deg, #fffdf8 0%, #f9ebd0 100%);',
      '  border: 4px solid #35c87e;',
      '  outline: 3px solid #0f5d39;',
      '  box-shadow: 0 7px 0 #16804c, 0 10px 0 #0f5d39, 0 18px 36px rgba(24, 9, 2, 0.55), inset 0 3px 0 #ffffff;',
      '  display: flex; align-items: center; justify-content: center;',
      '  animation: slLogoFloat 3.4s ease-in-out infinite;',
      '}',
      '.sl-logo-center img {',
      '  width: 100%; height: 100%; object-fit: contain; display: block; mix-blend-mode: multiply;',
      '}',
      '@keyframes slLogoFloat {',
      '  0%, 100% { transform: translate(-50%, -50%) translateY(0px); }',
      '  50% { transform: translate(-50%, -50%) translateY(-6px); }',
      '}',

      '.sl-bar-wrap {',
      '  position: absolute; left: 50%; z-index: 4;',
      '  top: 88%;',
      '  top: min(88%, calc(100vh - 28px));',
      '  top: min(88%, calc(100dvh - 28px - env(safe-area-inset-bottom)));',
      '  transform: translate(-50%, -50%);',
      '  width: min(500px, calc(100vw - 44px - env(safe-area-inset-left) - env(safe-area-inset-right)));',
      '  display: flex; flex-direction: column; align-items: center; gap: 10px;',
      '}',
      '.sl-bar-row {',
      '  width: 100%; display: flex; align-items: center; gap: 12px;',
      '}',
      '.sumo-loader-track {',
      '  position: relative; flex: 1 1 auto; height: 10px; border-radius: 999px; overflow: hidden;',
      '  background: rgba(14, 6, 2, 0.78);',
      '  border: 1.5px solid rgba(255, 198, 102, 0.65);',
      '  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55), inset 0 1px 4px rgba(0, 0, 0, 0.85);',
      '}',
      '.sumo-loader-track.is-error { border-color: rgba(248, 113, 113, 0.85); }',
      '.sumo-loader-fill {',
      '  width: 0%; height: 100%; border-radius: 999px;',
      '  background: linear-gradient(90deg, #ff7300 0%, #ffa81e 65%, #ffe678 100%);',
      '  box-shadow: 0 0 10px rgba(255, 175, 48, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.6);',
      '  transition: width 0.34s cubic-bezier(0.22, 1, 0.36, 1);',
      '}',
      '.sumo-loader-fill.is-error { background: linear-gradient(90deg, #ef4444 0%, #f97316 100%); box-shadow: none; }',
      '.sl-pct {',
      '  font-family: "Fredoka", "Trebuchet MS", Arial, sans-serif;',
      '  font-size: 15px; font-weight: 700; color: #fff6e5;',
      '  min-width: 42px; text-align: right; flex-shrink: 0;',
      '  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.85);',
      '  font-variant-numeric: tabular-nums;',
      '}',

      /* Dynamically attached only on actual failure/timeout */
      '.sl-error-box {',
      '  display: flex; flex-direction: column; align-items: center; gap: 8px;',
      '  padding: 10px 14px; border-radius: 12px;',
      '  background: rgba(18, 7, 2, 0.86);',
      '  border: 1px solid rgba(255, 198, 102, 0.34);',
      '  text-align: center;',
      '}',
      '.sl-error-msg { font-size: 13px; font-weight: 700; color: #fde6c4; line-height: 1.35; }',
      '.sl-error-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }',
      '.sl-btn {',
      '  min-height: 44px; padding: 10px 18px; border-radius: 999px; cursor: pointer;',
      '  font-family: "Lilita One", "Fredoka", Arial, sans-serif; font-size: 14px; font-weight: 400; letter-spacing: 0.025em; color: #fff;',
      '  border: none; transition: transform 0.12s ease, filter 0.12s ease;',
      '}',
      '.sl-btn:hover { filter: brightness(1.08); }',
      '.sl-btn:active { transform: translateY(1px); }',
      '.sl-btn-orange { background: linear-gradient(180deg, #ff991a 0%, #e05a00 100%); box-shadow: 0 2px 8px rgba(0,0,0,0.45); }',
      '.sl-btn-mint { background: linear-gradient(180deg, #35c87e 0%, #16804c 100%); box-shadow: 0 2px 8px rgba(0,0,0,0.45); }',

      '@media (max-width: 600px) {',
      '  #sumoLoadingScreen { background-position: 50% 46%, center center; }',
      '  .sl-logo-center { width: 112px; height: 112px; padding: 9px; top: 46%; }',
      '  .sumo-loader-track { height: 8px; }',
      '  .sl-pct { font-size: 14px; min-width: 38px; }',
      '}',
      '@media (max-height: 500px) {',
      '  .sl-logo-center { width: 82px; height: 82px; padding: 7px; top: 42%; border-width: 3px; outline-width: 2px; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  #sumoLoadingScreen, .sumo-loader-fill { transition: none !important; }',
      '  .sl-petal, .sl-logo-center { animation: none !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function removeErrorBox() {
    if (errorBoxEl && errorBoxEl.parentNode) {
      errorBoxEl.parentNode.removeChild(errorBoxEl);
    }
    errorBoxEl = null;
  }

  function ensureMounted() {
    if (rootEl && document.body && document.body.contains(rootEl)) return rootEl;
    if (!document.body) return null;
    injectStyles();

    rootEl = document.createElement('div');
    rootEl.id = 'sumoLoadingScreen';
    rootEl.setAttribute('role', 'progressbar');
    rootEl.setAttribute('aria-valuemin', '0');
    rootEl.setAttribute('aria-valuemax', '100');
    rootEl.setAttribute('aria-valuenow', '0');

    rootEl.innerHTML = [
      '<div class="sl-petals" aria-hidden="true">',
      '  <span class="sl-petal p1"></span><span class="sl-petal p2"></span>',
      '  <span class="sl-petal p3"></span><span class="sl-petal p4"></span>',
      '  <span class="sl-petal p5"></span><span class="sl-petal p6"></span>',
      '  <span class="sl-petal p7"></span><span class="sl-petal p8"></span>',
      '</div>',
      '<div class="sl-logo-center"><img src="/logo.png" alt="Sumo Party Logo"></div>',
      '<div class="sl-bar-wrap">',
      '  <div class="sl-bar-row">',
      '    <div class="sumo-loader-track" id="sumoLoaderTrack"><div class="sumo-loader-fill" id="sumoLoaderBar"></div></div>',
      '    <span class="sl-pct" id="sumoLoaderPct">0%</span>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.insertBefore(rootEl, document.body.firstChild);

    barWrapEl = rootEl.querySelector('.sl-bar-wrap');
    trackEl = rootEl.querySelector('#sumoLoaderTrack');
    barFillEl = rootEl.querySelector('#sumoLoaderBar');
    pctEl = rootEl.querySelector('#sumoLoaderPct');

    rootEl.addEventListener('pointerdown', function () {
      if (global.SumoAudio && typeof global.SumoAudio.unlock === 'function') {
        global.SumoAudio.unlock();
      }
    }, { passive: true });

    return rootEl;
  }

  function setProgress(pct) {
    if (!ensureMounted()) return;
    var next = Math.max(currentPct, Math.min(100, Math.round(pct)));
    currentPct = next;
    if (barFillEl) {
      barFillEl.style.width = next + '%';
      if (!failed) barFillEl.classList.remove('is-error');
    }
    if (trackEl && !failed) trackEl.classList.remove('is-error');
    if (pctEl) pctEl.textContent = next + '%';
    if (rootEl) rootEl.setAttribute('aria-valuenow', String(next));
  }

  function clearTimers() {
    clearTimeout(timeoutTimer);
    clearTimeout(healthRetryTimer);
    if (healthAbort) {
      try { healthAbort.abort(); } catch (_) {}
      healthAbort = null;
    }
  }

  function showFailureState(detailText) {
    failed = true;
    clearTimers();
    if (!ensureMounted() || !barWrapEl) return;

    // Never fake 100% on failure — leave actual achieved progress intact
    if (barFillEl) barFillEl.classList.add('is-error');
    if (trackEl) trackEl.classList.add('is-error');

    removeErrorBox();
    errorBoxEl = document.createElement('div');
    errorBoxEl.className = 'sl-error-box';
    errorBoxEl.id = 'sumoLoaderErrorBox';

    var msgEl = document.createElement('div');
    msgEl.className = 'sl-error-msg';
    msgEl.id = 'sumoLoaderStatus';
    msgEl.textContent = detailText;
    errorBoxEl.appendChild(msgEl);

    var actionsEl = document.createElement('div');
    actionsEl.className = 'sl-error-actions';

    var retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'sl-btn sl-btn-orange';
    retryBtn.id = 'sumoLoaderRetryBtn';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', function () { startFlow(true); });
    actionsEl.appendChild(retryBtn);

    if (allowOfflineContinue) {
      var offlineBtn = document.createElement('button');
      offlineBtn.type = 'button';
      offlineBtn.className = 'sl-btn sl-btn-mint';
      offlineBtn.id = 'sumoLoaderOfflineBtn';
      offlineBtn.textContent = 'Play vs AI';
      offlineBtn.addEventListener('click', function () { dismissWithOfflineBanner(); });
      actionsEl.appendChild(offlineBtn);
    }

    errorBoxEl.appendChild(actionsEl);
    barWrapEl.appendChild(errorBoxEl);
  }

  function hideOverlay() {
    if (dismissed) return;
    dismissed = true;
    clearTimers();
    if (!rootEl) return;
    rootEl.classList.add('is-hiding');
    setTimeout(function () {
      if (rootEl) rootEl.classList.add('hidden');
    }, 360);
  }

  function dismissWithOfflineBanner() {
    if (typeof onOfflineContinueHandler === 'function') {
      try { onOfflineContinueHandler(); } catch (_) {}
    }
    hideOverlay();
  }

  function finishReady() {
    if (dismissed) return;
    failed = false;
    removeErrorBox();
    setProgress(100);
    setTimeout(hideOverlay, 180);
  }

  function recomputeMilestoneProgress() {
    if (dismissed) return;
    if (requireWs ? wsReady : backendReady) {
      finishReady();
      return;
    }
    var p = 0;
    if (domReady) p = 25;
    if (domReady && bgLoaded) p = 50;
    if (backendReady) p = 75;
    setProgress(p);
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
        recomputeMilestoneProgress();
      })
      .catch(function (err) {
        clearTimeout(abortTimer);
        if (dismissed) return;
        if (err && err.fatal) {
          showFailureState('Multiplayer endpoint not found (404). Tap Retry.');
          return;
        }
        pollAttempt++;
        if (pollAttempt < MAX_HEALTH_ATTEMPTS) {
          var delay = Math.min(8000, 2000 * Math.pow(1.4, pollAttempt - 1));
          healthRetryTimer = setTimeout(pingBackendHealth, Math.round(delay));
        } else {
          showFailureState(
            allowOfflineContinue
              ? 'Server unreachable — retry or play offline vs AI.'
              : 'Unable to reach multiplayer server. Tap Retry.'
          );
        }
      });
  }

  function preloadBgImage() {
    if (bgLoaded || typeof Image === 'undefined') {
      bgLoaded = true;
      recomputeMilestoneProgress();
      return;
    }
    var img = new Image();
    img.onload = function () {
      bgLoaded = true;
      recomputeMilestoneProgress();
    };
    img.onerror = function () {
      bgLoaded = true; // Never stall on image error
      recomputeMilestoneProgress();
    };
    img.src = BG_URL;
  }

  function startFlow(isRetry) {
    dismissed = false;
    failed = false;
    backendReady = false;
    pollAttempt = 0;
    currentPct = 0;
    clearTimers();
    if (!ensureMounted()) return;

    rootEl.classList.remove('hidden', 'is-hiding');
    if (barFillEl) barFillEl.classList.remove('is-error');
    if (trackEl) trackEl.classList.remove('is-error');
    removeErrorBox();

    domReady = document.readyState === 'interactive' || document.readyState === 'complete';
    if (!domReady) {
      document.addEventListener('DOMContentLoaded', function () {
        domReady = true;
        recomputeMilestoneProgress();
      }, { once: true });
    }

    setProgress(domReady ? 25 : 0);
    preloadBgImage();

    if (isRetry && typeof retryHandler === 'function') {
      try { retryHandler(); } catch (_) {}
    }

    timeoutTimer = setTimeout(function () {
      if (dismissed) return;
      var ready = requireWs ? wsReady : backendReady;
      if (!ready) {
        showFailureState(
          allowOfflineContinue
            ? 'Server is still waking up — retry or play offline vs AI.'
            : 'Connection timed out. Tap Retry to reconnect.'
        );
      }
    }, allowOfflineContinue ? 16000 : 42000);

    pingBackendHealth();
    recomputeMilestoneProgress();
  }

  function init(opts) {
    opts = opts || {};
    requireWs = opts.requireWs !== undefined ? Boolean(opts.requireWs) : true;
    allowOfflineContinue = Boolean(opts.allowOfflineContinue);
    retryHandler = typeof opts.onRetry === 'function' ? opts.onRetry : null;
    onOfflineContinueHandler = typeof opts.onOfflineContinue === 'function' ? opts.onOfflineContinue : null;
    if (initialized) {
      recomputeMilestoneProgress();
      return;
    }
    initialized = true;
    startFlow(false);
  }

  function markWsReady() {
    wsReady = true;
    backendReady = true;
    domReady = true;
    bgLoaded = true;
    recomputeMilestoneProgress();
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
