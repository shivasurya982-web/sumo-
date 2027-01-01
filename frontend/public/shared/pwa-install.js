(function () {
  let deferredPrompt = window.__sumoDeferredInstallPrompt || null;
  let installedState = false;
  const CLIENT_KEY_STORAGE = 'sumo_pwa_client_key';

  function getOrCreateClientKey() {
    try {
      let existing = localStorage.getItem(CLIENT_KEY_STORAGE);
      if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
      existing = 'pwa_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(CLIENT_KEY_STORAGE, existing);
      return existing;
    } catch {
      return 'pwa_anon_' + Date.now().toString(36);
    }
  }

  function sendPwaTelemetry(event) {
    try {
      const apiUrl = (window.SumoConfig && typeof window.SumoConfig.apiUrl === 'function')
        ? window.SumoConfig.apiUrl('/api/telemetry/pwa')
        : '/api/telemetry/pwa';
      const clientKey = getOrCreateClientKey();
      fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, clientKey }),
        keepalive: true
      }).catch(() => {});
    } catch {
      // ignore telemetry failures
    }
  }

  function isStandaloneMode() {
    return (
      (window.matchMedia && (
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches
      )) ||
      window.navigator.standalone === true
    );
  }

  let baseViewportMaxDim = Math.max(window.innerWidth || 0, window.innerHeight || 0);
  let lastOrientationLockAttemptAt = 0;
  let kbBlurCooldownUntil = 0;

  function isTouchMobileDevice() {
    try {
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      const anyCoarse = window.matchMedia && window.matchMedia('(any-pointer: coarse)').matches;
      const hoverNone = window.matchMedia && window.matchMedia('(hover: none)').matches;
      const hasTouch = (navigator.maxTouchPoints > 0) || ('ontouchstart' in window);
      const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');
      const smallViewport = Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 950;
      return Boolean(coarse || hoverNone || uaMobile || (smallViewport && (anyCoarse || hasTouch)));
    } catch {
      return false;
    }
  }

  function isEditableElement(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
    if (tag === 'INPUT') {
      const t = String(el.type || 'text').toLowerCase();
      return ['text', 'password', 'email', 'search', 'tel', 'url', 'number'].includes(t) && !el.readOnly && !el.disabled;
    }
    return false;
  }

  function isKeyboardLikelyOpen() {
    if (Date.now() < kbBlurCooldownUntil) return true;
    const active = document.activeElement;
    if (!isEditableElement(active)) return false;
    if (window.visualViewport && baseViewportMaxDim > 0) {
      if (window.visualViewport.height < baseViewportMaxDim * 0.72) return true;
    }
    return true;
  }

  function isHeldVertically() {
    const w = window.innerWidth || document.documentElement.clientWidth || 0;
    const h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!w || !h) return false;
    return h > w + 12;
  }

  async function lockLandscapeIfSupported() {
    if (!isTouchMobileDevice()) return false;
    try {
      if (window.screen && window.screen.orientation && typeof window.screen.orientation.lock === 'function') {
        await window.screen.orientation.lock('landscape');
        return true;
      }
    } catch {
      // iPhone Safari or browser without user-gesture lock — rotate prompt handles it smoothly
    }
    return false;
  }

  function unlockOrientation() {
    try {
      if (window.screen && window.screen.orientation && typeof window.screen.orientation.unlock === 'function') {
        window.screen.orientation.unlock();
      }
    } catch {}
  }

  async function enterFullscreenIfSupported(forceLock = true) {
    try {
      if (!isTouchMobileDevice()) return;
      const el = document.documentElement;
      if (!isStandaloneMode() && !(document.fullscreenElement || document.webkitFullscreenElement)) {
        if (el.requestFullscreen) {
          await Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' })).catch(() => {});
        } else if (el.webkitRequestFullscreen) {
          try { el.webkitRequestFullscreen(); } catch {}
        }
      }
      if (forceLock) {
        await lockLandscapeIfSupported();
      }
    } catch {
      // ignore unsupported browsers
    }
  }

  function ensureRotateOverlay() {
    let overlay = document.getElementById('sumoRotateOverlay');
    if (overlay) return overlay;
    if (!document.body) return null;

    if (!document.getElementById('sumoRotateOverlayStyle')) {
      const st = document.createElement('style');
      st.id = 'sumoRotateOverlayStyle';
      st.textContent = `
        #sumoRotateOverlay {
          position: fixed; inset: 0; z-index: 25000;
          background: radial-gradient(circle at 50% 35%, rgba(128, 72, 28, 0.96) 0%, rgba(56, 28, 10, 0.98) 100%);
          backdrop-filter: blur(8px);
          display: flex; align-items: center; justify-content: center;
          padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
        }
        #sumoRotateOverlay.hidden { display: none !important; }
        @media (orientation: landscape) {
          #sumoRotateOverlay { display: none !important; }
        }
        .sumo-rotate-card {
          width: min(360px, 100%); padding: 24px 20px; text-align: center;
          display: flex; flex-direction: column; align-items: center; gap: 12px;
        }
        .sumo-rotate-icon {
          width: 68px; height: 68px; border-radius: 18px;
          background: linear-gradient(180deg, #dcff6e 0%, #52d14a 52%, #1d9a5b 100%);
          border: 3px solid #0e593f; box-shadow: 0 5px 0 #0e593f;
          display: flex; align-items: center; justify-content: center; color: #094532;
          animation: sumoRotateTilt 1.9s ease-in-out infinite;
        }
        @keyframes sumoRotateTilt {
          0%, 15% { transform: rotate(0deg); }
          50%, 75% { transform: rotate(-90deg); }
          100% { transform: rotate(0deg); }
        }
        .sumo-rotate-title {
          font-family: var(--font-title, 'Luckiest Guy', 'Fredoka', cursive, sans-serif);
          font-size: 23px; font-weight: 400; letter-spacing: 0.03em; color: #3b2010; line-height: 1.15;
        }
        .sumo-rotate-sub {
          font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
          font-size: 13.5px; font-weight: 600; color: #765035; line-height: 1.45;
        }
      `;
      document.head.appendChild(st);
    }

    overlay = document.createElement('div');
    overlay.id = 'sumoRotateOverlay';
    overlay.className = 'hidden';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'sumoRotateTitle');
    overlay.innerHTML = `
      <div class="tactile-panel tactile-pop-in sumo-rotate-card">
        <div class="sumo-rotate-icon" aria-hidden="true">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <rect x="6" y="2" width="12" height="20" rx="2.5"></rect>
            <line x1="12" y1="18" x2="12.01" y2="18"></line>
          </svg>
        </div>
        <div class="sumo-rotate-title" id="sumoRotateTitle">Please Rotate Your Phone</div>
        <div class="sumo-rotate-sub">Hold your phone sideways to play Sumo Party. Your room and match stay connected.</div>
        <button type="button" id="sumoRotateTapBtn" class="btn-3d btn-3d-orange" style="width:100%; padding:11px 18px; font-size:15px;">
          Rotate &amp; Go Fullscreen
        </button>
      </div>
    `;
    document.body.appendChild(overlay);
    const tapBtn = document.getElementById('sumoRotateTapBtn');
    if (tapBtn) {
      tapBtn.addEventListener('click', () => {
        enterFullscreenIfSupported(true).then(syncRotateOverlay);
      });
    }
    return overlay;
  }

  function syncRotateOverlay() {
    if (!document.body) return;
    if (window.innerWidth >= window.innerHeight && !isEditableElement(document.activeElement)) {
      baseViewportMaxDim = Math.max(window.innerWidth, window.innerHeight);
    }
    const shouldShow = isTouchMobileDevice() && isHeldVertically() && !isKeyboardLikelyOpen();
    if (!shouldShow) {
      const existing = document.getElementById('sumoRotateOverlay');
      if (existing) existing.classList.add('hidden');
      return;
    }
    const overlay = ensureRotateOverlay();
    if (overlay) overlay.classList.remove('hidden');
  }

  function bindGlobalLandscapeBehavior() {
    if (window.__sumoLandscapeBound) return;
    window.__sumoLandscapeBound = true;

    const handleGestureUnlock = (e) => {
      if (!isTouchMobileDevice()) return;
      const target = e && e.target;
      if (target && (
        isEditableElement(target) ||
        (target.closest && target.closest('.sumo-chat-drawer, [data-pwa-install], #pwaInstallGuideBackdrop, .welcome-topbar, .topbar, .nav-actions, .auth-wrap, a[href]'))
      )) {
        return;
      }
      const inGame = Boolean(
        (document.getElementById('gameScreen') && !document.getElementById('gameScreen').classList.contains('hidden')) ||
        (document.getElementById('playScreen') && !document.getElementById('playScreen').classList.contains('hidden'))
      );
      if (!inGame) return;
      if (isKeyboardLikelyOpen()) return;
      const now = Date.now();
      if (now - lastOrientationLockAttemptAt < 1200) return;
      const needsFs = !isStandaloneMode() && !(document.fullscreenElement || document.webkitFullscreenElement);
      const isCurrentlyPortrait = isHeldVertically();
      if (needsFs || isCurrentlyPortrait) {
        lastOrientationLockAttemptAt = now;
        enterFullscreenIfSupported(true).then(syncRotateOverlay);
      }
    };

    document.addEventListener('pointerdown', handleGestureUnlock, { passive: true, capture: true });
    window.addEventListener('resize', syncRotateOverlay, { passive: true });
    window.addEventListener('orientationchange', () => {
      setTimeout(syncRotateOverlay, 60);
      setTimeout(syncRotateOverlay, 250);
    }, { passive: true });
    if (window.matchMedia) {
      const oriMq = window.matchMedia('(orientation: portrait)');
      if (oriMq && typeof oriMq.addEventListener === 'function') {
        oriMq.addEventListener('change', syncRotateOverlay);
      }
    }
    if (typeof ResizeObserver === 'function' && document.documentElement) {
      new ResizeObserver(syncRotateOverlay).observe(document.documentElement);
    }
    document.addEventListener('fullscreenchange', syncRotateOverlay, { passive: true });
    document.addEventListener('focusin', syncRotateOverlay, { passive: true });
    document.addEventListener('focusout', (e) => {
      if (e && isEditableElement(e.target)) {
        kbBlurCooldownUntil = Date.now() + 450;
        setTimeout(syncRotateOverlay, 480);
      } else {
        setTimeout(syncRotateOverlay, 120);
      }
    }, { passive: true });

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => {
        if (isKeyboardLikelyOpen() && isEditableElement(document.activeElement)) {
          setTimeout(() => {
            try {
              document.activeElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
            } catch {}
          }, 80);
        }
        syncRotateOverlay();
      }, { passive: true });
    }
  }

  function detectPlatformGuide() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isEdge = /Edg\//i.test(ua);
    const isFirefox = /Firefox\//i.test(ua);

    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      return {
        title: 'HTTPS Required to Install',
        steps: [
          'PWA app installation requires HTTPS (or http://localhost).',
          'Open Sumo Party over your HTTPS deployment URL to install on this device.'
        ]
      };
    }

    if (isIOS) {
      return {
        title: 'Install Sumo Party on iPhone / iPad',
        steps: [
          'Open this page in Safari.',
          'Tap the Share button at the bottom or top of the browser.',
          'Scroll down and tap "Add to Home Screen", then tap "Add".'
        ]
      };
    }

    if (isAndroid) {
      if (isFirefox) {
        return {
          title: 'Install Sumo Party on Android',
          steps: [
            'Open the browser menu (three dots).',
            'Tap "Install" or "Add to Home screen" to launch Sumo Party as an app.'
          ]
        };
      }
      return {
        title: 'Install Sumo Party on Android Chrome',
        steps: [
          'Tap the browser menu (⋮) in the top-right corner.',
          'Tap "Install app" or "Add to Home screen".',
          'Confirm "Install" to add Sumo Party to your home screen and app drawer.'
        ]
      };
    }

    if (isEdge) {
      return {
        title: 'Install Sumo Party on Windows (Edge)',
        steps: [
          'Click the App Available icon (+) in the right side of the address bar, OR open Settings and more (⋯).',
          'Choose "Apps" → "Install Sumo Party".',
          'Click "Install" to launch Sumo Party in its own app window.'
        ]
      };
    }

    if (isFirefox) {
      return {
        title: 'Install Sumo Party',
        steps: [
          'Desktop Firefox does not provide a native app-install prompt.',
          'Open Sumo Party in Microsoft Edge or Google Chrome on Windows to install it as a standalone app.'
        ]
      };
    }

    return {
      title: 'Install Sumo Party on Windows / Desktop',
      steps: [
        'Click the Install icon (+) on the right side of the Chrome address bar, OR open Chrome Menu (⋮).',
        'Select "Cast, save, and share" → "Install Sumo Party…" (or "Install page as app…").',
        'Click "Install" to pin and launch Sumo Party like a desktop app.'
      ]
    };
  }

  function ensureModal() {
    let backdrop = document.getElementById('pwaInstallGuideBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'pwaInstallGuideBackdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'pwaInstallGuideTitle');
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(44,23,9,0.72);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:16px;';

    backdrop.innerHTML = `
      <div class="tactile-panel tactile-pop-in" style="width:100%;max-width:420px;max-height:90dvh;overflow-y:auto;overscroll-behavior:contain;padding:22px;text-align:left;font-family:var(--font-body,'Fredoka',Arial,sans-serif);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;padding-bottom:10px;border-bottom:2.5px dashed #d4b07e;">
          <div id="pwaInstallGuideTitle" style="font-family:var(--font-title,'Luckiest Guy','Fredoka',Arial,sans-serif);font-size:19px;font-weight:400;letter-spacing:0.03em;color:#3b2010;">Install Sumo Party</div>
          <button type="button" id="pwaInstallGuideClose" aria-label="Close" class="btn-3d btn-3d-red" style="width:44px;height:44px;padding:0;font-size:20px;line-height:1;">&times;</button>
        </div>
        <ol id="pwaInstallGuideSteps" style="padding-left:22px;margin:0 0 18px;font-size:13.5px;font-weight:600;line-height:1.55;color:#5d3a21;display:flex;flex-direction:column;gap:8px;"></ol>
        <button type="button" id="pwaInstallGuideOk" class="btn-3d btn-3d-orange" style="width:100%;padding:12px 18px;font-size:15px;">Got it</button>
      </div>
    `;

    document.body.appendChild(backdrop);
    const close = () => { backdrop.style.display = 'none'; };
    backdrop.querySelector('#pwaInstallGuideClose').addEventListener('click', close);
    backdrop.querySelector('#pwaInstallGuideOk').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    return backdrop;
  }

  function showInstallGuide() {
    const backdrop = ensureModal();
    const guide = detectPlatformGuide();
    backdrop.querySelector('#pwaInstallGuideTitle').textContent = guide.title;
    const list = backdrop.querySelector('#pwaInstallGuideSteps');
    list.innerHTML = '';
    guide.steps.forEach((txt) => {
      const li = document.createElement('li');
      li.textContent = txt;
      list.appendChild(li);
    });
    backdrop.style.display = 'flex';
  }

  function updateInstallButtons() {
    if (!deferredPrompt && window.__sumoDeferredInstallPrompt) {
      deferredPrompt = window.__sumoDeferredInstallPrompt;
    }
    installedState = isStandaloneMode();
    const buttons = document.querySelectorAll('[data-pwa-install]');
    buttons.forEach((btn) => {
      if (installedState) {
        btn.classList.add('hidden');
        btn.disabled = true;
        return;
      }
      btn.classList.remove('hidden');
      btn.disabled = false;
      btn.dataset.promptReady = deferredPrompt ? 'true' : 'false';
      btn.title = deferredPrompt
        ? 'Install Sumo Party app on this device'
        : 'Install Sumo Party as an app';
    });
  }

  async function handleInstallClick() {
    if (isStandaloneMode()) {
      updateInstallButtons();
      return;
    }

    if (!deferredPrompt && window.__sumoDeferredInstallPrompt) {
      deferredPrompt = window.__sumoDeferredInstallPrompt;
    }

    // Exit fullscreen first so Android/desktop Chrome install dialog & browser menu are never suppressed
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch {}
    }

    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      window.__sumoDeferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === 'accepted') {
          installedState = true;
        }
      } catch (err) {
        console.warn('[PWA] Install prompt error:', err && err.message ? err.message : err);
        showInstallGuide();
      }
      updateInstallButtons();
      return;
    }

    showInstallGuide();
  }

  function bindButtons() {
    document.querySelectorAll('[data-pwa-install]').forEach((btn) => {
      if (btn.dataset.pwaBound) return;
      btn.dataset.pwaBound = '1';
      btn.addEventListener('click', handleInstallClick);
    });
    updateInstallButtons();
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    window.__sumoDeferredInstallPrompt = e;
    updateInstallButtons();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.__sumoDeferredInstallPrompt = null;
    installedState = true;
    updateInstallButtons();
    sendPwaTelemetry('appinstalled');
  });

  if (isStandaloneMode()) {
    try {
      if (!sessionStorage.getItem('sumo_pwa_launch_sent')) {
        sessionStorage.setItem('sumo_pwa_launch_sent', '1');
        sendPwaTelemetry('standalone_launch');
      }
    } catch {
      sendPwaTelemetry('standalone_launch');
    }
  }

  if (window.matchMedia) {
    ['(display-mode: fullscreen)', '(display-mode: standalone)'].forEach((q) => {
      const mq = window.matchMedia(q);
      if (mq && typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', updateInstallButtons);
      }
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
        console.warn('[PWA] Service worker registration skipped:', err && err.message ? err.message : err);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bindButtons();
      bindGlobalLandscapeBehavior();
      syncRotateOverlay();
    });
  } else {
    bindButtons();
    bindGlobalLandscapeBehavior();
    syncRotateOverlay();
  }

  window.SumoPWA = {
    isStandalone: isStandaloneMode,
    canPrompt: () => !!deferredPrompt,
    triggerInstall: handleInstallClick,
    enterFullscreenIfSupported,
    lockLandscapeIfSupported,
    unlockOrientation,
    syncRotateOverlay
  };
})();
