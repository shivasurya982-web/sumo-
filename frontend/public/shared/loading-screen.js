/**
 * Sumo Party — Branded Fullscreen Loading & Render Cold-Start Screen
 * Mounts immediately in <body> so players see Sumo Party branding rather than a blank screen
 * or platform splash while the backend wakes up and WebSocket connects.
 */
(function (global) {
  'use strict';

  var rootEl = null;
  var msgEl = null;
  var subEl = null;
  var retryBtn = null;
  var barFillEl = null;
  var dotsEl = null;

  var initialized = false;
  var dismissed = false;
  var requireWs = true;
  var wsReady = false;
  var backendReady = false;
  var retryHandler = null;
  var wakeTimer = null;
  var connectStepTimer = null;
  var timeoutTimer = null;
  var healthAbort = null;
  var pollAttempt = 0;

  function injectStyles() {
    if (document.getElementById('sumo-loader-styles')) return;
    var st = document.createElement('style');
    st.id = 'sumo-loader-styles';
    st.textContent = [
      '#sumoLoadingScreen {',
      '  position: fixed; inset: 0; z-index: 12000;',
      '  display: flex; align-items: center; justify-content: center;',
      '  padding: max(18px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));',
      '  background: radial-gradient(circle at 50% 35%, #a77447 0%, #74441f 62%, #48240c 100%);',
      '  font-family: "Nunito", "Trebuchet MS", Arial, sans-serif;',
      '  transition: opacity 0.36s ease, transform 0.36s ease;',
      '}',
      '#sumoLoadingScreen.is-hiding { opacity: 0; transform: scale(1.02); pointer-events: none; }',
      '#sumoLoadingScreen.hidden { display: none !important; }',
      '.sumo-loader-card {',
      '  width: min(410px, 100%);',
      '  background: linear-gradient(180deg, #fffdf6 0%, #f9ebd0 100%);',
      '  border: 4px solid #32c27b;',
      '  outline: 3px solid #0f5d39;',
      '  border-radius: 26px;',
      '  padding: 28px 24px 24px;',
      '  text-align: center;',
      '  box-shadow: 0 9px 0 #198d56, 0 12px 0 #0f5d39, 0 24px 48px rgba(24, 10, 2, 0.52), inset 0 3px 0 #ffffff;',
      '}',
      '.sumo-loader-logo-wrap {',
      '  width: 96px; height: 96px; margin: 0 auto 14px;',
      '  border-radius: 50%; padding: 8px;',
      '  background: linear-gradient(180deg, #fffef9 0%, #fae9c9 100%);',
      '  border: 4px solid #32c27b; outline: 3px solid #0f5d39;',
      '  box-shadow: 0 6px 0 #198d56, 0 12px 24px rgba(34, 15, 4, 0.32);',
      '  display: flex; align-items: center; justify-content: center;',
      '  animation: sumoLoaderBob 1.8s ease-in-out infinite alternate;',
      '}',
      '.sumo-loader-logo-wrap img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }',
      '.sumo-loader-title {',
      '  font-family: "Fredoka", "Trebuchet MS", Arial, sans-serif;',
      '  font-size: 30px; font-weight: 700; color: #ff6b00;',
      '  text-shadow: 0 2px 0 #7b2d00; margin: 0 0 8px;',
      '}',
      '.sumo-loader-status {',
      '  font-size: 16px; font-weight: 800; color: #3b2010; margin: 0 0 6px;',
      '  min-height: 24px;',
      '}',
      '.sumo-loader-sub {',
      '  font-size: 13px; font-weight: 700; color: #7a5230; margin: 0 0 16px;',
      '  line-height: 1.45; min-height: 20px;',
      '}',
      '.sumo-loader-track {',
      '  width: 100%; height: 16px; border-radius: 999px;',
      '  background: #e6d1ae; border: 2px solid #9f6c3c;',
      '  box-shadow: inset 0 2px 4px rgba(59, 32, 16, 0.25);',
      '  overflow: hidden; margin-bottom: 14px;',
      '}',
      '.sumo-loader-fill {',
      '  width: 24%; height: 100%; border-radius: 999px;',
      '  background: linear-gradient(90deg, #ff9914 0%, #ff6b00 60%, #ffd046 100%);',
      '  box-shadow: inset 0 2px 0 rgba(255,255,255,0.55);',
      '  transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1);',
      '}',
      '.sumo-loader-fill.is-error { background: linear-gradient(90deg, #ef4444, #b91c1c); }',
      '.sumo-loader-retry {',
      '  display: inline-flex; align-items: center; justify-content: center; gap: 8px;',
      '  width: 100%; padding: 13px 20px; border-radius: 16px; cursor: pointer;',
      '  font-family: "Fredoka", Arial, sans-serif; font-size: 16px; font-weight: 700; color: #fff;',
      '  background: linear-gradient(180deg, #ff9e1b 0%, #ff6b00 100%);',
      '  border: 3px solid #9d3400;',
      '  box-shadow: 0 5px 0 #7b2d00, 0 10px 20px rgba(34, 15, 4, 0.28), inset 0 2px 0 rgba(255,255,255,0.55);',
      '}',
      '.sumo-loader-retry:active { transform: translateY(3px); box-shadow: 0 2px 0 #7b2d00; }',
      '.sumo-loader-retry.hidden { display: none !important; }',
      '@keyframes sumoLoaderBob { from { transform: translateY(0); } to { transform: translateY(-7px); } }',
    ].join('\n');
    document.head.appendChild(st);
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
      '<div class="sumo-loader-card">',
      '  <div class="sumo-loader-logo-wrap"><img src="/logo.png" alt="Sumo Party"></div>',
      '  <h2 class="sumo-loader-title">Sumo Party</h2>',
      '  <div class="sumo-loader-status" id="sumoLoaderStatus">Preparing your arena...</div>',
      '  <div class="sumo-loader-sub" id="sumoLoaderSub">Setting up the Dohyo and player controls</div>',
      '  <div class="sumo-loader-track"><div class="sumo-loader-fill" id="sumoLoaderBar"></div></div>',
      '  <button type="button" class="sumo-loader-retry hidden" id="sumoLoaderRetryBtn">Retry Connection</button>',
      '</div>',
    ].join('\n');
    document.body.insertBefore(rootEl, document.body.firstChild);

    msgEl = rootEl.querySelector('#sumoLoaderStatus');
    subEl = rootEl.querySelector('#sumoLoaderSub');
    barFillEl = rootEl.querySelector('#sumoLoaderBar');
    retryBtn = rootEl.querySelector('#sumoLoaderRetryBtn');

    retryBtn.addEventListener('click', function () {
      startFlow(true);
    });
    return rootEl;
  }

  function setVisual(statusText, subText, pct, isError) {
    if (!ensureMounted()) return;
    if (msgEl) msgEl.textContent = statusText;
    if (subEl) subEl.textContent = subText || '';
    if (barFillEl) {
      barFillEl.style.width = Math.max(8, Math.min(100, pct || 20)) + '%';
      barFillEl.classList.toggle('is-error', Boolean(isError));
    }
    if (retryBtn) retryBtn.classList.toggle('hidden', !isError);
  }

  function clearTimers() {
    clearTimeout(connectStepTimer);
    clearTimeout(wakeTimer);
    clearTimeout(timeoutTimer);
    if (healthAbort) {
      try { healthAbort.abort(); } catch (_) {}
      healthAbort = null;
    }
  }

  function finishAndHide() {
    if (dismissed) return;
    dismissed = true;
    clearTimers();
    if (!rootEl) return;
    setVisual('Connected! Entering Dohyo...', 'Ready for Sumo Party', 100, false);
    setTimeout(function () {
      if (!rootEl) return;
      rootEl.classList.add('is-hiding');
      setTimeout(function () {
        if (rootEl) rootEl.classList.add('hidden');
      }, 360);
    }, 180);
  }

  function checkReadyToDismiss() {
    if (dismissed) return;
    if (requireWs) {
      if (wsReady) finishAndHide();
    } else if (backendReady) {
      finishAndHide();
    }
  }

  function pingBackendHealth() {
    if (dismissed) return;
    var healthUrl = (global.SumoConfig && typeof global.SumoConfig.apiUrl === 'function')
      ? global.SumoConfig.apiUrl('/health')
      : '/health';

    if (typeof AbortController !== 'undefined') {
      healthAbort = new AbortController();
    }
    var timer = setTimeout(function () {
      if (healthAbort) {
        try { healthAbort.abort(); } catch (_) {}
      }
    }, 8500);

    fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: healthAbort ? healthAbort.signal : undefined
    })
      .then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || data.ok === false) throw new Error('Server starting');
        backendReady = true;
        if (requireWs && !wsReady) {
          setVisual('Connecting to multiplayer server...', 'Opening real-time game channel...', 78, false);
        }
        checkReadyToDismiss();
      })
      .catch(function () {
        clearTimeout(timer);
        if (dismissed) return;
        pollAttempt++;
        if (pollAttempt <= 14) {
          setTimeout(pingBackendHealth, 2500);
        }
      });
  }

  function startFlow(isRetry) {
    dismissed = false;
    backendReady = false;
    pollAttempt = 0;
    clearTimers();
    if (!ensureMounted()) return;
    rootEl.classList.remove('hidden', 'is-hiding');

    setVisual('Preparing your arena...', 'Loading Sumo Party assets and UI', 24, false);

    if (isRetry && typeof retryHandler === 'function') {
      try { retryHandler(); } catch (_) {}
    }

    connectStepTimer = setTimeout(function () {
      if (dismissed) return;
      if (!wsReady && !backendReady) {
        setVisual('Connecting to multiplayer server...', 'Establishing secure server link...', 52, false);
      }
    }, 320);

    wakeTimer = setTimeout(function () {
      if (dismissed) return;
      if (!(requireWs ? wsReady : backendReady)) {
        setVisual(
          'Waking up the game server...',
          'First launch on free cloud hosting may take ~25-40s. Hang tight!',
          68,
          false
        );
      }
    }, 2800);

    timeoutTimer = setTimeout(function () {
      if (dismissed) return;
      var ready = requireWs ? wsReady : backendReady;
      if (!ready) {
        setVisual(
          'Could not reach multiplayer server',
          'Check your connection or give the server another moment, then tap Retry.',
          100,
          true
        );
      }
    }, 45000);

    pingBackendHealth();
    checkReadyToDismiss();
  }

  function init(opts) {
    opts = opts || {};
    requireWs = opts.requireWs !== undefined ? Boolean(opts.requireWs) : true;
    retryHandler = typeof opts.onRetry === 'function' ? opts.onRetry : null;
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

  // Mount splash immediately on parse if body already exists, or on DOM ready
  if (document.body) {
    ensureMounted();
  } else {
    document.addEventListener('DOMContentLoaded', ensureMounted);
  }

  global.SumoLoader = {
    init: init,
    markWsReady: markWsReady,
    notifyWsDisconnected: notifyWsDisconnected,
    retry: function () { startFlow(true); }
  };
})(window);
