/**
 * Sumo Party — Centralized Game Audio & Dynamic Mixing Engine (v4)
 * Single AudioContext singleton + persistent autoplay unlock + cross-page cursor resume +
 * lifecycle recovery (visibilitychange, pageshow/bfcache, focus, iOS interrupted) +
 * isolated sound preload & retry + spectral EQ + 6-bus mixing + ducking.
 *
 * Public API preserved on window.SumoAudio:
 *   getSettings(), updateSettings(partial), onSettingsChange(fn),
 *   unlock(), playSfx(name, opts), setMusicState(state), getMusicState(),
 *   getActionMap(), getMusicTracks(), preloadCritical(), getDebugState()
 */
(function () {
  'use strict';

  if (typeof window !== 'undefined' && window.SumoAudio && window.SumoAudio.__isV4Singleton) {
    return;
  }

  var STORAGE_KEY = 'sumo_party_audio_settings_v1';
  var BGM_CURSOR_KEY = 'sumo_party_bgm_cursor_v1';

  var CATEGORIES = ['music', 'ui', 'gameplay', 'character', 'notification', 'ambience'];

  var DEFAULT_SETTINGS = {
    masterVolume: 0.82,
    musicVolume: 0.46,
    uiVolume: 0.74,
    gameplayVolume: 0.88,
    characterVolume: 0.76,
    notificationVolume: 0.80,
    ambienceVolume: 0.34,
    musicEnabled: true,
    uiEnabled: true,
    gameplayEnabled: true,
    characterEnabled: true,
    notificationsEnabled: true,
    ambienceEnabled: true,
    muted: false,
  };

  function clamp01(v, fallback) {
    var n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
  }

  function loadSettings() {
    var out = Object.assign({}, DEFAULT_SETTINGS);
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return out;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return out;

      var legacySfxVol = parsed.sfxVolume !== undefined ? clamp01(parsed.sfxVolume, 0.82) : null;
      var legacySfxEn = parsed.sfxEnabled !== undefined ? Boolean(parsed.sfxEnabled) : null;

      out.masterVolume = clamp01(parsed.masterVolume, out.masterVolume);
      out.musicVolume = clamp01(parsed.musicVolume, out.musicVolume);
      out.uiVolume = clamp01(parsed.uiVolume !== undefined ? parsed.uiVolume : legacySfxVol, out.uiVolume);
      out.gameplayVolume = clamp01(parsed.gameplayVolume !== undefined ? parsed.gameplayVolume : legacySfxVol, out.gameplayVolume);
      out.characterVolume = clamp01(parsed.characterVolume !== undefined ? parsed.characterVolume : legacySfxVol, out.characterVolume);
      out.notificationVolume = clamp01(parsed.notificationVolume, out.notificationVolume);
      out.ambienceVolume = clamp01(parsed.ambienceVolume, out.ambienceVolume);

      if (parsed.musicEnabled !== undefined) out.musicEnabled = Boolean(parsed.musicEnabled);
      if (parsed.uiEnabled !== undefined) out.uiEnabled = Boolean(parsed.uiEnabled);
      else if (legacySfxEn !== null) out.uiEnabled = legacySfxEn;
      if (parsed.gameplayEnabled !== undefined) out.gameplayEnabled = Boolean(parsed.gameplayEnabled);
      else if (legacySfxEn !== null) out.gameplayEnabled = legacySfxEn;
      if (parsed.characterEnabled !== undefined) out.characterEnabled = Boolean(parsed.characterEnabled);
      else if (legacySfxEn !== null) out.characterEnabled = legacySfxEn;
      if (parsed.notificationsEnabled !== undefined) out.notificationsEnabled = Boolean(parsed.notificationsEnabled);
      if (parsed.ambienceEnabled !== undefined) out.ambienceEnabled = Boolean(parsed.ambienceEnabled);
      if (parsed.muted !== undefined) out.muted = Boolean(parsed.muted);
      return out;
    } catch (_) {
      return out;
    }
  }

  function saveSettings(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (_) {}
  }

  var GROUP_RULES = {
    steps:      { cooldownMs: 220, maxConcurrent: 1 },
    combat_hit: { cooldownMs: 135, maxConcurrent: 2 },
    char_voice: { cooldownMs: 520, maxConcurrent: 1 },
    ring_elim:  { cooldownMs: 260, maxConcurrent: 2 },
    ui_blip:    { cooldownMs: 45,  maxConcurrent: 2 },
    mp_alert:   { cooldownMs: 200, maxConcurrent: 2 },
  };

  var ACTION_MAP = {
    ui_primary:        { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-primary.mp3'],        gain: 0.66, cooldownMs: 55,  maxConcurrent: 2, priority: 3 },
    ui_secondary:      { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-secondary.mp3'],      gain: 0.56, cooldownMs: 55,  maxConcurrent: 2, priority: 2 },
    ui_back:           { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-back.mp3'],           gain: 0.60, cooldownMs: 65,  maxConcurrent: 1, priority: 3 },
    ui_close:          { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-close.mp3'],          gain: 0.60, cooldownMs: 65,  maxConcurrent: 1, priority: 3 },
    ui_menu:           { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-menu.mp3'],           gain: 0.58, cooldownMs: 65,  maxConcurrent: 1, priority: 3 },
    ui_play:           { cat: 'ui', files: ['/assets/audio/ui/ui-play.mp3'],           gain: 0.76, cooldownMs: 140, maxConcurrent: 1, priority: 6, duckMusic: 0.74 },
    ui_rematch:        { cat: 'ui', files: ['/assets/audio/ui/ui-rematch.mp3'],        gain: 0.78, cooldownMs: 140, maxConcurrent: 1, priority: 6, duckMusic: 0.74 },
    ui_quit:           { cat: 'ui', files: ['/assets/audio/ui/ui-quit.mp3'],           gain: 0.62, cooldownMs: 100, maxConcurrent: 1, priority: 4 },
    ui_install:        { cat: 'ui', files: ['/assets/audio/ui/ui-install.mp3'],        gain: 0.64, cooldownMs: 120, maxConcurrent: 1, priority: 4 },
    ui_info:           { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-info.mp3'],           gain: 0.52, cooldownMs: 70,  maxConcurrent: 1, priority: 2 },
    ui_popup_open:     { cat: 'ui', files: ['/assets/audio/ui/ui-popup-open.mp3'],     gain: 0.64, cooldownMs: 110, maxConcurrent: 1, priority: 4 },
    ui_popup_close:    { cat: 'ui', files: ['/assets/audio/ui/ui-popup-close.mp3'],    gain: 0.60, cooldownMs: 110, maxConcurrent: 1, priority: 4 },
    ui_nav:            { cat: 'ui', files: ['/assets/audio/ui/ui-nav.mp3'],            gain: 0.56, cooldownMs: 110, maxConcurrent: 1, priority: 3 },
    ui_tab:            { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-tab.mp3'],            gain: 0.52, cooldownMs: 60,  maxConcurrent: 1, priority: 2 },
    ui_card:           { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-card.mp3'],           gain: 0.58, cooldownMs: 65,  maxConcurrent: 1, priority: 3 },
    ui_dropdown_open:  { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-dropdown-open.mp3'],  gain: 0.52, cooldownMs: 70,  maxConcurrent: 1, priority: 2 },
    ui_dropdown_close: { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-dropdown-close.mp3'], gain: 0.52, cooldownMs: 70,  maxConcurrent: 1, priority: 2 },
    ui_toggle_on:      { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-toggle-on.mp3'],      gain: 0.62, cooldownMs: 55,  maxConcurrent: 1, priority: 3 },
    ui_toggle_off:     { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-toggle-off.mp3'],     gain: 0.58, cooldownMs: 55,  maxConcurrent: 1, priority: 3 },
    ui_checkbox:       { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-checkbox.mp3'],       gain: 0.54, cooldownMs: 55,  maxConcurrent: 1, priority: 2 },
    ui_slider:         { cat: 'ui', group: 'ui_blip', files: ['/assets/audio/ui/ui-slider.mp3'],         gain: 0.36, cooldownMs: 85,  maxConcurrent: 1, priority: 1 },
    ui_volume_preview: { cat: 'ui', files: ['/assets/audio/ui/ui-volume-preview.mp3'], gain: 0.58, cooldownMs: 140, maxConcurrent: 1, priority: 3 },
    login_success:     { cat: 'ui', files: ['/assets/audio/ui/auth-login-ok.mp3'],     gain: 0.74, cooldownMs: 280, maxConcurrent: 1, priority: 6, duckMusic: 0.68 },
    login_failure:     { cat: 'ui', files: ['/assets/audio/ui/auth-login-fail.mp3'],   gain: 0.70, cooldownMs: 280, maxConcurrent: 1, priority: 6 },
    register_success:  { cat: 'ui', files: ['/assets/audio/ui/auth-register-ok.mp3'],  gain: 0.76, cooldownMs: 280, maxConcurrent: 1, priority: 6, duckMusic: 0.68 },
    invalid_input:     { cat: 'ui', files: ['/assets/audio/ui/auth-invalid.mp3'],      gain: 0.58, cooldownMs: 200, maxConcurrent: 1, priority: 4 },

    step_left:         { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/step-left-1.mp3', '/assets/audio/gameplay/step-left-2.mp3'],    gain: 0.40, cooldownMs: 210, maxConcurrent: 1, priority: 2 },
    step_right:        { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/step-right-1.mp3', '/assets/audio/gameplay/step-right-2.mp3'],  gain: 0.40, cooldownMs: 210, maxConcurrent: 1, priority: 2 },
    step_heavy:        { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/step-heavy-1.mp3', '/assets/audio/gameplay/step-heavy-2.mp3'],  gain: 0.54, cooldownMs: 250, maxConcurrent: 1, priority: 3 },
    move_start:        { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/move-start.mp3'],    gain: 0.42, cooldownMs: 260, maxConcurrent: 1, priority: 2 },
    move_stop:         { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/move-stop.mp3'],     gain: 0.40, cooldownMs: 260, maxConcurrent: 1, priority: 2 },
    move_turn:         { cat: 'gameplay', group: 'steps', files: ['/assets/audio/gameplay/move-turn.mp3'],     gain: 0.36, cooldownMs: 280, maxConcurrent: 1, priority: 1 },

    push_prep:         { cat: 'gameplay', group: 'combat_hit', files: ['/assets/audio/gameplay/push-prep.mp3'], gain: 0.46, cooldownMs: 180, maxConcurrent: 1, priority: 3 },
    push_whoosh:       { cat: 'gameplay', group: 'combat_hit', files: ['/assets/audio/gameplay/push-whoosh-1.mp3', '/assets/audio/gameplay/push-whoosh-2.mp3'], gain: 0.54, cooldownMs: 180, maxConcurrent: 1, priority: 4 },
    push_impact:       { cat: 'gameplay', group: 'combat_hit', files: ['/assets/audio/gameplay/push-impact-1.mp3', '/assets/audio/gameplay/push-impact-2.mp3', '/assets/audio/gameplay/push-impact-3.mp3'], gain: 0.88, cooldownMs: 150, maxConcurrent: 1, priority: 8, duckMusic: 0.72, duckHoldMs: 240, duckAmbience: 0.50 },
    collision:         { cat: 'gameplay', group: 'combat_hit', files: ['/assets/audio/gameplay/collision-1.mp3', '/assets/audio/gameplay/collision-2.mp3', '/assets/audio/gameplay/collision-3.mp3'],       gain: 0.70, cooldownMs: 220, maxConcurrent: 1, priority: 6, duckMusic: 0.76, duckHoldMs: 220 },
    collision_heavy:   { cat: 'gameplay', group: 'combat_hit', files: ['/assets/audio/gameplay/collision-heavy.mp3'], gain: 0.90, cooldownMs: 260, maxConcurrent: 1, priority: 8, duckMusic: 0.56, duckHoldMs: 360, duckAmbience: 0.40 },
    recover_bounce:    { cat: 'gameplay', files: ['/assets/audio/gameplay/recover-bounce.mp3'], gain: 0.62, cooldownMs: 380, maxConcurrent: 1, priority: 4 },
    lose_balance:      { cat: 'gameplay', files: ['/assets/audio/gameplay/lose-balance.mp3'],   gain: 0.64, cooldownMs: 900, maxConcurrent: 1, priority: 6, duckMusic: 0.74, duckHoldMs: 280 },
    fall_whoosh:       { cat: 'gameplay', group: 'ring_elim',  files: ['/assets/audio/gameplay/fall-whoosh.mp3'],    gain: 0.74, cooldownMs: 360, maxConcurrent: 1, priority: 7, duckMusic: 0.60, duckHoldMs: 420 },
    ground_land:       { cat: 'gameplay', group: 'ring_elim',  files: ['/assets/audio/gameplay/ground-land.mp3'],    gain: 0.78, cooldownMs: 360, maxConcurrent: 1, priority: 7 },
    knockback:         { cat: 'gameplay', group: 'ring_elim',  files: ['/assets/audio/gameplay/knockback.mp3'],      gain: 0.72, cooldownMs: 320, maxConcurrent: 1, priority: 6 },
    ring_out:          { cat: 'gameplay', group: 'ring_elim',  files: ['/assets/audio/gameplay/ring-out.mp3'],       gain: 0.86, cooldownMs: 420, maxConcurrent: 1, priority: 9, duckMusic: 0.52, duckHoldMs: 560 },
    elim_confirm:      { cat: 'gameplay', group: 'ring_elim',  files: ['/assets/audio/gameplay/elim-confirm.mp3'],   gain: 0.76, cooldownMs: 420, maxConcurrent: 1, priority: 8, duckMusic: 0.58, duckHoldMs: 420 },

    countdown_num:     { cat: 'gameplay', files: ['/assets/audio/gameplay/countdown-num.mp3'],  gain: 0.80, cooldownMs: 300, maxConcurrent: 1, priority: 9, duckMusic: 0.54, duckHoldMs: 480 },
    countdown_go:      { cat: 'gameplay', files: ['/assets/audio/gameplay/countdown-go.mp3'],   gain: 0.88, cooldownMs: 350, maxConcurrent: 1, priority: 10, duckMusic: 0.48, duckHoldMs: 650 },
    match_start:       { cat: 'gameplay', files: ['/assets/audio/gameplay/match-start.mp3'],    gain: 0.82, cooldownMs: 400, maxConcurrent: 1, priority: 9, duckMusic: 0.52, duckHoldMs: 520 },
    round_start:       { cat: 'gameplay', files: ['/assets/audio/gameplay/round-start.mp3'],    gain: 0.76, cooldownMs: 350, maxConcurrent: 1, priority: 8 },
    round_end:         { cat: 'gameplay', files: ['/assets/audio/gameplay/round-end.mp3'],      gain: 0.78, cooldownMs: 350, maxConcurrent: 1, priority: 8, duckMusic: 0.55, duckHoldMs: 450 },
    round_win:         { cat: 'gameplay', files: ['/assets/audio/gameplay/round-win.mp3'],      gain: 0.84, cooldownMs: 400, maxConcurrent: 1, priority: 9, duckMusic: 0.50, duckHoldMs: 620 },
    round_lose:        { cat: 'gameplay', files: ['/assets/audio/gameplay/round-lose.mp3'],     gain: 0.74, cooldownMs: 400, maxConcurrent: 1, priority: 8, duckMusic: 0.55, duckHoldMs: 560 },
    match_victory:     { cat: 'gameplay', files: ['/assets/audio/gameplay/match-victory.mp3'],  gain: 0.86, cooldownMs: 700, maxConcurrent: 1, priority: 10, duckMusic: 0.52, duckHoldMs: 900 },
    match_defeat:      { cat: 'gameplay', files: ['/assets/audio/gameplay/match-defeat.mp3'],   gain: 0.78, cooldownMs: 700, maxConcurrent: 1, priority: 9, duckMusic: 0.58, duckHoldMs: 750 },
    rematch_start:     { cat: 'gameplay', files: ['/assets/audio/gameplay/rematch-start.mp3'],  gain: 0.82, cooldownMs: 400, maxConcurrent: 1, priority: 8, duckMusic: 0.55, duckHoldMs: 520 },

    char_effort:       { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-effort-1.mp3', '/assets/audio/character/char-effort-2.mp3', '/assets/audio/character/char-effort-3.mp3'], gain: 0.62, cooldownMs: 550, maxConcurrent: 1, priority: 5, duckMusic: 0.82, duckHoldMs: 220 },
    char_bump:         { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-bump-1.mp3', '/assets/audio/character/char-bump-2.mp3'],     gain: 0.66, cooldownMs: 580, maxConcurrent: 1, priority: 6, duckMusic: 0.78, duckHoldMs: 240 },
    char_surprise:     { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-surprise.mp3'],gain: 0.70, cooldownMs: 900, maxConcurrent: 1, priority: 6, duckMusic: 0.74, duckHoldMs: 300 },
    char_fall:         { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-fall.mp3'],    gain: 0.76, cooldownMs: 650, maxConcurrent: 1, priority: 8, duckMusic: 0.62, duckHoldMs: 480 },
    char_cheer:        { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-cheer-1.mp3', '/assets/audio/character/char-cheer-2.mp3'],   gain: 0.74, cooldownMs: 700, maxConcurrent: 1, priority: 7, duckMusic: 0.66, duckHoldMs: 450 },
    char_sigh:         { cat: 'character', group: 'char_voice', files: ['/assets/audio/character/char-sigh.mp3'],    gain: 0.64, cooldownMs: 700, maxConcurrent: 1, priority: 6, duckMusic: 0.70, duckHoldMs: 420 },

    friend_request:    { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-friend-req.mp3'],      gain: 0.74, cooldownMs: 400, maxConcurrent: 1, priority: 7, duckMusic: 0.68, duckHoldMs: 450 },
    friend_accepted:   { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-friend-accept.mp3'],   gain: 0.76, cooldownMs: 400, maxConcurrent: 1, priority: 7, duckMusic: 0.68, duckHoldMs: 450 },
    friend_online:     { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-friend-online.mp3'],   gain: 0.60, cooldownMs: 1100, maxConcurrent: 1, priority: 5 },
    friend_offline:    { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-friend-offline.mp3'],  gain: 0.48, cooldownMs: 1100, maxConcurrent: 1, priority: 4 },
    invite_sent:       { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-invite-sent.mp3'],     gain: 0.62, cooldownMs: 250, maxConcurrent: 1, priority: 5 },
    invite_received:   { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-invite-recv.mp3'],     gain: 0.80, cooldownMs: 400, maxConcurrent: 1, priority: 8, duckMusic: 0.58, duckHoldMs: 550 },
    invite_accepted:   { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-invite-accept.mp3'],   gain: 0.76, cooldownMs: 350, maxConcurrent: 1, priority: 8, duckMusic: 0.62, duckHoldMs: 500 },
    invite_rejected:   { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-invite-reject.mp3'],   gain: 0.66, cooldownMs: 350, maxConcurrent: 1, priority: 6 },
    invite_expired:    { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-invite-expired.mp3'],  gain: 0.58, cooldownMs: 450, maxConcurrent: 1, priority: 5 },
    player_join:       { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-player-join.mp3'],     gain: 0.74, cooldownMs: 320, maxConcurrent: 1, priority: 7, duckMusic: 0.70, duckHoldMs: 400 },
    player_leave:      { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-player-leave.mp3'],    gain: 0.66, cooldownMs: 320, maxConcurrent: 1, priority: 6 },
    opponent_connect:  { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-opp-connect.mp3'],     gain: 0.76, cooldownMs: 350, maxConcurrent: 1, priority: 7, duckMusic: 0.68, duckHoldMs: 420 },
    opponent_disconnect:{ cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-opp-disconnect.mp3'],gain: 0.72, cooldownMs: 380, maxConcurrent: 1, priority: 7, duckMusic: 0.68, duckHoldMs: 420 },
    opponent_reconnect:{ cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-opp-reconnect.mp3'],  gain: 0.74, cooldownMs: 380, maxConcurrent: 1, priority: 7 },
    room_created:      { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-room-created.mp3'],    gain: 0.74, cooldownMs: 380, maxConcurrent: 1, priority: 7, duckMusic: 0.70, duckHoldMs: 420 },
    room_ready:        { cat: 'notification', group: 'mp_alert', files: ['/assets/audio/multiplayer/mp-room-ready.mp3'],      gain: 0.80, cooldownMs: 450, maxConcurrent: 1, priority: 8, duckMusic: 0.62, duckHoldMs: 520 },
    chat_sent:         { cat: 'notification', files: ['/assets/audio/multiplayer/mp-chat-sent.mp3'],       gain: 0.50, cooldownMs: 140, maxConcurrent: 1, priority: 4 },
    chat_received:     { cat: 'notification', files: ['/assets/audio/multiplayer/mp-chat-recv.mp3'],       gain: 0.62, cooldownMs: 220, maxConcurrent: 1, priority: 6, duckMusic: 0.80, duckHoldMs: 250 },
    emoji_reaction:    { cat: 'notification', files: ['/assets/audio/multiplayer/mp-emoji-react.mp3'],     gain: 0.62, cooldownMs: 180, maxConcurrent: 1, priority: 5 },
    matchmaking_searching:{ cat: 'notification', files: ['/assets/audio/multiplayer/mp-searching.mp3'],   gain: 0.54, cooldownMs: 550, maxConcurrent: 1, priority: 5 },
    opponent_found:    { cat: 'notification', files: ['/assets/audio/multiplayer/mp-opp-found.mp3'],       gain: 0.78, cooldownMs: 450, maxConcurrent: 1, priority: 8, duckMusic: 0.62, duckHoldMs: 480 },
    opponent_ready:    { cat: 'notification', files: ['/assets/audio/multiplayer/mp-opp-ready.mp3'],       gain: 0.74, cooldownMs: 350, maxConcurrent: 1, priority: 7 },
    matchmaking_done:  { cat: 'notification', files: ['/assets/audio/multiplayer/mp-matchmaking-done.mp3'],gain: 0.82, cooldownMs: 450, maxConcurrent: 1, priority: 9, duckMusic: 0.58, duckHoldMs: 550 },

    floor_creak:       { cat: 'ambience', files: ['/assets/audio/ambience/amb-floor-creak-1.mp3', '/assets/audio/ambience/amb-floor-creak-2.mp3'], gain: 0.22, cooldownMs: 6000, maxConcurrent: 1, priority: 1 },
    crowd_murmur:      { cat: 'ambience', files: ['/assets/audio/ambience/amb-crowd-murmur.mp3'],          gain: 0.24, cooldownMs: 8000, maxConcurrent: 1, priority: 2 },
    crowd_cheer:       { cat: 'ambience', files: ['/assets/audio/ambience/amb-crowd-cheer.mp3'],           gain: 0.36, cooldownMs: 1200, maxConcurrent: 1, priority: 4 },
  };

  var ACTION_ALIASES = {
    ui_click: 'ui_secondary',
    ui_press: 'ui_primary',
    ui_release: 'ui_tab',
    popup_open: 'ui_popup_open',
    popup_close: 'ui_popup_close',
    menu_open: 'ui_popup_open',
    menu_close: 'ui_popup_close',
    footstep: 'step_left',
    pushed_back: 'knockback',
    countdown: 'countdown_num',
    countdown_tick: 'countdown_num',
    match_won: 'match_victory',
    match_lost: 'match_defeat',
    rematch: 'rematch_start',
    chat_message: 'chat_received',
    setting_change: 'ui_volume_preview',
    login_error: 'login_failure',
    matchmaking_complete: 'matchmaking_done',
  };

  var MUSIC_TRACKS = {
    home:        { file: '/assets/audio/music/bgm-home.mp3',        loop: true,  gain: 0.72, next: null,    eqDipDb: 0.0 },
    lobby:       { file: '/assets/audio/music/bgm-lobby.mp3',       loop: true,  gain: 0.68, next: null,    eqDipDb: 0.0 },
    matchmaking: { file: '/assets/audio/music/bgm-matchmaking.mp3', loop: true,  gain: 0.68, next: null,    eqDipDb: -1.5 },
    gameplay:    { file: '/assets/audio/music/bgm-gameplay.mp3',    loop: true,  gain: 0.62, next: null,    eqDipDb: -3.8 },
    victory:     { file: '/assets/audio/music/bgm-victory.mp3',     loop: false, gain: 0.84, next: 'lobby', eqDipDb: 0.0 },
    defeat:      { file: '/assets/audio/music/bgm-defeat.mp3',      loop: false, gain: 0.76, next: 'lobby', eqDipDb: 0.0 },
  };

  var AMBIENT_ROOM_FILE = '/assets/audio/ambience/amb-dojo-room.mp3';

  var settings = loadSettings();
  var listeners = [];

  var ctx = null;
  var unlocked = false;
  var unlockInFlight = null;
  var autoStartAttempted = false;
  var masterGain = null;
  var compressor = null;
  var catGains = {};
  var musicPresenceEQ = null;
  var musicDuckGain = null;
  var ambienceDuckGain = null;

  var bufferCache = new Map();
  var pendingLoads = new Map();
  var failedUrlMeta = new Map(); // url -> { retries, lastFailAt }
  var retryTimers = new Map();
  var lastPlayedAt = Object.create(null);
  var lastGroupAt = Object.create(null);
  var lastVariantIdx = Object.create(null);
  var activePerAction = Object.create(null);
  var activePerGroup = Object.create(null);
  var globalActiveVoices = [];
  var MAX_GLOBAL_SFX = 8;
  var musicDuckRestoreTimer = null;
  var currentMusicDuck = 1.0;

  var currentMusicState = null;
  var activeMusicNode = null;
  var allMusicNodes = [];
  var musicSeqId = 0;
  var musicPostTimer = null;
  var musicRetryTimer = null;
  var criticalPreloadStarted = false;

  var activeAmbienceNode = null;
  var ambienceTimer = null;
  var pageHidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;

  function resolveSpec(actionName) {
    var canonical = ACTION_ALIASES[actionName] || actionName;
    return { key: canonical, spec: ACTION_MAP[canonical] || null };
  }

  function isCategoryEnabled(cat) {
    if (settings.muted) return false;
    if (cat === 'music') return settings.musicEnabled;
    if (cat === 'ui') return settings.uiEnabled;
    if (cat === 'gameplay') return settings.gameplayEnabled;
    if (cat === 'character') return settings.characterEnabled;
    if (cat === 'notification') return settings.notificationsEnabled;
    if (cat === 'ambience') return settings.ambienceEnabled;
    return true;
  }

  function getCategoryVolume(cat) {
    if (cat === 'music') return settings.musicVolume;
    if (cat === 'ui') return settings.uiVolume;
    if (cat === 'gameplay') return settings.gameplayVolume;
    if (cat === 'character') return settings.characterVolume;
    if (cat === 'notification') return settings.notificationVolume;
    if (cat === 'ambience') return settings.ambienceVolume;
    return 0.8;
  }

  function isContextRunning() {
    return Boolean(ctx && ctx.state === 'running');
  }

  function updateMusicSpectralProfile(state) {
    if (!ctx || !musicPresenceEQ) return;
    var track = MUSIC_TRACKS[state];
    var dip = track && typeof track.eqDipDb === 'number' ? track.eqDipDb : 0.0;
    try {
      var t = ctx.currentTime;
      musicPresenceEQ.gain.cancelScheduledValues(t);
      musicPresenceEQ.gain.setTargetAtTime(dip, t, 0.25);
    } catch (_) {}
  }

  function syncAudioFromContextState() {
    if (!ctx) return;
    unlocked = (ctx.state === 'running');
    if (unlocked && !pageHidden) {
      applyGains(false);
      if (currentMusicState && isCategoryEnabled('music') && (!activeMusicNode || activeMusicNode.state !== currentMusicState)) {
        startMusicTrack(currentMusicState, true);
      }
      if (isCategoryEnabled('ambience') && !activeAmbienceNode) {
        startAmbienceLoop();
      }
    }
  }

  function ensureContext() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 16;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;

      masterGain = ctx.createGain();
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      for (var i = 0; i < CATEGORIES.length; i++) {
        var c = CATEGORIES[i];
        var g = ctx.createGain();
        g.connect(compressor);
        catGains[c] = g;
      }

      if (typeof ctx.createBiquadFilter === 'function') {
        musicPresenceEQ = ctx.createBiquadFilter();
        musicPresenceEQ.type = 'peaking';
        musicPresenceEQ.frequency.value = 1250;
        musicPresenceEQ.Q.value = 0.85;
        musicPresenceEQ.gain.value = 0.0;
      }

      musicDuckGain = ctx.createGain();
      musicDuckGain.gain.value = 1.0;
      if (musicPresenceEQ) {
        musicDuckGain.connect(musicPresenceEQ);
        musicPresenceEQ.connect(catGains.music);
      } else {
        musicDuckGain.connect(catGains.music);
      }

      ambienceDuckGain = ctx.createGain();
      ambienceDuckGain.gain.value = 1.0;
      ambienceDuckGain.connect(catGains.ambience);

      unlocked = (ctx.state === 'running');
      if (typeof ctx.addEventListener === 'function') {
        ctx.addEventListener('statechange', syncAudioFromContextState);
      } else {
        ctx.onstatechange = syncAudioFromContextState;
      }

      applyGains(true);
    } catch (_) {
      ctx = null;
    }
    return ctx;
  }

  function applyGains(immediate) {
    if (!ctx || !masterGain) return;
    var t = ctx.currentTime;
    var mv = (settings.muted || pageHidden) ? 0.0001 : clamp01(settings.masterVolume, 0.82);

    function setG(node, val) {
      if (!node) return;
      try {
        node.gain.cancelScheduledValues(t);
        if (immediate) node.gain.setValueAtTime(val, t);
        else node.gain.setTargetAtTime(val, t, 0.04);
      } catch (_) {}
    }

    setG(masterGain, mv);
    for (var i = 0; i < CATEGORIES.length; i++) {
      var c = CATEGORIES[i];
      var val = isCategoryEnabled(c) ? getCategoryVolume(c) : 0.0001;
      setG(catGains[c], Math.max(0.0001, val));
    }
  }

  function notifyListeners() {
    var snap = getSettings();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](snap); } catch (_) {}
    }
  }

  function getSettings() {
    return Object.assign({}, settings, {
      sfxVolume: settings.gameplayVolume,
      sfxEnabled: settings.gameplayEnabled,
    });
  }

  function updateSettings(partial) {
    if (!partial || typeof partial !== 'object') return getSettings();
    var next = Object.assign({}, settings);

    if (partial.masterVolume !== undefined) next.masterVolume = clamp01(partial.masterVolume, next.masterVolume);
    if (partial.musicVolume !== undefined) next.musicVolume = clamp01(partial.musicVolume, next.musicVolume);
    if (partial.uiVolume !== undefined) next.uiVolume = clamp01(partial.uiVolume, next.uiVolume);
    if (partial.gameplayVolume !== undefined) next.gameplayVolume = clamp01(partial.gameplayVolume, next.gameplayVolume);
    if (partial.characterVolume !== undefined) next.characterVolume = clamp01(partial.characterVolume, next.characterVolume);
    if (partial.notificationVolume !== undefined) next.notificationVolume = clamp01(partial.notificationVolume, next.notificationVolume);
    if (partial.ambienceVolume !== undefined) next.ambienceVolume = clamp01(partial.ambienceVolume, next.ambienceVolume);

    if (partial.sfxVolume !== undefined && partial.gameplayVolume === undefined) {
      var sv = clamp01(partial.sfxVolume, next.gameplayVolume);
      next.gameplayVolume = sv;
      next.uiVolume = sv;
      next.characterVolume = sv;
    }

    if (partial.musicEnabled !== undefined) next.musicEnabled = Boolean(partial.musicEnabled);
    if (partial.uiEnabled !== undefined) next.uiEnabled = Boolean(partial.uiEnabled);
    if (partial.gameplayEnabled !== undefined) next.gameplayEnabled = Boolean(partial.gameplayEnabled);
    if (partial.characterEnabled !== undefined) next.characterEnabled = Boolean(partial.characterEnabled);
    if (partial.notificationsEnabled !== undefined) next.notificationsEnabled = Boolean(partial.notificationsEnabled);
    if (partial.ambienceEnabled !== undefined) next.ambienceEnabled = Boolean(partial.ambienceEnabled);
    if (partial.sfxEnabled !== undefined && partial.gameplayEnabled === undefined) {
      var se = Boolean(partial.sfxEnabled);
      next.gameplayEnabled = se;
      next.uiEnabled = se;
      next.characterEnabled = se;
    }
    if (partial.muted !== undefined) next.muted = Boolean(partial.muted);

    settings = next;
    saveSettings(settings);
    applyGains(false);

    if (!isCategoryEnabled('music')) {
      stopMusicNodes(0.18);
    } else if (isContextRunning() && !pageHidden && currentMusicState && !activeMusicNode) {
      startMusicTrack(currentMusicState, true);
    }

    if (!isCategoryEnabled('ambience')) {
      stopAmbienceNode(0.18);
    } else if (isContextRunning() && !pageHidden && !activeAmbienceNode) {
      startAmbienceLoop();
    }

    notifyListeners();
    return getSettings();
  }

  function onSettingsChange(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (f) { return f !== fn; });
    };
  }

  function decodeAudioCompat(c, arrayBuf) {
    var safeBuf = arrayBuf && typeof arrayBuf.slice === 'function' ? arrayBuf.slice(0) : arrayBuf;
    return new Promise(function (resolve, reject) {
      try {
        var settled = false;
        var res = c.decodeAudioData(
          safeBuf,
          function (decoded) {
            if (!settled) { settled = true; resolve(decoded); }
          },
          function (err) {
            if (!settled) { settled = true; reject(err || new Error('decodeAudioData failed')); }
          }
        );
        if (res && typeof res.then === 'function') {
          res.then(
            function (decoded) { if (!settled) { settled = true; resolve(decoded); } },
            function (err) { if (!settled) { settled = true; reject(err || new Error('decodeAudioData rejected')); } }
          );
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  function scheduleUrlRetry(url, isCritical) {
    var meta = failedUrlMeta.get(url) || { retries: 0, lastFailAt: 0 };
    if (meta.retries >= 3 || retryTimers.has(url)) return;
    var delayMs = isCritical ? (700 * Math.pow(2, meta.retries)) : (1500 * Math.pow(2, meta.retries));
    var tid = setTimeout(function () {
      retryTimers.delete(url);
      if (bufferCache.has(url)) return;
      loadBuffer(url, { forceRetry: true, critical: isCritical });
    }, delayMs);
    retryTimers.set(url, tid);
  }

  function loadBuffer(url, opts) {
    if (!url) return Promise.resolve(null);
    if (bufferCache.has(url)) return Promise.resolve(bufferCache.get(url));
    if (pendingLoads.has(url)) return pendingLoads.get(url);

    var meta = failedUrlMeta.get(url);
    if (meta && !(opts && opts.forceRetry)) {
      if ((Date.now() - meta.lastFailAt) < 1200) {
        return Promise.resolve(null);
      }
    }

    var c = ensureContext();
    if (!c || typeof fetch !== 'function') return Promise.resolve(null);

    var isCritical = Boolean(opts && opts.critical);
    var p = fetch(url, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
        return res.arrayBuffer();
      })
      .then(function (arr) {
        if (!arr || arr.byteLength === 0) throw new Error('Empty audio payload');
        return decodeAudioCompat(c, arr);
      })
      .then(function (decoded) {
        if (!decoded) throw new Error('Null decoded buffer');
        bufferCache.set(url, decoded);
        pendingLoads.delete(url);
        failedUrlMeta.delete(url);
        return decoded;
      })
      .catch(function () {
        pendingLoads.delete(url);
        var prev = failedUrlMeta.get(url) || { retries: 0, lastFailAt: 0 };
        failedUrlMeta.set(url, { retries: prev.retries + 1, lastFailAt: Date.now() });
        scheduleUrlRetry(url, isCritical);
        return null;
      });

    pendingLoads.set(url, p);
    return p;
  }

  function chooseVariant(key, files) {
    if (!files || !files.length) return null;
    if (files.length === 1) return files[0];
    var prev = lastVariantIdx[key];
    var idx = Math.floor(Math.random() * files.length);
    if (idx === prev) idx = (idx + 1 + Math.floor(Math.random() * (files.length - 1))) % files.length;
    lastVariantIdx[key] = idx;
    return files[idx];
  }

  function triggerMusicDuck(targetLevel, holdMs) {
    if (!ctx || !musicDuckGain) return;
    var level = clamp01(targetLevel, 0.72);
    var t = ctx.currentTime;
    var desired = Math.min(currentMusicDuck, level);
    currentMusicDuck = desired;
    try {
      musicDuckGain.gain.cancelScheduledValues(t);
      musicDuckGain.gain.setTargetAtTime(desired, t, 0.035);
    } catch (_) {}

    if (musicDuckRestoreTimer) clearTimeout(musicDuckRestoreTimer);
    musicDuckRestoreTimer = setTimeout(function () {
      currentMusicDuck = 1.0;
      if (!ctx || !musicDuckGain) return;
      try {
        musicDuckGain.gain.cancelScheduledValues(ctx.currentTime);
        musicDuckGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.16);
      } catch (_) {}
    }, Math.max(160, holdMs || 320));
  }

  function duckAmbience(targetLevel, holdMs) {
    if (!ctx || !ambienceDuckGain) return;
    var t = ctx.currentTime;
    var hold = Math.max(0.15, (holdMs || 450) / 1000);
    try {
      ambienceDuckGain.gain.cancelScheduledValues(t);
      ambienceDuckGain.gain.setTargetAtTime(clamp01(targetLevel, 0.55), t, 0.04);
      ambienceDuckGain.gain.setTargetAtTime(1.0, t + hold, 0.25);
    } catch (_) {}
  }

  function pruneVoices() {
    var now = ctx ? ctx.currentTime : 0;
    globalActiveVoices = globalActiveVoices.filter(function (v) { return v.stopAt > now; });
  }

  function playSynthFallback(spec, categoryGainNode, gainMult) {
    if (!ctx || !categoryGainNode || !isContextRunning() || pageHidden) return;
    try {
      var t = ctx.currentTime;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = spec.cat === 'gameplay' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(spec.cat === 'gameplay' ? 180 : 587, t);
      osc.frequency.exponentialRampToValueAtTime(spec.cat === 'gameplay' ? 75 : 440, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime((spec.gain || 0.5) * gainMult * 0.4, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(g);
      g.connect(categoryGainNode);
      osc.start(t);
      osc.stop(t + 0.16);
    } catch (_) {}
  }

  function playBufferNow(buffer, key, spec, opts) {
    if (!ctx || !buffer || pageHidden || !isContextRunning()) return false;
    var dest = catGains[spec.cat] || catGains.ui;
    if (!dest) return false;

    pruneVoices();
    var pri = spec.priority || 3;
    if (globalActiveVoices.length >= MAX_GLOBAL_SFX) {
      globalActiveVoices.sort(function (a, b) { return a.priority - b.priority; });
      if (globalActiveVoices[0].priority <= pri) {
        var victim = globalActiveVoices.shift();
        try { victim.source.stop(); } catch (_) {}
      } else {
        return false;
      }
    }

    var grp = spec.group || null;
    var gainMult = (opts && Number.isFinite(opts.gain)) ? clamp01(opts.gain, 1) : 1;
    var playGain = Math.max(0.02, (spec.gain || 0.7) * gainMult);
    var t = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = buffer;

    var voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(playGain, t);
    src.connect(voiceGain);
    voiceGain.connect(dest);

    activePerAction[key] = (activePerAction[key] || 0) + 1;
    if (grp) activePerGroup[grp] = (activePerGroup[grp] || 0) + 1;
    var voiceEntry = { priority: pri, stopAt: t + buffer.duration + 0.02, source: src };
    globalActiveVoices.push(voiceEntry);

    src.onended = function () {
      activePerAction[key] = Math.max(0, (activePerAction[key] || 1) - 1);
      if (grp) activePerGroup[grp] = Math.max(0, (activePerGroup[grp] || 1) - 1);
      globalActiveVoices = globalActiveVoices.filter(function (v) { return v !== voiceEntry; });
    };

    try {
      src.start(t);
    } catch (_) {
      activePerAction[key] = Math.max(0, (activePerAction[key] || 1) - 1);
      if (grp) activePerGroup[grp] = Math.max(0, (activePerGroup[grp] || 1) - 1);
      return false;
    }

    if (spec.duckMusic) {
      triggerMusicDuck(spec.duckMusic, spec.duckHoldMs || (buffer.duration * 750 + 180));
    }
    if (spec.duckAmbience) {
      duckAmbience(spec.duckAmbience, buffer.duration * 700 + 150);
    }
    return true;
  }

  function playSfx(name, opts) {
    var resolved = resolveSpec(name);
    var key = resolved.key;
    var spec = resolved.spec;
    if (!spec) return false;
    if (pageHidden) return false;
    if (!isCategoryEnabled(spec.cat)) return false;

    var c = ensureContext();
    if (!c) return false;
    if (isContextRunning()) {
      unlocked = true;
    } else {
      return false;
    }

    var now = Date.now();
    var ignoreCooldown = opts && opts.cooldownMs === 0;

    var cooldown = (opts && opts.cooldownMs !== undefined) ? opts.cooldownMs : (spec.cooldownMs || 0);
    if (cooldown > 0 && lastPlayedAt[key] && (now - lastPlayedAt[key]) < cooldown) {
      return false;
    }

    var grp = spec.group || null;
    if (grp && GROUP_RULES[grp]) {
      var rule = GROUP_RULES[grp];
      if (!ignoreCooldown && rule.cooldownMs > 0 && lastGroupAt[grp] && (now - lastGroupAt[grp]) < rule.cooldownMs) {
        return false;
      }
      if ((activePerGroup[grp] || 0) >= rule.maxConcurrent) {
        return false;
      }
    }

    var concurrent = activePerAction[key] || 0;
    if (spec.maxConcurrent && concurrent >= spec.maxConcurrent) {
      return false;
    }

    lastPlayedAt[key] = now;
    if (grp) lastGroupAt[grp] = now;

    var fileUrl = chooseVariant(key, spec.files);
    if (!fileUrl) return false;

    var cached = bufferCache.get(fileUrl);
    if (cached) {
      return playBufferNow(cached, key, spec, opts);
    }

    loadBuffer(fileUrl, { critical: spec.cat === 'ui' || spec.cat === 'gameplay' }).then(function (buf) {
      if (buf) {
        if ((Date.now() - now) < 600 && isCategoryEnabled(spec.cat) && !pageHidden && isContextRunning()) {
          playBufferNow(buf, key, spec, opts);
        }
      } else if ((Date.now() - now) < 600 && isCategoryEnabled(spec.cat) && !pageHidden && isContextRunning()) {
        playSynthFallback(spec, catGains[spec.cat], (opts && opts.gain) || 1);
      }
    });
    return true;
  }

  // --- Music Engine with Strict Single-Track Mutex & Cross-Page Continuity ---
  function readSavedBgmCursor(state) {
    try {
      var raw = sessionStorage.getItem(BGM_CURSOR_KEY);
      if (!raw) return 0;
      var data = JSON.parse(raw);
      if (!data) return 0;
      if ((Date.now() - (data.ts || 0)) > 120000) return 0;
      if (data.state !== state) {
        var reqFile = MUSIC_TRACKS[state] && MUSIC_TRACKS[state].file;
        if (!reqFile || data.file !== reqFile) return 0;
      }
      return Math.max(0, Number(data.elapsedSec) || 0);
    } catch (_) {
      return 0;
    }
  }

  function saveBgmCursor() {
    if (!activeMusicNode || !ctx || !activeMusicNode.loop) return;
    try {
      var elapsed = activeMusicNode.baseOffset + Math.max(0, ctx.currentTime - activeMusicNode.startedAt);
      if (activeMusicNode.duration > 0) elapsed = elapsed % activeMusicNode.duration;
      sessionStorage.setItem(BGM_CURSOR_KEY, JSON.stringify({
        state: activeMusicNode.state,
        file: activeMusicNode.file || '',
        elapsedSec: elapsed,
        ts: Date.now(),
      }));
    } catch (_) {}
  }

  function stopMusicNodes(fadeSec) {
    if (musicPostTimer) {
      clearTimeout(musicPostTimer);
      musicPostTimer = null;
    }
    if (musicRetryTimer) {
      clearTimeout(musicRetryTimer);
      musicRetryTimer = null;
    }
    activeMusicNode = null;
    if (!allMusicNodes.length || !ctx) {
      allMusicNodes = [];
      return;
    }
    var list = allMusicNodes.slice();
    allMusicNodes = [];
    var f = Math.max(0.06, fadeSec || 0.45);
    var t = ctx.currentTime;
    for (var i = 0; i < list.length; i++) {
      var prev = list[i];
      try {
        prev.fadeGain.gain.cancelScheduledValues(t);
        prev.fadeGain.gain.setValueAtTime(Math.max(0.0001, prev.fadeGain.gain.value), t);
        prev.fadeGain.gain.linearRampToValueAtTime(0.0001, t + f);
        prev.source.stop(t + f + 0.04);
      } catch (_) {}
    }
  }

  function startMusicTrack(state, useSavedCursor) {
    var track = MUSIC_TRACKS[state];
    if (!track || pageHidden || !isCategoryEnabled('music')) return;
    var c = ensureContext();
    if (!c || !musicDuckGain) return;
    if (!isContextRunning()) return;
    unlocked = true;

    updateMusicSpectralProfile(state);

    var mySeq = ++musicSeqId;
    var resumeOffset = useSavedCursor ? readSavedBgmCursor(state) : 0;

    loadBuffer(track.file, { critical: true }).then(function (buf) {
      if (mySeq !== musicSeqId || currentMusicState !== state || pageHidden || !isCategoryEnabled('music') || !isContextRunning()) {
        return;
      }
      if (!buf) {
        if (!musicRetryTimer) {
          musicRetryTimer = setTimeout(function () {
            musicRetryTimer = null;
            if (currentMusicState === state && !activeMusicNode && !pageHidden && isCategoryEnabled('music') && isContextRunning()) {
              startMusicTrack(state, true);
            }
          }, 1500);
        }
        return;
      }
      if (activeMusicNode && activeMusicNode.state === state && allMusicNodes.length === 1) return;

      // Always stop ALL existing music sources before starting the new source
      stopMusicNodes(0.55);

      var t = ctx.currentTime;
      var fadeGain = ctx.createGain();
      fadeGain.gain.setValueAtTime(0.0001, t);
      fadeGain.gain.linearRampToValueAtTime(track.gain || 0.68, t + 0.65);
      fadeGain.connect(musicDuckGain);

      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = Boolean(track.loop);
      src.connect(fadeGain);

      var offset = (track.loop && buf.duration > 0) ? (resumeOffset % buf.duration) : 0;
      var nodeObj = {
        state: state,
        file: track.file,
        source: src,
        fadeGain: fadeGain,
        startedAt: t,
        duration: buf.duration,
        baseOffset: offset,
        loop: Boolean(track.loop),
      };

      src.onended = function () {
        allMusicNodes = allMusicNodes.filter(function (n) { return n !== nodeObj; });
        if (activeMusicNode === nodeObj) activeMusicNode = null;
      };

      try {
        src.start(t, offset);
      } catch (_) {
        return;
      }

      allMusicNodes.push(nodeObj);
      activeMusicNode = nodeObj;
      saveBgmCursor();

      if (!track.loop && track.next) {
        musicPostTimer = setTimeout(function () {
          if (activeMusicNode === nodeObj && currentMusicState === state) {
            currentMusicState = track.next;
            startMusicTrack(track.next, false);
          }
        }, Math.max(500, Math.round(buf.duration * 1000) + 180));
      }
    });
  }

  function setMusicState(state) {
    if (!MUSIC_TRACKS[state]) return false;
    var isSame = currentMusicState === state;
    currentMusicState = state;
    if (isSame && activeMusicNode && activeMusicNode.state === state && isContextRunning()) {
      updateMusicSpectralProfile(state);
      return true;
    }

    if (state === 'matchmaking' || state === 'gameplay') {
      preloadGameplayPack();
    }

    // Load target track immediately so buffer is ready the moment audio unlocks
    loadBuffer(MUSIC_TRACKS[state].file, { critical: true });

    if (pageHidden || !isCategoryEnabled('music')) return true;

    if (isContextRunning()) {
      unlocked = true;
      startMusicTrack(state, !activeMusicNode);
    } else if (!autoStartAttempted) {
      // On page transitions (Sticky Activation / installed PWA), try immediate resume if browser allows it
      autoStartAttempted = true;
      unlock();
    }
    return true;
  }

  function getMusicState() {
    return currentMusicState;
  }

  // --- Environmental Dojo Ambience Loop ---
  function stopAmbienceNode(fadeSec) {
    if (ambienceTimer) {
      clearTimeout(ambienceTimer);
      ambienceTimer = null;
    }
    if (!activeAmbienceNode || !ctx) {
      activeAmbienceNode = null;
      return;
    }
    var prev = activeAmbienceNode;
    activeAmbienceNode = null;
    var f = Math.max(0.08, fadeSec || 0.45);
    var t = ctx.currentTime;
    try {
      prev.fadeGain.gain.cancelScheduledValues(t);
      prev.fadeGain.gain.setValueAtTime(prev.fadeGain.gain.value, t);
      prev.fadeGain.gain.linearRampToValueAtTime(0.0001, t + f);
      prev.source.stop(t + f + 0.05);
    } catch (_) {}
  }

  function scheduleNextAmbientDetail() {
    if (ambienceTimer) clearTimeout(ambienceTimer);
    if (!isContextRunning() || pageHidden || !isCategoryEnabled('ambience')) return;
    var delay = 14000 + Math.floor(Math.random() * 12000);
    ambienceTimer = setTimeout(function () {
      if (isContextRunning() && !pageHidden && isCategoryEnabled('ambience')) {
        if (currentMusicState === 'matchmaking' || currentMusicState === 'gameplay') {
          playSfx('crowd_murmur');
        } else if (currentMusicState === 'home' || currentMusicState === 'lobby') {
          playSfx('floor_creak');
        }
      }
      scheduleNextAmbientDetail();
    }, delay);
  }

  function startAmbienceLoop() {
    if (!isContextRunning() || pageHidden || !isCategoryEnabled('ambience')) return;
    if (activeAmbienceNode) return;
    var c = ensureContext();
    if (!c || !ambienceDuckGain) return;

    loadBuffer(AMBIENT_ROOM_FILE, { critical: false }).then(function (buf) {
      if (!buf || !isContextRunning() || pageHidden || !isCategoryEnabled('ambience') || activeAmbienceNode) return;
      var t = ctx.currentTime;
      var fadeGain = ctx.createGain();
      fadeGain.gain.setValueAtTime(0.0001, t);
      fadeGain.gain.linearRampToValueAtTime(0.14, t + 1.0);
      fadeGain.connect(ambienceDuckGain);

      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(fadeGain);
      src.onended = function () {
        if (activeAmbienceNode && activeAmbienceNode.source === src) activeAmbienceNode = null;
      };
      try {
        src.start(t);
      } catch (_) {
        return;
      }

      activeAmbienceNode = { source: src, fadeGain: fadeGain };
      scheduleNextAmbientDetail();
    });
  }

  function preloadUrls(urls, critical) {
    for (var i = 0; i < urls.length; i++) {
      loadBuffer(urls[i], { critical: Boolean(critical) });
    }
  }

  function preloadGameplayPack() {
    var urls = [];
    var keys = Object.keys(ACTION_MAP);
    for (var j = 0; j < keys.length; j++) {
      var spec = ACTION_MAP[keys[j]];
      if (spec && (spec.cat === 'gameplay' || spec.cat === 'character')) {
        var files = spec.files || [];
        for (var k = 0; k < files.length; k++) urls.push(files[k]);
      }
    }
    preloadUrls(urls, false);
  }

  function preloadCritical() {
    if (criticalPreloadStarted) return;
    criticalPreloadStarted = true;
    var activeMusic = MUSIC_TRACKS[currentMusicState] ? MUSIC_TRACKS[currentMusicState].file : '/assets/audio/music/bgm-home.mp3';
    var criticalUrls = [
      activeMusic,
      '/assets/audio/ui/ui-primary.mp3',
      '/assets/audio/ui/ui-secondary.mp3',
      '/assets/audio/ui/ui-play.mp3',
      '/assets/audio/ui/ui-popup-open.mp3',
      '/assets/audio/ui/ui-popup-close.mp3',
      AMBIENT_ROOM_FILE,
    ];
    preloadUrls(criticalUrls, true);

    var scheduleIdle = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? function (fn) { window.requestIdleCallback(fn, { timeout: 3500 }); }
      : function (fn) { setTimeout(fn, 2400); };

    scheduleIdle(function () {
      var mpUrls = [];
      var keys = Object.keys(ACTION_MAP);
      for (var j = 0; j < keys.length; j++) {
        var spec = ACTION_MAP[keys[j]];
        if (spec && (spec.cat === 'notification' || spec.cat === 'ui')) {
          var files = spec.files || [];
          for (var k = 0; k < files.length; k++) mpUrls.push(files[k]);
        }
      }
      preloadUrls(mpUrls, false);
    });
  }

  function unlock() {
    var c = ensureContext();
    if (!c) return Promise.resolve(false);

    if (c.state === 'running') {
      unlocked = true;
      syncAudioFromContextState();
      return Promise.resolve(true);
    }

    // Call c.resume() synchronously inside the caller's gesture stack; never block behind a stuck prior promise
    var res;
    try {
      res = (c.state === 'suspended' || c.state === 'interrupted') ? c.resume() : Promise.resolve();
    } catch (_) {
      return Promise.resolve(false);
    }

    return Promise.race([
      Promise.resolve(res).then(function () {
        unlocked = (c.state === 'running');
        if (unlocked) {
          applyGains(false);
          preloadCritical();
          if (!pageHidden && currentMusicState && isCategoryEnabled('music') && (!activeMusicNode || activeMusicNode.state !== currentMusicState)) {
            startMusicTrack(currentMusicState, true);
          }
          if (!pageHidden && isCategoryEnabled('ambience') && !activeAmbienceNode) {
            startAmbienceLoop();
          }
        }
        return unlocked;
      }, function () {
        return false;
      }),
      new Promise(function (resolve) {
        setTimeout(function () {
          resolve(c.state === 'running');
        }, 250);
      })
    ]);
  }

  function attemptResumeIfVisible() {
    if (typeof document !== 'undefined') {
      pageHidden = Boolean(document.hidden);
    }
    if (pageHidden) return;
    if (!ctx) {
      if (currentMusicState && isCategoryEnabled('music')) unlock();
      return;
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      unlock();
    } else if (ctx.state === 'running') {
      syncAudioFromContextState();
    }
  }

  // --- Mobile & Desktop Lifecycle Handling (keeps retrying across gestures & page restores) ---
  function setupLifecycleHandlers() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    function onGesture() {
      // Keep trying whenever AudioContext is not running OR intended music failed/stopped
      var needsMusicStart = Boolean(currentMusicState && isCategoryEnabled('music') && (!activeMusicNode || activeMusicNode.state !== currentMusicState) && !pageHidden);
      var needsAmbStart = Boolean(isCategoryEnabled('ambience') && !activeAmbienceNode && !pageHidden);
      if (!isContextRunning() || needsMusicStart || needsAmbStart) {
        unlock();
      }
    }

    // Listen on pointerdown, touchend, click, and keydown so iOS Safari, Android Chrome, and Desktop Chrome all unlock reliably
    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('touchend', onGesture, { capture: true, passive: true });
    window.addEventListener('click', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true, passive: true });

    document.addEventListener('visibilitychange', function () {
      pageHidden = Boolean(document.hidden);
      if (pageHidden) {
        saveBgmCursor();
        applyGains(false);
        if (ctx && ctx.state === 'running') {
          try { ctx.suspend(); } catch (_) {}
        }
      } else {
        attemptResumeIfVisible();
      }
    });

    window.addEventListener('pageshow', function () {
      pageHidden = Boolean(document.hidden);
      attemptResumeIfVisible();
    });

    window.addEventListener('focus', function () {
      pageHidden = Boolean(document.hidden);
      attemptResumeIfVisible();
    });

    window.addEventListener('pagehide', function () {
      saveBgmCursor();
      if (ctx && ctx.state === 'running') {
        try { ctx.suspend(); } catch (_) {}
      }
    });
    window.addEventListener('beforeunload', saveBgmCursor);

    // Periodically persist BGM cursor so even programmatic location.href redirects keep exact position
    var cursorInterval = setInterval(function () {
      if (isContextRunning() && activeMusicNode && activeMusicNode.loop && !pageHidden) {
        saveBgmCursor();
      }
    }, 1000);
    if (cursorInterval && cursorInterval.unref) cursorInterval.unref();
  }

  function classifyUiAction(el) {
    if (!el || !el.closest) return null;
    if (el.closest('[data-sfx="none"]') || el.closest('.dpad-btn') || el.closest('#pushBtn') || el.closest('#touchArea')) {
      return null;
    }
    var explicit = el.closest('[data-sfx]');
    if (explicit) {
      var val = explicit.getAttribute('data-sfx');
      if (val && ACTION_MAP[val]) return val;
    }

    var ctrl = el.closest('button, a[href], [role="tab"], [role="button"], .tactile-switch, input[type="checkbox"], select');
    if (!ctrl || ctrl.disabled) return null;

    if (ctrl.tagName === 'SELECT') return 'ui_dropdown_open';
    if (ctrl.matches && (ctrl.matches('.tactile-switch') || ctrl.closest('.tactile-switch'))) {
      return null;
    }
    if (ctrl.tagName === 'INPUT' && ctrl.type === 'checkbox') return 'ui_checkbox';

    var id = (ctrl.id || '').toLowerCase();
    var cls = typeof ctrl.className === 'string' ? ctrl.className.toLowerCase() : '';

    if (ctrl.tagName === 'A' && ctrl.getAttribute('href') && !ctrl.getAttribute('href').startsWith('#')) {
      saveBgmCursor();
      return 'ui_nav';
    }
    if (id.indexOf('rematch') !== -1) return 'ui_rematch';
    if (id === 'startwelcomebtn' || id === 'instantstartbtn' || id === 'startmatchbtn' || id === 'joinbtn') return 'ui_play';
    if (id.indexOf('install') !== -1 || ctrl.hasAttribute('data-pwa-install')) return 'ui_install';
    if (id.indexOf('info') !== -1) return 'ui_info';
    if (id.indexOf('back') !== -1 || id === 'rulesnavbtn' || id === 'hometopbtn') {
      saveBgmCursor();
      return 'ui_back';
    }
    if (cls.indexOf('modal-close') !== -1 || id.indexOf('close') !== -1 || id.indexOf('cancel') !== -1) return 'ui_close';
    if (id.indexOf('logout') !== -1 || id.indexOf('quit') !== -1 || id.indexOf('delete') !== -1 || id === 'setupbtn' || id === 'panelsetupbtn' || id === 'victorysetupbtn' || cls.indexOf('btn-danger') !== -1) return 'ui_quit';
    if (ctrl.hasAttribute('data-audio-settings') || id.indexOf('profile') !== -1 || id.indexOf('social') !== -1 || id.indexOf('menu') !== -1 || id.indexOf('settings') !== -1) return 'ui_menu';
    if (cls.indexOf('auth-tab') !== -1 || cls.indexOf('tab') !== -1 || ctrl.getAttribute('role') === 'tab' || ctrl.closest('.segmented')) return 'ui_tab';
    if (cls.indexOf('swatch') !== -1 || cls.indexOf('card-selectable') !== -1) return 'ui_card';
    if (cls.indexOf('btn-secondary') !== -1 || cls.indexOf('btn-ghost') !== -1 || cls.indexOf('btn-sm') !== -1) return 'ui_secondary';
    return 'ui_primary';
  }

  function setupDelegatedUiSounds() {
    if (typeof document === 'undefined') return;

    document.addEventListener('click', function (ev) {
      var target = ev.target;
      if (!target) return;
      var action = classifyUiAction(target);
      if (!action) {
        unlock();
        return;
      }
      if (isContextRunning()) {
        playSfx(action);
      } else {
        unlock().then(function (ok) {
          if (ok) playSfx(action);
        });
      }
    }, true);

    document.addEventListener('change', function (ev) {
      var el = ev.target;
      if (!el) return;
      unlock().then(function (ok) {
        if (!ok) return;
        if (el.tagName === 'INPUT' && el.type === 'checkbox') {
          if (el.closest('.tactile-switch') || el.classList.contains('tactile-switch-input')) {
            playSfx(el.checked ? 'ui_toggle_on' : 'ui_toggle_off');
          } else if (el.getAttribute('data-sfx') !== 'none') {
            playSfx('ui_checkbox');
          }
        } else if (el.tagName === 'SELECT') {
          playSfx('ui_dropdown_close');
        }
      });
    }, true);

    document.addEventListener('input', function (ev) {
      var el = ev.target;
      if (!el || el.tagName !== 'INPUT' || el.type !== 'range') return;
      if (el.getAttribute('data-sfx') === 'none') return;
      if (isContextRunning()) playSfx('ui_slider');
    }, true);
  }

  setupLifecycleHandlers();
  setupDelegatedUiSounds();

  // Warm up critical UI + default music buffers ONLY after first page load settles (or immediately on unlock)
  if (typeof window !== 'undefined') {
    var scheduleAudioWarm = function () {
      setTimeout(function () {
        preloadCritical();
      }, 1500);
    };
    if (document.readyState === 'complete') {
      scheduleAudioWarm();
    } else {
      window.addEventListener('load', scheduleAudioWarm, { once: true });
    }
  }

  window.SumoAudio = {
    __isV4Singleton: true,
    getSettings: getSettings,
    updateSettings: updateSettings,
    onSettingsChange: onSettingsChange,
    unlock: unlock,
    playSfx: playSfx,
    setMusicState: setMusicState,
    getMusicState: getMusicState,
    preloadCritical: preloadCritical,
    getActionMap: function () { return Object.assign({}, ACTION_MAP); },
    getMusicTracks: function () { return Object.assign({}, MUSIC_TRACKS); },
    getGroupRules: function () { return Object.assign({}, GROUP_RULES); },
    getDebugState: function () {
      return {
        contextState: ctx ? ctx.state : 'uncreated',
        unlocked: unlocked,
        musicState: currentMusicState,
        activeMusicState: activeMusicNode ? activeMusicNode.state : null,
        activeMusicCount: allMusicNodes.length,
        cachedBuffers: bufferCache.size,
        failedUrls: failedUrlMeta.size,
      };
    },
  };
})();
