/**
 * Shared Sumo Party Arena Renderer & SVG Assets.
 * Used by both host.html and controller.html so every connected device
 * renders an identical Dohyo ring, wrestlers, nameplates, and dust effects.
 */
(function (global) {
  'use strict';

  const ARENA_WIDTH = 500;
  const ARENA_HEIGHT = 420;

  const WRESTLER_SVG = `
    <svg class="wrestler-svg" viewBox="0 0 64 64">
      <ellipse cx="29" cy="35" rx="22" ry="20" fill="rgba(0,0,0,0.34)" />
      <g class="arms-group">
        <g class="arm arm-top">
          <path class="body-skin" d="M 27 18 C 34 13, 42 12, 45 15 C 47 18, 38 23, 27 23 Z" />
          <g class="hand">
            <ellipse cx="46" cy="14" rx="4.5" ry="3.5" class="body-skin" />
            <path class="body-skin" d="M 44 17 C 46 20.5, 43 21.5, 41 18 Z" />
            <path class="body-skin" d="M 48 16 C 54 17.5, 55 15.5, 49 14.5 Z" />
            <path class="body-skin" d="M 49 14.5 C 57 14.5, 57 12.5, 49 12 Z" />
            <path class="body-skin" d="M 48 12 C 55 10.5, 54 8.5, 47 10 Z" />
            <path class="body-skin" d="M 46 10 C 52 7.5, 50 6, 44 8 Z" />
          </g>
        </g>
        <g class="arm arm-bottom">
          <path class="body-skin" d="M 27 46 C 34 51, 42 52, 45 49 C 47 46, 38 41, 27 41 Z" />
          <g class="hand">
            <ellipse cx="46" cy="50" rx="4.5" ry="3.5" class="body-skin" />
            <path class="body-skin" d="M 44 47 C 46 43.5, 43 42.5, 41 46 Z" />
            <path class="body-skin" d="M 48 48 C 54 46.5, 55 48.5, 49 49.5 Z" />
            <path class="body-skin" d="M 49 49.5 C 57 49.5, 57 51.5, 49 52 Z" />
            <path class="body-skin" d="M 48 52 C 55 53.5, 54 55.5, 47 54 Z" />
            <path class="body-skin" d="M 46 54 C 52 56.5, 50 58, 44 56 Z" />
          </g>
        </g>
      </g>
      <path class="body-skin body-torso" d="M 16 16 C 24 10, 36 10, 42 16 C 48 22, 48 42, 42 48 C 36 54, 24 54, 16 48 C 9 41, 9 23, 16 16 Z" />
      <path d="M 39 23 C 44 27, 44 37, 39 41" fill="none" stroke="var(--skin-shade)" stroke-width="1.8" stroke-linecap="round" />
      <path class="belt" d="M 14 18 C 20 16, 26 16, 30 18 L 30 46 C 26 48, 20 48, 14 46 Z" stroke="#111" stroke-width="1.2" />
      <rect class="belt" x="9" y="27" width="6" height="10" rx="3" stroke="#111" stroke-width="1" />
      <line x1="30" y1="26" x2="36" y2="26" stroke="#fef08a" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="30" y1="32" x2="37" y2="32" stroke="#fef08a" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="30" y1="38" x2="36" y2="38" stroke="#fef08a" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="32" cy="32" rx="12" ry="11" class="body-skin" />
      <ellipse cx="32" cy="20" rx="2.8" ry="1.8" class="body-skin" />
      <ellipse cx="32" cy="44" rx="2.8" ry="1.8" class="body-skin" />
      <circle cx="39" cy="28" r="2.2" fill="#1e1b18" />
      <circle cx="39" cy="36" r="2.2" fill="#1e1b18" />
      <circle cx="40" cy="27.5" r="0.7" fill="#ffffff" />
      <circle cx="40" cy="35.5" r="0.7" fill="#ffffff" />
      <path d="M 36 26 L 41 27.5" stroke="#1e1b18" stroke-width="1.6" stroke-linecap="round" />
      <path d="M 36 38 L 41 36.5" stroke="#1e1b18" stroke-width="1.6" stroke-linecap="round" />
      <path d="M 43 32 L 41 32" stroke="var(--skin-shade)" stroke-width="1.5" stroke-linecap="round" />
      <path class="topknot" d="M 20 23 C 27 23, 30 27, 30 32 C 30 37, 27 41, 20 41 C 17 37, 17 27, 20 23 Z" />
      <ellipse cx="17.5" cy="32" rx="2" ry="3.5" fill="#fef08a" stroke="#ca8a04" stroke-width="0.7" />
      <path class="topknot" d="M 17 32 C 12 28, 5 24, 4 32 C 5 40, 12 36, 17 32 Z" stroke="#111" stroke-width="0.8" />
    </svg>`;

  function buildArenaDOM(scalerEl) {
    if (!scalerEl) return;
    scalerEl.innerHTML = `
      <div class="dohyo-platform">
        <div class="sand-texture"></div>
        <div class="fusa fusa-nw" title="Black Tassel (North / Genbu)"></div>
        <div class="fusa fusa-ne" title="Green Tassel (East / Seiryu)"></div>
        <div class="fusa fusa-se" title="Red Tassel (South / Suzaku)"></div>
        <div class="fusa fusa-sw" title="White Tassel (West / Byakko)"></div>
        <div class="shio-box shio-west" title="Salt Basket"><div class="shio-salt"></div></div>
        <div class="shio-box shio-east" title="Salt Basket"><div class="shio-salt"></div></div>
      </div>
      <div class="sumo-ring">
        <div class="shikiri-sen shikiri-left"></div>
        <div class="shikiri-sen shikiri-right"></div>
      </div>
      ${[1, 2, 3, 4, 5, 6].map((n) => `
        <div id="p${n}" class="wrestler hidden"></div>
        <div id="lbl${n}" class="wrestler-nameplate hidden"></div>
      `).join('')}
    `;
    _lastConfigKey = '';
    _cacheNodes();
  }

  const _els = [];
  const _lbls = [];
  let _lastConfigKey = '';

  function _cacheNodes() {
    for (let i = 0; i < 6; i++) {
      _els[i] = document.getElementById('p' + (i + 1));
      _lbls[i] = document.getElementById('lbl' + (i + 1));
    }
  }

  function configureWrestlers(numPlayers, colors, names, highlightIndex) {
    const cfgKey = JSON.stringify([numPlayers, colors, names, highlightIndex]);
    if (cfgKey === _lastConfigKey && _els[0]) return;
    _lastConfigKey = cfgKey;
    _cacheNodes();

    for (let i = 0; i < 6; i++) {
      const el = _els[i] || document.getElementById('p' + (i + 1));
      const lbl = _lbls[i] || document.getElementById('lbl' + (i + 1));
      const active = i < numPlayers;
      if (el) {
        el.classList.toggle('hidden', !active);
        if (active) {
          if (!el.firstElementChild) el.innerHTML = WRESTLER_SVG;
          el.style.setProperty('--belt-color', (colors && colors[i]) || '#ef4444');
        }
      }
      if (lbl) {
        lbl.classList.toggle('hidden', !active);
        if (active) {
          const displayName = (names && names[i]) ? names[i] : `P${i + 1}`;
          lbl.textContent = displayName;
          lbl.style.borderColor = (colors && colors[i]) || '#ef4444';
          lbl.classList.toggle('is-self', highlightIndex === i);
        }
      }
    }
  }

  function updateWrestlerTransform(index, x, y, angle, isPushing, isEliminated) {
    const el = _els[index] || document.getElementById('p' + (index + 1));
    const lbl = _lbls[index] || document.getElementById('lbl' + (index + 1));
    if (el) {
      el.style.transform = `translate3d(${x - 32}px, ${y - 32}px, 0) rotate(${angle}deg)`;
      if (typeof isPushing === 'boolean') {
        el.classList.toggle('pushing', isPushing);
      }
      if (typeof isEliminated === 'boolean') {
        el.classList.toggle('eliminated', isEliminated);
      }
    }
    if (lbl) {
      lbl.style.transform = `translate3d(${x}px, ${y - 44}px, 0) translateX(-50%)`;
      if (typeof isEliminated === 'boolean') {
        lbl.classList.toggle('eliminated', isEliminated);
      }
    }
  }

  function spawnDustIn(scalerEl, x, y) {
    if (!scalerEl) return;
    const dust = document.createElement('div');
    dust.className = 'sumo-dust';
    dust.style.left = `${x - 12}px`;
    dust.style.top = `${y - 12}px`;
    scalerEl.appendChild(dust);
    setTimeout(() => dust.remove(), 320);
  }

  function computeScale(arenaEl, scalerEl) {
    if (!arenaEl || !scalerEl) return null;
    const w = arenaEl.clientWidth;
    const h = arenaEl.clientHeight;
    if (!w || !h) return null;
    const availableWidth = Math.max(20, w - 12);
    const availableHeight = Math.max(20, h - 10);
    const scale = Math.max(0.18, Math.min(availableWidth / ARENA_WIDTH, availableHeight / ARENA_HEIGHT));
    scalerEl.style.transform = `translate(-50%, -50%) scale(${scale})`;
    return scale;
  }

  function isMatchKeyboardActive() {
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    const isEd = active.isContentEditable || tag === 'TEXTAREA' || (tag === 'INPUT' && !active.readOnly && !active.disabled);
    if (!isEd) return false;
    const gs = document.getElementById('gameScreen');
    const ps = document.getElementById('playScreen');
    return Boolean((gs && !gs.classList.contains('hidden')) || (ps && !ps.classList.contains('hidden')));
  }

  function bindAutoScale(arenaEl, scalerEl) {
    if (!arenaEl || !scalerEl) return function () {};
    let rafId = 0;
    function schedule() {
      if (isMatchKeyboardActive()) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (isMatchKeyboardActive()) return;
        computeScale(arenaEl, scalerEl);
      });
    }
    function delayedSweep() {
      schedule();
      setTimeout(schedule, 120);
      setTimeout(schedule, 320);
    }

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(schedule);
      ro.observe(arenaEl);
      if (arenaEl.parentElement) ro.observe(arenaEl.parentElement);
    }
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', delayedSweep, { passive: true });
    document.addEventListener('fullscreenchange', delayedSweep, { passive: true });
    document.addEventListener('focusout', () => setTimeout(schedule, 160), { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', schedule, { passive: true });
      window.visualViewport.addEventListener('scroll', schedule, { passive: true });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(schedule).catch(() => {});
    }
    schedule();
    return schedule;
  }

  global.SumoArena = {
    ARENA_WIDTH,
    ARENA_HEIGHT,
    WRESTLER_SVG,
    buildArenaDOM,
    configureWrestlers,
    updateWrestlerTransform,
    spawnDustIn,
    computeScale,
    bindAutoScale
  };
})(window);
