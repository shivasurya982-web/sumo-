/**
 * Shared 3D Cartoon Japanese Sumo Dojo Backdrop Injector.
 * Builds a lightweight, non-interactive architectural dojo scene
 * (wooden walls, shoji screens, pillars, 3D floorboards, glowing lanterns,
 * cherry blossom branches & subtle drifting petals) behind all screens.
 */
(function () {
  'use strict';

  function makeLanternSvg(idSuffix) {
    return `
    <svg class="dojo-lantern-svg" viewBox="0 0 90 150" aria-hidden="true">
      <defs>
        <radialGradient id="lanternGlowGrad_${idSuffix}" cx="50%" cy="48%" r="55%">
          <stop offset="0%" stop-color="#fffce0" />
          <stop offset="48%" stop-color="#ffca3a" />
          <stop offset="88%" stop-color="#f97316" />
          <stop offset="100%" stop-color="#c2410c" />
        </radialGradient>
        <linearGradient id="lanternWoodCap_${idSuffix}" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#2b1407" />
          <stop offset="35%" stop-color="#6b3716" />
          <stop offset="70%" stop-color="#4a240d" />
          <stop offset="100%" stop-color="#231005" />
        </linearGradient>
      </defs>
      <!-- Hanging cord -->
      <line x1="45" y1="0" x2="45" y2="26" stroke="#2e1708" stroke-width="3.5" stroke-linecap="round" />
      <circle cx="45" cy="25" r="4" fill="#d97706" stroke="#3c1b08" stroke-width="1.5" />
      <!-- Top cap -->
      <rect x="24" y="25" width="42" height="11" rx="4.5" fill="url(#lanternWoodCap_${idSuffix})" stroke="#231005" stroke-width="2" />
      <!-- Lantern body -->
      <path d="M 22 36 C 7 54, 7 98, 22 116 L 68 116 C 83 98, 83 54, 68 36 Z" fill="url(#lanternGlowGrad_${idSuffix})" stroke="#5c2408" stroke-width="2.5" />
      <!-- Specular shine -->
      <ellipse cx="32" cy="60" rx="7" ry="16" fill="rgba(255,255,255,0.45)" transform="rotate(-10 32 60)" />
      <!-- Horizontal bamboo ribs -->
      <path d="M 15 52 Q 45 58 75 52" fill="none" stroke="rgba(124, 45, 18, 0.35)" stroke-width="2" />
      <path d="M 11 69 Q 45 76 79 69" fill="none" stroke="rgba(124, 45, 18, 0.38)" stroke-width="2" />
      <path d="M 12 87 Q 45 94 78 87" fill="none" stroke="rgba(124, 45, 18, 0.38)" stroke-width="2" />
      <path d="M 17 103 Q 45 109 73 103" fill="none" stroke="rgba(124, 45, 18, 0.35)" stroke-width="2" />
      <!-- Sumo crest circle -->
      <circle cx="45" cy="76" r="13" fill="none" stroke="rgba(124, 24, 16, 0.55)" stroke-width="2.2" />
      <circle cx="45" cy="76" r="6" fill="rgba(124, 24, 16, 0.45)" />
      <!-- Bottom cap -->
      <rect x="24" y="115" width="42" height="10" rx="4" fill="url(#lanternWoodCap_${idSuffix})" stroke="#231005" stroke-width="2" />
      <!-- Tassel -->
      <line x1="45" y1="125" x2="45" y2="144" stroke="#b91c1c" stroke-width="4" stroke-linecap="round" />
      <circle cx="45" cy="127" r="3.5" fill="#fbbf24" stroke="#5c2408" stroke-width="1.2" />
    </svg>`;
  }

  const SAKURA_BRANCH_SVG = `
    <svg class="dojo-sakura-svg" viewBox="0 0 220 140" aria-hidden="true">
      <path d="M -8 18 Q 52 24, 96 50 Q 138 72, 184 62" fill="none" stroke="#4a2612" stroke-width="9" stroke-linecap="round" />
      <path d="M 55 32 Q 78 14, 114 16" fill="none" stroke="#4a2612" stroke-width="5.5" stroke-linecap="round" />
      <path d="M 102 52 Q 116 84, 146 96" fill="none" stroke="#4a2612" stroke-width="4.5" stroke-linecap="round" />
      <g transform="translate(36,24)">
        <circle cx="0" cy="-9" r="7" fill="#ffd6e5" /><circle cx="9" cy="-2" r="7" fill="#ffb8d1" />
        <circle cx="5" cy="8" r="7" fill="#ffd6e5" /><circle cx="-6" cy="8" r="7" fill="#ffb8d1" />
        <circle cx="-9" cy="-2" r="7" fill="#ffc7dc" /><circle cx="0" cy="0" r="4" fill="#fbbf24" />
      </g>
      <g transform="translate(96,20) scale(0.85)">
        <circle cx="0" cy="-9" r="7" fill="#ffd6e5" /><circle cx="9" cy="-2" r="7" fill="#ffb8d1" />
        <circle cx="5" cy="8" r="7" fill="#ffd6e5" /><circle cx="-6" cy="8" r="7" fill="#ffb8d1" />
        <circle cx="-9" cy="-2" r="7" fill="#ffc7dc" /><circle cx="0" cy="0" r="4" fill="#fbbf24" />
      </g>
      <g transform="translate(122,52) scale(1.05)">
        <circle cx="0" cy="-9" r="7" fill="#ffe4ef" /><circle cx="9" cy="-2" r="7" fill="#ffb8d1" />
        <circle cx="5" cy="8" r="7" fill="#ffd6e5" /><circle cx="-6" cy="8" r="7" fill="#ffb8d1" />
        <circle cx="-9" cy="-2" r="7" fill="#ffc7dc" /><circle cx="0" cy="0" r="4" fill="#fbbf24" />
      </g>
      <g transform="translate(174,60) scale(0.9)">
        <circle cx="0" cy="-9" r="7" fill="#ffd6e5" /><circle cx="9" cy="-2" r="7" fill="#ff9ec2" />
        <circle cx="5" cy="8" r="7" fill="#ffd6e5" /><circle cx="-6" cy="8" r="7" fill="#ffb8d1" />
        <circle cx="-9" cy="-2" r="7" fill="#ffc7dc" /><circle cx="0" cy="0" r="4" fill="#fbbf24" />
      </g>
      <g transform="translate(142,92) scale(0.75)">
        <circle cx="0" cy="-9" r="7" fill="#ffe4ef" /><circle cx="9" cy="-2" r="7" fill="#ffb8d1" />
        <circle cx="5" cy="8" r="7" fill="#ffd6e5" /><circle cx="-6" cy="8" r="7" fill="#ffb8d1" />
        <circle cx="-9" cy="-2" r="7" fill="#ffc7dc" /><circle cx="0" cy="0" r="4" fill="#fbbf24" />
      </g>
    </svg>`;

  function injectDojoScene() {
    if (document.getElementById('dojoBackdropScene')) return;
    const scene = document.createElement('div');
    scene.id = 'dojoBackdropScene';
    scene.className = 'dojo-scene';
    scene.setAttribute('aria-hidden', 'true');

    scene.innerHTML = `
      <!-- Upper Wooden Dojo Wall & Sunlit Shoji Windows -->
      <div class="dojo-wall">
        <div class="dojo-shoji dojo-shoji-left"></div>
        <div class="dojo-shoji dojo-shoji-center"></div>
        <div class="dojo-shoji dojo-shoji-right"></div>
        <div class="dojo-wainscot"></div>
      </div>

      <!-- 3D Perspective Wooden Dojo Floorboards -->
      <div class="dojo-floor-wrap">
        <div class="dojo-floor-horizon"></div>
        <div class="dojo-floor-plane"></div>
        <div class="dojo-floor-glow"></div>
      </div>

      <!-- Structural Wooden Dojo Pillars -->
      <div class="dojo-pillar dojo-pillar-left"></div>
      <div class="dojo-pillar dojo-pillar-right"></div>

      <!-- Top Carved Wooden Crossbeam -->
      <div class="dojo-top-beam">
        <div class="dojo-shimenawa"></div>
      </div>

      <!-- Subtle Sakura Branches -->
      <div class="dojo-sakura dojo-sakura-left">${SAKURA_BRANCH_SVG}</div>
      <div class="dojo-sakura dojo-sakura-right">${SAKURA_BRANCH_SVG}</div>

      <!-- Glowing Traditional Japanese Paper Lanterns -->
      <div class="dojo-lantern dojo-lantern-l1">
        <div class="dojo-lantern-halo"></div>
        ${makeLanternSvg('l1')}
      </div>
      <div class="dojo-lantern dojo-lantern-r1">
        <div class="dojo-lantern-halo"></div>
        ${makeLanternSvg('r1')}
      </div>
      <div class="dojo-lantern dojo-lantern-l2">
        <div class="dojo-lantern-halo"></div>
        ${makeLanternSvg('l2')}
      </div>
      <div class="dojo-lantern dojo-lantern-r2">
        <div class="dojo-lantern-halo"></div>
        ${makeLanternSvg('r2')}
      </div>

      <!-- Gentle Drifting Cherry Blossom Petals -->
      <div class="dojo-petals">
        <span class="dojo-petal p1"></span>
        <span class="dojo-petal p2"></span>
        <span class="dojo-petal p3"></span>
        <span class="dojo-petal p4"></span>
        <span class="dojo-petal p5"></span>
        <span class="dojo-petal p6"></span>
      </div>

      <!-- Warm Sunbeam & Ambient Depth Vignette -->
      <div class="dojo-lighting"></div>
    `;

    document.body.insertBefore(scene, document.body.firstChild);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectDojoScene);
  } else {
    injectDojoScene();
  }
})();
