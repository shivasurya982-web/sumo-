/**
 * Shared client-side authentication & API helper for Sumo Party.
 * Stores JWT in localStorage so users stay signed in across refreshes.
 */
(function (global) {
  'use strict';

  const TOKEN_KEY = 'sumo_party_jwt';
  const USER_KEY = 'sumo_party_user';

  const AVATAR_STYLES = {
    'sumo-red': { label: 'Crimson Rikishi', bg: '#ef4444' },
    'sumo-blue': { label: 'Azure Rikishi', bg: '#3b82f6' },
    'sumo-green': { label: 'Emerald Rikishi', bg: '#10b981' },
    'sumo-purple': { label: 'Royal Rikishi', bg: '#a855f7' },
    'sumo-pink': { label: 'Sakura Rikishi', bg: '#f472b6' },
    'sumo-gold': { label: 'Yokozuna Gold', bg: '#fbbf24' },
    'sumo-cyan': { label: 'Wave Rikishi', bg: '#22d3ee' },
    'sumo-orange': { label: 'Flame Rikishi', bg: '#f97316' }
  };

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function setSession(token, user) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // ignore storage quota errors
    }
  }

  function clearSession() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
  }

  function getCachedUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async function apiFetch(url, options = {}) {
    const resolvedUrl = (global.SumoConfig && typeof global.SumoConfig.apiUrl === 'function')
      ? global.SumoConfig.apiUrl(url)
      : url;
    const token = getToken();
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 15000;
    const timerId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let res;
    try {
      res = await fetch(resolvedUrl, {
        ...options,
        headers,
        signal: options.signal || (controller ? controller.signal : undefined)
      });
    } catch (netErr) {
      if (timerId) clearTimeout(timerId);
      const isAbort = netErr && netErr.name === 'AbortError';
      const err = new Error(
        isAbort
          ? 'Server request timed out. The server may be waking up or unreachable — please try again.'
          : 'Unable to reach the server. Check your internet connection and try again.'
      );
      err.isNetworkError = true;
      throw err;
    } finally {
      if (timerId) clearTimeout(timerId);
    }

    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (res.status === 401 && token && !options.preserveSessionOn401) {
      clearSession();
    }
    if (!res.ok) {
      const fallbackMsg = res.status >= 500
        ? 'The server could not be reached or is temporarily unavailable. Please try again.'
        : `Request failed (${res.status})`;
      const err = new Error(data.error || fallbackMsg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  let _fetchMeInFlight = null;
  async function fetchCurrentUser() {
    const token = getToken();
    if (!token) return null;
    if (_fetchMeInFlight) return _fetchMeInFlight;
    _fetchMeInFlight = (async () => {
      try {
        const data = await apiFetch('/api/auth/me');
        if (data.user) {
          setSession(token, data.user);
          return data.user;
        }
        return null;
      } catch {
        // If token is still present (non-401 network/DB hiccup), keep cached user instead of logging out
        return getToken() ? getCachedUser() : null;
      } finally {
        _fetchMeInFlight = null;
      }
    })();
    return _fetchMeInFlight;
  }

  async function logout() {
    const token = getToken();
    if (token) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // ignore network error during logout
      }
    }
    clearSession();
  }

  function avatarColor(avatarId) {
    return (AVATAR_STYLES[avatarId] && AVATAR_STYLES[avatarId].bg) || '#ef4444';
  }

  function renderAvatarEl(el, user) {
    if (!el) return;
    const u = user || {};
    const color = avatarColor(u.avatar);
    const hasImg = !!(u.avatarImage && typeof u.avatarImage === 'string' && u.avatarImage.startsWith('data:image/'));
    el.style.overflow = 'hidden';
    el.style.setProperty('--avatar-color', color);
    el.style.borderColor = color;
    el.innerHTML = '';
    if (hasImg) {
      el.style.background = '#14141c';
      const img = document.createElement('img');
      img.src = u.avatarImage;
      img.alt = u.username || 'Avatar';
      img.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block; border-radius:50%;';
      el.appendChild(img);
    } else {
      el.style.background = color;
      el.textContent = (u.username || 'S')[0].toUpperCase();
    }
  }

  function confirmDialog({ title = 'Confirm', message = 'Are you sure?', confirmLabel = 'Confirm', cancelLabel = 'Cancel' } = {}) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.body) {
        resolve(typeof global.confirm === 'function' ? global.confirm(message) : true);
        return;
      }
      const prev = document.getElementById('sumoConfirmModal');
      if (prev) prev.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'sumoConfirmModal';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.style.cssText = 'position:fixed;inset:0;z-index:9800;background:rgba(24,12,4,0.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';

      const card = document.createElement('div');
      card.className = 'tactile-panel tactile-pop-in';
      card.style.cssText = 'width:min(380px,100%);padding:18px 20px;text-align:center;color:#3b2010;';

      const h = document.createElement('div');
      h.style.cssText = "font-family:var(--font-title,'Luckiest Guy','Fredoka',Arial,sans-serif);font-size:19px;font-weight:400;letter-spacing:0.03em;margin-bottom:8px;color:#3b2010;";
      h.textContent = title;

      const p = document.createElement('div');
      p.style.cssText = "font-family:var(--font-body,'Fredoka',Arial,sans-serif);font-size:13.5px;font-weight:600;color:#7a5534;margin-bottom:16px;line-height:1.4;";
      p.textContent = message;

      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.id = 'sumoConfirmCancelBtn';
      cancelBtn.className = 'btn-3d btn-3d-cream';
      cancelBtn.style.cssText = 'padding:9px 18px;font-size:13px;';
      cancelBtn.textContent = cancelLabel;

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.id = 'sumoConfirmOkBtn';
      okBtn.className = 'btn-3d btn-3d-red';
      okBtn.style.cssText = 'padding:9px 18px;font-size:13px;';
      okBtn.textContent = confirmLabel;

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') done(false);
      };

      cancelBtn.addEventListener('click', () => done(false));
      okBtn.addEventListener('click', () => done(true));
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(false); });
      document.addEventListener('keydown', onKey);

      row.appendChild(cancelBtn);
      row.appendChild(okBtn);
      card.appendChild(h);
      card.appendChild(p);
      card.appendChild(row);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
    });
  }

  function compressAvatarFile(file, size = 128) {
    return new Promise((resolve, reject) => {
      const hasImageMime = !!(file && file.type && file.type.startsWith('image/'));
      const hasImageExt = !!(file && file.name && /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i.test(file.name));
      if (!file || (!hasImageMime && !hasImageExt)) {
        reject(new Error('Please choose a valid image file (PNG, JPG, WebP, or GIF).'));
        return;
      }

      const loadImage = (src, revokeAfter) => {
        const img = new Image();
        img.onerror = () => {
          if (revokeAfter) URL.revokeObjectURL(src);
          reject(new Error('Could not decode the selected image file.'));
        };
        img.onload = () => {
          try {
            let dataUrl = '';
            const steps = [
              [size, 'image/webp', 0.76],
              [size, 'image/webp', 0.56],
              [96, 'image/jpeg', 0.62],
              [80, 'image/jpeg', 0.48]
            ];
            for (const [dim, mime, q] of steps) {
              const canvas = document.createElement('canvas');
              canvas.width = dim;
              canvas.height = dim;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#14141c';
              ctx.fillRect(0, 0, dim, dim);
              const w = img.naturalWidth || img.width || dim;
              const h = img.naturalHeight || img.height || dim;
              const minSide = Math.min(w, h);
              const sx = Math.max(0, (w - minSide) / 2);
              const sy = Math.max(0, (h - minSide) / 2);
              ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, dim, dim);
              const candidate = canvas.toDataURL(mime, q);
              dataUrl = candidate.startsWith('data:image/png') ? canvas.toDataURL('image/jpeg', q) : candidate;
              if (dataUrl.length <= 28000) break;
            }
            if (revokeAfter) URL.revokeObjectURL(src);
            resolve(dataUrl);
          } catch (e) {
            if (revokeAfter) URL.revokeObjectURL(src);
            reject(e);
          }
        };
        img.src = src;
      };

      if (typeof URL !== 'undefined' && URL.createObjectURL) {
        try {
          const objUrl = URL.createObjectURL(file);
          loadImage(objUrl, true);
          return;
        } catch {
          // fallback to FileReader
        }
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.onload = () => loadImage(reader.result, false);
      reader.readAsDataURL(file);
    });
  }

  const EYE_OPEN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  function ensurePasswordToggleStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('sumoPwToggleStyle')) return;
    const st = document.createElement('style');
    st.id = 'sumoPwToggleStyle';
    st.textContent = `
      .pw-field-wrap {
        position: relative;
        display: flex;
        align-items: center;
        width: 100%;
      }
      .pw-field-wrap input {
        width: 100%;
        padding-right: 42px !important;
      }
      .pw-toggle-btn {
        position: absolute;
        right: 6px;
        top: 50%;
        transform: translateY(-50%);
        width: 32px;
        height: 32px;
        border: none;
        border-radius: 9px;
        background: transparent;
        color: #7a5534;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background-color 0.14s ease, color 0.14s ease;
      }
      .pw-toggle-btn:hover {
        background: rgba(182, 140, 92, 0.2);
        color: #3b2010;
      }
      .pw-toggle-btn:focus-visible {
        outline: 2px solid #2ab873;
        outline-offset: 1px;
      }
    `;
    document.head.appendChild(st);
  }

  function attachPasswordToggle(input) {
    if (!input || input.dataset.pwToggleInit === '1') return;
    ensurePasswordToggleStyle();
    input.dataset.pwToggleInit = '1';

    let wrap = input.parentElement;
    if (!wrap || !wrap.classList.contains('pw-field-wrap')) {
      wrap = document.createElement('div');
      wrap.className = 'pw-field-wrap';
      if (input.parentNode) {
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);
      }
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-toggle-btn';
    btn.setAttribute('aria-label', 'Show password');
    btn.setAttribute('aria-pressed', 'false');
    btn.title = 'Show password';
    btn.innerHTML = EYE_OPEN_SVG;

    btn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      btn.title = showing ? 'Show password' : 'Hide password';
      btn.innerHTML = showing ? EYE_OPEN_SVG : EYE_OFF_SVG;
    });

    wrap.appendChild(btn);
  }

  function initPasswordToggles(root) {
    const scope = root && root.querySelectorAll ? root : document;
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('input[type="password"], input[data-pw-toggle="1"]').forEach((inp) => {
      attachPasswordToggle(inp);
    });
  }

  function installGlobalButtonPressFeedback() {
    if (typeof document === 'undefined' || global.__sumoPressInstalled) return;
    global.__sumoPressInstalled = true;
    const selector = 'button, .btn, .btn-3d, .sumo-btn, .push-btn, .panel-btn, .auth-tab, .sl-btn';
    let activeEl = null;
    const clearPress = () => {
      if (activeEl) {
        activeEl.classList.remove('is-pressed');
        activeEl = null;
      }
    };
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest(selector) : null;
      if (!btn || btn.disabled) return;
      clearPress();
      activeEl = btn;
      btn.classList.add('is-pressed');
    }, { passive: true });
    document.addEventListener('pointerup', clearPress, { passive: true });
    document.addEventListener('pointercancel', clearPress, { passive: true });
    global.addEventListener('blur', clearPress, { passive: true });
  }

  async function withButtonLock(btn, busyText, fn) {
    if (!btn) return fn();
    if (btn.dataset.submitting === 'true' || btn.disabled) return;
    const prevDisabled = btn.disabled;
    const prevText = btn.textContent;
    btn.dataset.submitting = 'true';
    btn.classList.add('btn-loading');
    btn.disabled = true;
    if (busyText && !btn.querySelector('svg')) btn.textContent = busyText;
    try {
      return await fn();
    } finally {
      delete btn.dataset.submitting;
      btn.classList.remove('btn-loading');
      btn.disabled = prevDisabled;
      if (busyText && !btn.querySelector('svg')) btn.textContent = prevText;
    }
  }

  installGlobalButtonPressFeedback();

  global.SumoAuth = {
    AVATAR_STYLES,
    getToken,
    setSession,
    clearSession,
    getCachedUser,
    apiFetch,
    fetchCurrentUser,
    logout,
    avatarColor,
    renderAvatarEl,
    compressAvatarFile,
    confirmDialog,
    attachPasswordToggle,
    initPasswordToggles,
    withButtonLock
  };
})(window);
