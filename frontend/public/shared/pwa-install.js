(function () {
  let deferredPrompt = null;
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

  function enterFullscreenIfSupported() {
    try {
      if (isStandaloneMode()) return;
      if (document.fullscreenElement || document.webkitFullscreenElement) return;
      const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (!isTouch) return;
      const el = document.documentElement;
      if (el.requestFullscreen) {
        Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' })).catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch {
      // ignore unsupported browsers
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
        : 'How to install Sumo Party as an app';
    });
  }

  async function handleInstallClick() {
    if (isStandaloneMode()) {
      updateInstallButtons();
      return;
    }

    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === 'accepted') {
          installedState = true;
        }
      } catch (err) {
        console.warn('[PWA] Install prompt error:', err && err.message ? err.message : err);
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
    updateInstallButtons();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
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
    document.addEventListener('DOMContentLoaded', bindButtons);
  } else {
    bindButtons();
  }

  window.SumoPWA = {
    isStandalone: isStandaloneMode,
    canPrompt: () => !!deferredPrompt,
    triggerInstall: handleInstallClick,
    enterFullscreenIfSupported
  };
})();
