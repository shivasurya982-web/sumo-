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
      '  font-family: var(--font-title, "Luckiest Guy", "Fredoka", Arial, sans-serif);',
      '  font-size: 20px; font-weight: 400; letter-spacing: 0.03em; color: #3d220e;',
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
      '.settings-hub-list { display: flex; flex-direction: column; gap: 10px; }',
      '.settings-hub-item {',
      '  width: 100%; text-align: left; display: flex; align-items: center; gap: 12px;',
      '  padding: 13px 14px; border-radius: 16px; cursor: pointer;',
      '  background: linear-gradient(180deg, #fffdf8 0%, #f5e5c7 100%);',
      '  border: 2.5px solid #9e6b3d;',
      '  box-shadow: 0 4px 0 #7b4d27, inset 0 2px 0 rgba(255,255,255,0.9);',
      '  color: #3d220e; transition: transform .12s ease;',
      '}',
      '.settings-hub-item:hover { transform: translateY(-1.5px); }',
      '.settings-hub-item:active { transform: translateY(2.5px); box-shadow: 0 1.5px 0 #7b4d27; }',
      '.settings-hub-icon {',
      '  width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;',
      '  display: inline-flex; align-items: center; justify-content: center;',
      '  background: linear-gradient(180deg, #dcff6e 0%, #52d14a 52%, #1d9a5b 100%);',
      '  border: 2px solid #0e593f; color: #094532; box-shadow: 0 2.5px 0 #0e593f;',
      '}',
      '.settings-hub-icon.is-notify {',
      '  background: linear-gradient(180deg, #fff546 0%, #ffb703 52%, #ff7b00 100%);',
      '  border-color: #7b1416; color: #5a1214; box-shadow: 0 2.5px 0 #7b1416;',
      '}',
      '.settings-hub-text { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; }',
      '.settings-hub-title { font-family: var(--font-display, "Lilita One", "Fredoka", Arial, sans-serif); font-size: 16px; font-weight: 400; letter-spacing: 0.02em; color: #3d220e; }',
      '.settings-hub-sub { font-family: var(--font-body, "Fredoka", Arial, sans-serif); font-size: 12px; font-weight: 600; color: #7a5534; margin-top: 2px; }',
      '.settings-hub-arrow { font-size: 20px; font-weight: 700; color: #8d5e31; flex-shrink: 0; }',
      '.settings-sub-nav { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }',
      '.settings-sub-heading { font-family: var(--font-title, "Luckiest Guy", "Fredoka", Arial, sans-serif); font-size: 15px; font-weight: 400; color: #198d56; text-transform: uppercase; letter-spacing: 0.04em; }',
      '.hidden { display: none !important; }',
      '@media (max-width: 480px) {',
      '  .audio-modal-card { padding: 14px 14px; }',
      '  .audio-row { padding: 9px 10px; }',
      '  .audio-modal-title { font-size: 17px; }',
      '}',
      '@media (orientation: landscape) and (max-height: 520px) {',
      '  .audio-modal-card { width: min(620px, 96vw); max-height: calc(100dvh - 14px); padding: 12px 16px; }',
      '  .audio-settings-group { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
      '  .audio-modal-foot { padding-top: 8px; margin-top: 6px; }',
      '}',
    ].join('\n');
    document.head.appendChild(st);
  }

  var AUDIO_ROWS = [
    { key: 'master',       volProp: 'masterVolume',       enProp: null,                   label: 'Master Volume',        sub: 'Overall loudness ceiling across all audio',   preview: 'ui_volume_preview' },
    { key: 'music',        volProp: 'musicVolume',        enProp: 'musicEnabled',         label: 'Background Music',     sub: 'Japanese dojo music across all screens',      preview: null },
    { key: 'ui',           volProp: 'uiVolume',           enProp: 'uiEnabled',            label: 'UI & Menu Sounds',     sub: 'Buttons, popups, switches, tabs & auth',      preview: 'ui_volume_preview' },
    { key: 'gameplay',     volProp: 'gameplayVolume',     enProp: 'gameplayEnabled',      label: 'Gameplay & Dojo SFX',  sub: 'Footsteps, pushes, collisions & round bells', preview: 'push_impact' },
    { key: 'character',    volProp: 'characterVolume',    enProp: 'characterEnabled',     label: 'Sumo Character Voices',sub: 'Efforts, bumps, surprises & victory cheers',  preview: 'char_effort' },
    { key: 'ambience',     volProp: 'ambienceVolume',     enProp: 'ambienceEnabled',      label: 'Dojo Ambience',        sub: 'Subtle room air, wood creaks & arena crowd',  preview: 'floor_creak' },
  ];

  var NOTIFY_ROW = { key: 'notification', volProp: 'notificationVolume', enProp: 'notificationsEnabled', label: 'Notification Sounds', sub: 'Chimes for invites, friend activity, chat & room alerts', preview: 'chat_received' };
  var CATEGORY_ROWS = AUDIO_ROWS.concat([NOTIFY_ROW]);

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

  function buildRowHtml(row) {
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
  }

  function buildRowsHtml(rows) {
    return (rows || AUDIO_ROWS).map(buildRowHtml).join('\n');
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
      '      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#198d56" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
      '      Settings',
      '    </div>',
      '    <button type="button" id="closeAudioSettingsBtn" data-sfx="ui_close" class="btn-3d btn-3d-red" style="width:44px;height:44px;padding:0;font-size:20px;line-height:1;" aria-label="Close Settings">&times;</button>',
      '  </div>',
      '  <div class="audio-settings-scroll">',
      '    <div id="settingsHubView" class="settings-hub-list">',
      '      <button type="button" id="openAudioSettingsTabBtn" class="settings-hub-item">',
      '        <span class="settings-hub-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg></span>',
      '        <span class="settings-hub-text"><span class="settings-hub-title">Audio</span><span class="settings-hub-sub">Music, sound effects, character voices &amp; volume levels</span></span>',
      '        <span class="settings-hub-arrow">&#8250;</span>',
      '      </button>',
      '      <button type="button" id="openNotifySettingsTabBtn" class="settings-hub-item">',
      '        <span class="settings-hub-icon is-notify"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg></span>',
      '        <span class="settings-hub-text"><span class="settings-hub-title">Notifications</span><span class="settings-hub-sub">Pop-up alerts, invites, chat chimes &amp; sound level</span></span>',
      '        <span class="settings-hub-arrow">&#8250;</span>',
      '      </button>',
      '      <div class="audio-row" style="border-color:rgba(249,115,22,0.38);">',
      '        <div class="audio-row-top">',
      '          <span class="audio-row-label">Mute All Audio<span class="audio-row-sub">Quick silence across music and effects</span></span>',
      '          <input type="checkbox" id="audioMuteAllToggle" class="tactile-switch" aria-label="Mute all audio">',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <div id="settingsAudioView" class="hidden">',
      '      <div class="settings-sub-nav">',
      '        <button type="button" id="backFromAudioSettingsBtn" data-sfx="ui_secondary" class="btn-3d btn-3d-cream" style="padding:6px 12px;font-size:12.5px;">&larr; Back</button>',
      '        <span class="settings-sub-heading">Audio Settings</span>',
      '      </div>',
      '      <div class="audio-settings-group">',
      buildRowsHtml(AUDIO_ROWS),
      '      </div>',
      '    </div>',
      '    <div id="settingsNotifyView" class="hidden">',
      '      <div class="settings-sub-nav">',
      '        <button type="button" id="backFromNotifySettingsBtn" data-sfx="ui_secondary" class="btn-3d btn-3d-cream" style="padding:6px 12px;font-size:12.5px;">&larr; Back</button>',
      '        <span class="settings-sub-heading">Notification Settings</span>',
      '      </div>',
      '      <div class="audio-settings-group">',
      '        <div class="audio-row">',
      '          <div class="audio-row-top">',
      '            <span class="audio-row-label">Pop-up Notifications<span class="audio-row-sub">Show toast alerts for invites, joins, disconnects &amp; wins</span></span>',
      '            <input type="checkbox" id="notifyPopupsToggle" class="tactile-switch" aria-label="Enable pop-up notifications">',
      '          </div>',
      '        </div>',
      buildRowHtml(NOTIFY_ROW),
      '        <button type="button" id="testNotifyBtn" class="btn-3d btn-3d-cream" style="padding:9px 14px;font-size:13px;">Test Notification</button>',
      '      </div>',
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
    var popupsChk = backdrop.querySelector('#notifyPopupsToggle');
    var hubView = backdrop.querySelector('#settingsHubView');
    var audioView = backdrop.querySelector('#settingsAudioView');
    var notifyView = backdrop.querySelector('#settingsNotifyView');

    function showSection(which) {
      hubView.classList.toggle('hidden', which !== 'hub');
      audioView.classList.toggle('hidden', which !== 'audio');
      notifyView.classList.toggle('hidden', which !== 'notify');
    }
    backdrop._showSection = showSection;

    backdrop.querySelector('#openAudioSettingsTabBtn').addEventListener('click', function () {
      showSection('audio');
    });
    backdrop.querySelector('#openNotifySettingsTabBtn').addEventListener('click', function () {
      showSection('notify');
    });
    backdrop.querySelector('#backFromAudioSettingsBtn').addEventListener('click', function () {
      showSection('hub');
    });
    backdrop.querySelector('#backFromNotifySettingsBtn').addEventListener('click', function () {
      showSection('hub');
    });

    if (popupsChk) {
      popupsChk.checked = global.SumoNotify && typeof global.SumoNotify.isPopupsEnabled === 'function'
        ? global.SumoNotify.isPopupsEnabled()
        : true;
      popupsChk.addEventListener('change', function () {
        if (global.SumoNotify && typeof global.SumoNotify.setPopupsEnabled === 'function') {
          global.SumoNotify.setPopupsEnabled(popupsChk.checked);
        }
      });
    }

    var testNotifyBtn = backdrop.querySelector('#testNotifyBtn');
    if (testNotifyBtn) {
      testNotifyBtn.addEventListener('click', function () {
        if (global.SumoNotify) {
          global.SumoNotify.notify({
            title: 'Notification Preview',
            text: 'Alerts & notification sounds are working!',
            icon: 'invite',
            sfx: 'chat_received',
            forceShow: true,
            dedupeMs: 300
          });
        }
      });
    }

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
      if (global.SumoNotify && typeof global.SumoNotify.setPopupsEnabled === 'function') {
        global.SumoNotify.setPopupsEnabled(true);
        if (popupsChk) popupsChk.checked = true;
      }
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
    if (typeof backdrop._showSection === 'function') backdrop._showSection('hub');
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
