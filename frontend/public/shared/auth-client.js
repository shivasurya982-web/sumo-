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
    const res = await fetch(resolvedUrl, { ...options, headers });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (res.status === 401 && token) {
      clearSession();
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function fetchCurrentUser() {
    const token = getToken();
    if (!token) return null;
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
    }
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
    el.style.background = avatarColor(u.avatar);
    el.style.overflow = 'hidden';
    el.innerHTML = '';
    if (u.avatarImage && typeof u.avatarImage === 'string' && u.avatarImage.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.src = u.avatarImage;
      img.alt = u.username || 'Avatar';
      img.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block; border-radius:50%;';
      el.appendChild(img);
    } else {
      el.textContent = (u.username || 'S')[0].toUpperCase();
    }
  }

  function compressAvatarFile(file, size = 144) {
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
            let targetSize = size;
            let dataUrl = '';
            const steps = [
              [targetSize, 0.82],
              [targetSize, 0.64],
              [112, 0.56]
            ];
            for (const [dim, q] of steps) {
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
              dataUrl = canvas.toDataURL('image/jpeg', q);
              if (dataUrl.length <= 280000) break;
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
    compressAvatarFile
  };
})(window);
