/**
 * Sumo Party — Real-Time 3D Tactile Notification System.
 * Cream-enamel panels with mint-green / sunny-orange accents, dimensional SVG icons,
 * smooth entrance/exit animations, deduplication, and audio integration.
 */
(function (global) {
  'use strict';

  const recentKeys = new Map();
  const MAX_VISIBLE = 3;
  const POPUP_PREF_KEY = 'sumo_notify_popups_enabled';

  function isPopupsEnabled() {
    try {
      return localStorage.getItem(POPUP_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  }

  function setPopupsEnabled(enabled) {
    try {
      localStorage.setItem(POPUP_PREF_KEY, enabled ? '1' : '0');
    } catch {}
    return Boolean(enabled);
  }

  const ICONS = {
    invite: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    friend: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>',
    join: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>',
    leave: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    chat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    match: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    trophy: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M6 4h12v7a6 6 0 0 1-12 0V4z"/></svg>'
  };

  function injectStyles() {
    if (document.getElementById('sumoNotifyStyles')) return;
    const st = document.createElement('style');
    st.id = 'sumoNotifyStyles';
    st.textContent = `
      .sumo-notify-stack {
        position: fixed;
        top: calc(56px + env(safe-area-inset-top));
        right: calc(12px + env(safe-area-inset-right));
        width: min(330px, calc(100vw - 24px));
        display: flex;
        flex-direction: column;
        gap: 10px;
        z-index: 420;
        pointer-events: none;
      }
      .sumo-notify-card {
        pointer-events: auto;
        position: relative;
        display: flex;
        align-items: flex-start;
        gap: 11px;
        padding: 11px 12px;
        border-radius: 18px;
        background: linear-gradient(180deg, #fffdf5 0%, #fbf1da 100%);
        color: #3b2010;
        border: 3.5px solid #32c27b;
        outline: 2.5px solid #0f5d39;
        box-shadow: 0 5px 0 #198d56, 0 8px 0 #0f5d39, 0 14px 24px rgba(24, 10, 2, 0.42), inset 0 2px 0 rgba(255,255,255,0.95);
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
        animation: sumoNotifyIn 0.28s cubic-bezier(0.34, 1.56, 0.64, 1) both;
      }
      .sumo-notify-card.variant-orange {
        border-color: #ffb703;
        outline-color: #5a1214;
        box-shadow: 0 5px 0 #c25500, 0 8px 0 #5a1214, 0 14px 24px rgba(24, 10, 2, 0.42), inset 0 2px 0 rgba(255,255,255,0.95);
      }
      .sumo-notify-card.variant-danger {
        border-color: #ef4444;
        outline-color: #651010;
        box-shadow: 0 5px 0 #b91c1c, 0 8px 0 #651010, 0 14px 24px rgba(24, 10, 2, 0.42), inset 0 2px 0 rgba(255,255,255,0.95);
      }
      .sumo-notify-card.is-leaving {
        animation: sumoNotifyOut 0.22s ease-in forwards;
      }
      .sumo-notify-icon {
        width: 36px;
        height: 36px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: #094532;
        background: linear-gradient(180deg, #dcff6e 0%, #52d14a 48%, #1d9a5b 100%);
        border: 2.5px solid #0e593f;
        box-shadow: 0 3px 0 #0e593f, inset 0 2px 0 rgba(255,255,230,0.8);
      }
      .variant-orange .sumo-notify-icon {
        color: #ffffff;
        background: linear-gradient(180deg, #fff546 0%, #ffb703 48%, #ff6b00 100%);
        border-color: #5a1214;
        box-shadow: 0 3px 0 #7b1416, inset 0 2px 0 rgba(255,255,255,0.7);
      }
      .variant-danger .sumo-notify-icon {
        color: #ffffff;
        background: linear-gradient(180deg, #ff7c7c 0%, #ef4444 52%, #b91c1c 100%);
        border-color: #651010;
        box-shadow: 0 3px 0 #651010, inset 0 2px 0 rgba(255,220,220,0.65);
      }
      .sumo-notify-body {
        flex: 1;
        min-width: 0;
      }
      .sumo-notify-title {
        font-family: var(--font-title, 'Luckiest Guy', 'Fredoka', Arial, sans-serif);
        font-size: 14px;
        font-weight: 400;
        letter-spacing: 0.03em;
        color: #3b2010;
        line-height: 1.25;
        margin-bottom: 2px;
      }
      .sumo-notify-text {
        font-size: 12.5px;
        font-weight: 600;
        color: #6b4528;
        line-height: 1.35;
        word-break: break-word;
      }
      .sumo-notify-actions {
        margin-top: 7px;
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .sumo-notify-action-btn {
        min-height: 44px;
        padding: 8px 14px;
        border-radius: 999px;
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 12.5px;
        font-weight: 400;
        letter-spacing: 0.02em;
        color: #ffffff;
        background: linear-gradient(180deg, #68eb9f 0%, #26be72 50%, #128a51 100%);
        border: 2px solid #0b5130;
        box-shadow: 0 2.5px 0 #0b5130;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
      }
      .sumo-notify-action-btn:active {
        transform: translateY(2px);
        box-shadow: 0 0.5px 0 #0b5130;
      }
      .sumo-notify-close {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid #651010;
        background: linear-gradient(180deg, #ff7c7c 0%, #ef4444 55%, #b91c1c 100%);
        color: #fff;
        font-size: 13px;
        font-weight: 900;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        box-shadow: 0 2px 0 #651010;
      }
      @keyframes sumoNotifyIn {
        0% { opacity: 0; transform: translateX(24px) scale(0.92); }
        100% { opacity: 1; transform: translateX(0) scale(1); }
      }
      @keyframes sumoNotifyOut {
        0% { opacity: 1; transform: translateX(0) scale(1); }
        100% { opacity: 0; transform: translateX(24px) scale(0.94); }
      }
      @media (prefers-reduced-motion: reduce) {
        .sumo-notify-card { animation: none !important; }
      }
    `;
    document.head.appendChild(st);
  }

  function getStack() {
    injectStyles();
    let stack = document.getElementById('sumoNotifyStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'sumoNotifyStack';
      stack.className = 'sumo-notify-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  function dismissCard(card) {
    if (!card || card._removing) return;
    card._removing = true;
    card.classList.add('is-leaving');
    setTimeout(() => {
      if (card.parentNode) card.remove();
    }, 230);
  }

  function notify({
    title = 'Sumo Party',
    text = '',
    icon = 'match',
    variant = 'mint',
    sfx = null,
    dedupeKey = '',
    dedupeMs = 3500,
    durationMs = 4200,
    actionLabel = '',
    actionHref = '',
    onAction = null,
    forceShow = false
  }) {
    const now = Date.now();
    if (dedupeKey) {
      const prev = recentKeys.get(dedupeKey) || 0;
      if (now - prev < dedupeMs) return null;
      recentKeys.set(dedupeKey, now);
      if (recentKeys.size > 60) {
        for (const [k, ts] of recentKeys) {
          if (now - ts > 15000) recentKeys.delete(k);
        }
      }
    }

    if (sfx && global.SumoAudio && typeof global.SumoAudio.playSfx === 'function') {
      global.SumoAudio.playSfx(sfx);
    }

    if (!forceShow && !isPopupsEnabled()) {
      return null;
    }

    const stack = getStack();
    while (stack.children.length >= MAX_VISIBLE) {
      dismissCard(stack.firstElementChild);
      break;
    }

    const card = document.createElement('div');
    card.className = 'sumo-notify-card' + (variant === 'orange' ? ' variant-orange' : (variant === 'danger' ? ' variant-danger' : ''));

    const iconWrap = document.createElement('div');
    iconWrap.className = 'sumo-notify-icon';
    iconWrap.innerHTML = ICONS[icon] || ICONS.match;

    const body = document.createElement('div');
    body.className = 'sumo-notify-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'sumo-notify-title';
    titleEl.textContent = title;
    body.appendChild(titleEl);

    if (text) {
      const textEl = document.createElement('div');
      textEl.className = 'sumo-notify-text';
      textEl.textContent = text;
      body.appendChild(textEl);
    }

    if (actionLabel) {
      const actions = document.createElement('div');
      actions.className = 'sumo-notify-actions';
      const btn = document.createElement(actionHref ? 'a' : 'button');
      btn.className = 'sumo-notify-action-btn';
      btn.textContent = actionLabel;
      if (actionHref) {
        btn.href = actionHref;
      } else {
        btn.type = 'button';
        btn.addEventListener('click', () => {
          if (typeof onAction === 'function') onAction();
          dismissCard(card);
        });
      }
      actions.appendChild(btn);
      body.appendChild(actions);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sumo-notify-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', () => dismissCard(card));

    card.appendChild(iconWrap);
    card.appendChild(body);
    card.appendChild(closeBtn);
    stack.appendChild(card);

    if (durationMs > 0) {
      setTimeout(() => dismissCard(card), durationMs);
    }
    return card;
  }

  global.SumoNotify = {
    notify,
    isPopupsEnabled,
    setPopupsEnabled,
    dismissAll() {
      const stack = document.getElementById('sumoNotifyStack');
      if (stack) stack.innerHTML = '';
    }
  };
})(window);
