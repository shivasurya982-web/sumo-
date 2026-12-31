/**
 * Sumo Party — 7-Category Audio & Notifications Settings Modal UI
 * Controls Master, Music, UI, Gameplay, Character, Notifications & Dojo Ambience
 * independently with tactile 3D switches, sliders, Mute All, and live previews.
 */
(function (global) {
  'use strict';

  function injectStyles() {
    if (document.getElementById('sumo-audio-settings-style')) return;
    var st = document.createElement('style');
    st.id = 'sumo-audio-settings-style';
    st.textContent = [
      '.audio-modal-backdrop {',
      '  position: fixed; inset: 0; z-index: 9500;',
      '  background: rgba(24, 12, 4, 0.72);',
      '  backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px);',
      '  display: flex; align-items: center; justify-content: center;',
      '  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));',
      '}',
      '.audio-modal-backdrop.hidden { display: none !important; }',
      '.audio-modal-card {',
      '  width: min(460px, 100%); max-height: min(88dvh, 690px);',
      '  display: flex; flex-direction: column; overflow: hidden;',
      '  padding: 18px 20px; color: #3d220e;',
      '}',
      '.audio-modal-head {',
      '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
      '  padding-bottom: 12px; border-bottom: 2px solid rgba(25, 141, 86, 0.22); flex-shrink: 0;',
      '}',
      '.audio-modal-title {',
      '  display: inline-flex; align-items: center; gap: 9px;',
      '  font-size: 19px; font-weight: 800; color: #3d220e;',
      '}',
      '.audio-settings-scroll {',
      '  overflow-y: auto; overscroll-behavior: contain; padding: 12px 2px 4px; flex: 1 1 auto;',
      '}',
      '.audio-settings-group { display: flex; flex-direction: column; gap: 10px; }',
      '.audio-row {',
      '  background: rgba(255, 250, 238, 0.9);',
      '  border: 2px solid rgba(112, 69, 32, 0.16);',
      '  border-radius: 14px; padding: 10px 12px;',
      '  box-shadow: 0 3px 0 rgba(95, 52, 20, 0.1), inset 0 2px 0 rgba(255,255,255,0.85);',
      '  transition: opacity .15s ease;',
      '}',
      '.audio-row.is-off { opacity: 0.62; }',
      '.audio-row-top {',
      '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
      '}',
      '.audio-row-label {',
      '  font-size: 14px; font-weight: 800; color: #43250f;',
      '  display: flex; flex-direction: column; line-height: 1.2;',
      '}',
      '.audio-row-sub {',
      '  font-size: 11.5px; font-weight: 600; color: #7a5534; margin-top: 2px;',
      '}',
      '.audio-row-controls {',
      '  display: inline-flex; align-items: center; gap: 10px; flex-shrink: 0;',
      '}',
      '.audio-row-val {',
      '  font-size: 13px; font-weight: 800; color: #198d56; min-width: 38px; text-align: right;',
      '  font-variant-numeric: tabular-nums;',
      '}',
      '.audio-slider-wrap { margin-top: 8px; }',
      '.audio-slider-wrap input[type="range"] { width: 100%; display: block; }',
      '.audio-modal-foot {',
      '  display: flex; gap: 10px; padding-top: 12px; margin-top: 8px;',
      '  border-top: 2px solid rgba(25, 141, 86, 0.18); flex-shrink: 0;',
      '}',
      '@media (max-width: 480px) {',
      '  .audio-modal-card { padding: 14px 14px; }',
      '  .audio-row { padding: 9px 10px; }',
      '  .audio-modal-title { font-size: 17px; }',
      '}',
    ].join('\n');
    document.head.appendChild(st);
  }

  var CATEGORY_ROWS = [
    { key: 'master',       volProp: 'masterVolume',       enProp: null,                   label: 'Master Volume',        sub: 'Overall loudness ceiling across all audio',   preview: 'ui_volume_preview' },
    { key: 'music',        volProp: 'musicVolume',        enProp: 'musicEnabled',         label: 'Background Music',     sub: 'Japanese dojo music across all screens',      preview: null },
    { key: 'ui',           volProp: 'uiVolume',           enProp: 'uiEnabled',            label: 'UI & Menu Sounds',     sub: 'Buttons, popups, switches, tabs & auth',      preview: 'ui_volume_preview' },
    { key: 'gameplay',     volProp: 'gameplayVolume',     enProp: 'gameplayEnabled',      label: 'Gameplay & Dojo SFX',  sub: 'Footsteps, pushes, collisions & round bells', preview: 'push_impact' },
    { key: 'character',    volProp: 'characterVolume',    enProp: 'characterEnabled',     label: 'Sumo Character Voices',sub: 'Efforts, bumps, surprises & victory cheers',  preview: 'char_effort' },
    { key: 'notification', volProp: 'notificationVolume', enProp: 'notificationsEnabled', label: 'Multiplayer Alerts',   sub: 'Invites, friend activity, chat & room alerts',preview: 'chat_received' },
    { key: 'ambience',     volProp: 'ambienceVolume',     enProp: 'ambienceEnabled',      label: 'Dojo Ambience',        sub: 'Subtle room air, wood creaks & arena crowd',  preview: 'floor_creak' },
  ];

  function createPreviewThrottle(ms) {
    var last = 0;
    return function (actionName) {
      var now = Date.now();
      if ((now - last) < ms) return;
      last = now;
      if (global.SumoAudio && actionName) {
        global.SumoAudio.unlock().then(function () {
          global.SumoAudio.playSfx(actionName);
        });
      }
    };
  }

  var previewSound = createPreviewThrottle(260);

  function buildRowsHtml() {
    return CATEGORY_ROWS.map(function (row) {
      var toggleHtml = row.enProp
        ? '<input type="checkbox" id="audioEn_' + row.key + '" class="tactile-switch" aria-label="Enable ' + row.label + '">'
        : '';
      return [
        '<div class="audio-row" id="audioRow_' + row.key + '">',
        '  <div class="audio-row-top">',
        '    <span class="audio-row-label">' + row.label + '<span class="audio-row-sub">' + row.sub + '</span></span>',
        '    <div class="audio-row-controls">',
        '      <span class="audio-row-val" id="audioVal_' + row.key + '">80%</span>',
        toggleHtml,
        '    </div>',
        '  </div>',
        '  <div class="audio-slider-wrap">',
        '    <input type="range" id="audioVol_' + row.key + '" class="tactile-slider" data-sfx="none" min="0" max="100" step="1" aria-label="' + row.label + ' Volume">',
        '  </div>',
        '</div>',
      ].join('\n');
    }).join('\n');
  }

  function ensureModal() {
    var backdrop = document.getElementById('audioSettingsModal');
    if (backdrop) return backdrop;
    injectStyles();

    backdrop = document.createElement('div');
    backdrop.id = 'audioSettingsModal';
    backdrop.className = 'audio-modal-backdrop hidden';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'audioSettingsTitle');

    backdrop.innerHTML = [
      '<div class="tactile-panel tactile-pop-in audio-modal-card">',
      '  <div class="audio-modal-head">',
      '    <div class="audio-modal-title" id="audioSettingsTitle">',
      '      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#198d56" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
      '      Audio &amp; Sound Mixer',
      '    </div>',
      '    <button type="button" id="closeAudioSettingsBtn" data-sfx="ui_close" class="btn-3d btn-3d-red" style="width:34px;height:34px;padding:0;font-size:18px;line-height:1;" aria-label="Close Audio Settings">&times;</button>',
      '  </div>',
      '  <div class="audio-settings-scroll">',
      '    <div class="audio-settings-group">',
      '      <div class="audio-row" style="border-color:rgba(249,115,22,0.38);">',
      '        <div class="audio-row-top">',
      '          <span class="audio-row-label">Mute All Audio<span class="audio-row-sub">Silences every channel without losing mix levels</span></span>',
      '          <input type="checkbox" id="audioMuteAllToggle" class="tactile-switch" aria-label="Mute all audio">',
      '        </div>',
      '      </div>',
      buildRowsHtml(),
      '    </div>',
      '  </div>',
      '  <div class="audio-modal-foot">',
      '    <button type="button" id="resetAudioSettingsBtn" data-sfx="ui_secondary" class="btn-3d btn-3d-mint" style="flex:0 0 auto;padding:11px 14px;font-size:13.5px;">Reset</button>',
      '    <button type="button" id="doneAudioSettingsBtn" data-sfx="ui_close" class="btn-3d btn-3d-orange" style="flex:1 1 auto;padding:11px 18px;font-size:15px;">Done</button>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.appendChild(backdrop);

    var closeBtn = backdrop.querySelector('#closeAudioSettingsBtn');
    var doneBtn = backdrop.querySelector('#doneAudioSettingsBtn');
    var resetBtn = backdrop.querySelector('#resetAudioSettingsBtn');
    var muteChk = backdrop.querySelector('#audioMuteAllToggle');

    closeBtn.addEventListener('click', close);
    doneBtn.addEventListener('click', close);
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) close();
    });

    function syncUI(s) {
      if (!s) return;
      muteChk.checked = Boolean(s.muted);
      CATEGORY_ROWS.forEach(function (row) {
        var sl = backdrop.querySelector('#audioVol_' + row.key);
        var valEl = backdrop.querySelector('#audioVal_' + row.key);
        var enEl = row.enProp ? backdrop.querySelector('#audioEn_' + row.key) : null;
        var wrapEl = backdrop.querySelector('#audioRow_' + row.key);
        var pct = Math.round((Number(s[row.volProp]) || 0) * 100);
        if (sl) {
          sl.value = String(pct);
          sl.style.setProperty('--pct', pct + '%');
        }
        if (valEl) valEl.textContent = pct + '%';
        if (enEl) enEl.checked = Boolean(s[row.enProp]);
        if (wrapEl) {
          var off = Boolean(s.muted) || (enEl && !enEl.checked);
          wrapEl.classList.toggle('is-off', off);
        }
      });
    }

    muteChk.addEventListener('change', function () {
      if (!global.SumoAudio) return;
      var next = global.SumoAudio.updateSettings({ muted: muteChk.checked });
      syncUI(next);
      if (!next.muted) previewSound('ui_volume_preview');
    });

    resetBtn.addEventListener('click', function () {
      if (!global.SumoAudio) return;
      var next = global.SumoAudio.updateSettings({
        masterVolume: 0.82,
        musicVolume: 0.48,
        uiVolume: 0.78,
        gameplayVolume: 0.86,
        characterVolume: 0.76,
        notificationVolume: 0.82,
        ambienceVolume: 0.42,
        musicEnabled: true,
        uiEnabled: true,
        gameplayEnabled: true,
        characterEnabled: true,
        notificationsEnabled: true,
        ambienceEnabled: true,
        muted: false,
      });
      syncUI(next);
      previewSound('ui_volume_preview');
    });

    CATEGORY_ROWS.forEach(function (row) {
      var sl = backdrop.querySelector('#audioVol_' + row.key);
      var enEl = row.enProp ? backdrop.querySelector('#audioEn_' + row.key) : null;
      if (sl) {
        sl.addEventListener('input', function () {
          if (!global.SumoAudio) return;
          var patch = {};
          patch[row.volProp] = Number(sl.value) / 100;
          syncUI(global.SumoAudio.updateSettings(patch));
          if (row.preview) previewSound(row.preview);
        });
      }
      if (enEl) {
        enEl.addEventListener('change', function () {
          if (!global.SumoAudio) return;
          var patch = {};
          patch[row.enProp] = enEl.checked;
          var next = global.SumoAudio.updateSettings(patch);
          syncUI(next);
          if (enEl.checked && row.preview) previewSound(row.preview);
        });
      }
    });

    if (global.SumoAudio) {
      syncUI(global.SumoAudio.getSettings());
      global.SumoAudio.onSettingsChange(syncUI);
    }

    return backdrop;
  }

  function open() {
    var backdrop = ensureModal();
    backdrop.classList.remove('hidden');
    if (global.SumoAudio) {
      global.SumoAudio.unlock().then(function () {
        global.SumoAudio.playSfx('ui_popup_open');
      });
    }
  }

  function close() {
    var backdrop = document.getElementById('audioSettingsModal');
    if (backdrop && !backdrop.classList.contains('hidden')) {
      backdrop.classList.add('hidden');
      if (global.SumoAudio) global.SumoAudio.playSfx('ui_popup_close');
    }
  }

  function bindTriggers() {
    document.querySelectorAll('[data-audio-settings]').forEach(function (btn) {
      if (btn.dataset.audioBound) return;
      btn.dataset.audioBound = '1';
      btn.addEventListener('click', open);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTriggers);
  } else {
    bindTriggers();
  }

  global.SumoAudioSettings = {
    open: open,
    close: close,
    bindTriggers: bindTriggers,
  };
})(window);
