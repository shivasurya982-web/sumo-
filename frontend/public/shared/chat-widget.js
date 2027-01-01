/**
 * Shared Room Chat & Emoji Picker Widget for Host and Controller screens.
 * Supports non-obstructing drawer mode (mobile/controller) and embedded panel mode (host desktop).
 */
(function (global) {
  'use strict';

  const EMOJIS = ['😀', '😂', '🤣', '😎', '🔥', '❤️', '👍', '👎', '🎉', '😍', '😭', '💪', '👑', '🏆'];

  function injectChatStyles() {
    if (document.getElementById('sumoChatStyles')) return;
    const style = document.createElement('style');
    style.id = 'sumoChatStyles';
    style.textContent = `
      .sumo-chat-toggle-btn {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 44px;
        padding: 8px 14px;
        border-radius: 999px;
        border: 2.5px solid #4e2108;
        background:
          repeating-linear-gradient(-45deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 6px, transparent 6px, transparent 12px),
          linear-gradient(180deg, #ffb25c 0%, #ee791d 60%, #cc5308 100%);
        color: #ffffff;
        text-shadow: 0 1.5px 0 rgba(78, 33, 8, 0.85);
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 13px;
        font-weight: 400;
        letter-spacing: 0.02em;
        cursor: pointer;
        box-shadow: 0 4px 0 #4e2108, 0 6px 12px rgba(32, 14, 4, 0.35), inset 0 2px 0 rgba(255, 240, 214, 0.6);
        transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease;
      }
      .sumo-chat-toggle-btn:hover {
        transform: translateY(-1.5px);
        box-shadow: 0 5.5px 0 #4e2108, 0 0 14px rgba(255, 149, 43, 0.55), inset 0 2px 0 rgba(255, 245, 224, 0.75);
      }
      .sumo-chat-toggle-btn:active {
        transform: translateY(3px);
        box-shadow: 0 1px 0 #4e2108, inset 0 2px 4px rgba(78, 33, 8, 0.4);
      }
      .sumo-chat-badge {
        background: linear-gradient(180deg, #ff7c7c 0%, #ef4444 55%, #b91c1c 100%);
        border: 1.5px solid #651010;
        color: #fff;
        font-size: 10px;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 0 #651010;
      }
      .sumo-chat-badge.hidden { display: none !important; }
      .sumo-chat-drawer {
        position: fixed;
        right: max(12px, env(safe-area-inset-right));
        bottom: max(152px, calc(152px + env(safe-area-inset-bottom)));
        width: min(350px, calc(100vw - 24px - env(safe-area-inset-left) - env(safe-area-inset-right)));
        height: min(320px, 46dvh);
        background: linear-gradient(180deg, #fffdf5 0%, #fbf1da 100%);
        color: #3b2010;
        border: 4px solid #32c27b;
        outline: 2.5px solid #0f5d39;
        border-radius: 20px;
        box-shadow: 0 7px 0 #198d56, 0 10px 0 #0f5d39, 0 18px 34px rgba(28, 12, 4, 0.55), inset 0 2px 0 rgba(255,255,255,0.95);
        display: flex;
        flex-direction: column;
        z-index: 80;
        overflow: hidden;
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
      }
      .sumo-chat-drawer.hidden { display: none !important; }
      .sumo-chat-embedded {
        display: flex;
        flex-direction: column;
        background: linear-gradient(180deg, #f6e7ca 0%, #eed7b2 100%);
        border: 2.5px solid #c99f68;
        border-radius: 16px;
        height: 235px;
        overflow: hidden;
        color: #3b2010;
        box-shadow: inset 0 2px 5px rgba(72, 40, 16, 0.14), 0 2px 0 rgba(255,255,255,0.65);
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
      }
      .sumo-chat-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 6px 12px;
        background: linear-gradient(180deg, #54321a 0%, #3d2210 100%);
        border-bottom: 2.5px solid #2b1608;
        font-family: var(--font-title, 'Luckiest Guy', 'Fredoka', Arial, sans-serif);
        font-size: 13.5px;
        font-weight: 400;
        color: #ffe39b;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .sumo-chat-close {
        min-width: 44px;
        height: 44px;
        border-radius: 999px;
        background: linear-gradient(180deg, #ff7c7c 0%, #ef4444 55%, #b91c1c 100%);
        border: 2px solid #651010;
        color: #ffffff;
        font-size: 16px;
        font-weight: 700;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2.5px 0 #651010;
      }
      .sumo-chat-close:active {
        transform: translateY(2px);
        box-shadow: 0 0.5px 0 #651010;
      }
      .sumo-chat-messages {
        flex: 1;
        overflow-y: auto;
        padding: 8px 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .sumo-chat-empty {
        color: #845e40;
        font-size: 12px;
        font-weight: 700;
        text-align: center;
        margin: auto 0;
      }
      .sumo-chat-msg {
        background: #fffdf6;
        border: 2px solid #dec194;
        border-radius: 12px;
        padding: 6px 9px;
        word-break: break-word;
        box-shadow: 0 2px 0 rgba(130, 88, 42, 0.18);
      }
      .sumo-chat-msg-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 10.5px;
        margin-bottom: 2px;
      }
      .sumo-chat-sender { font-weight: 800; }
      .sumo-chat-time { color: #936f4f; font-weight: 700; }
      .sumo-chat-text { color: #3b2010; font-size: 12.5px; font-weight: 700; line-height: 1.35; }
      .sumo-emoji-tray {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 7px 9px;
        background: #f2dfb9;
        border-top: 2px solid #d4b07e;
      }
      .sumo-emoji-tray.hidden { display: none !important; }
      .sumo-emoji-btn {
        min-width: 40px;
        min-height: 44px;
        background: linear-gradient(180deg, #fffdf8 0%, #f5e5c7 100%);
        border: 2px solid #b58550;
        border-radius: 10px;
        font-size: 17px;
        padding: 6px 8px;
        cursor: pointer;
        line-height: 1.1;
        box-shadow: 0 2.5px 0 #8d5e31;
        transition: transform 0.12s cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      .sumo-emoji-btn:hover { transform: translateY(-1.5px); }
      .sumo-emoji-btn:active { transform: translateY(2px); box-shadow: 0 0.5px 0 #8d5e31; }
      .sumo-emoji-tray.is-cooldown .sumo-emoji-btn {
        opacity: 0.52;
        cursor: not-allowed;
        pointer-events: none;
      }
      .sumo-chat-form {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 8px;
        background: #ebd3ab;
        border-top: 2px solid #cca26c;
      }
      .sumo-chat-emoji-toggle {
        min-width: 44px;
        min-height: 44px;
        background: linear-gradient(180deg, #dcff6e 0%, #52d14a 50%, #1d9a5b 100%);
        border: 2px solid #0e593f;
        border-radius: 10px;
        padding: 6px 10px;
        font-size: 17px;
        cursor: pointer;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 3px 0 #0e593f;
      }
      .sumo-chat-emoji-toggle:active { transform: translateY(2px); box-shadow: 0 1px 0 #0e593f; }
      .sumo-chat-input {
        flex: 1;
        min-width: 0;
        min-height: 44px;
        background: #fffdf8;
        border: 2px solid #b68c5c;
        border-radius: 10px;
        color: #3b2010;
        padding: 8px 10px;
        font-size: 13px;
        font-weight: 600;
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
        box-shadow: inset 0 2px 4px rgba(72, 40, 16, 0.14);
        user-select: text !important;
        -webkit-user-select: text !important;
      }
      .sumo-chat-input:focus {
        outline: none;
        border-color: #32c27b;
      }
      .sumo-chat-send {
        min-height: 44px;
        background: linear-gradient(180deg, #fff546 0%, #ffb703 48%, #ff6b00 100%);
        color: #ffffff;
        text-shadow: 0 1.5px 0 #5a1214;
        border: 2px solid #5a1214;
        border-radius: 999px;
        padding: 8px 14px;
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 13px;
        font-weight: 400;
        letter-spacing: 0.02em;
        cursor: pointer;
        box-shadow: 0 3px 0 #7b1416;
      }
      .sumo-chat-send:active { transform: translateY(2px); box-shadow: 0 1px 0 #7b1416; }
      .sumo-float-layer {
        position: fixed;
        right: 16px;
        bottom: 145px;
        display: flex;
        flex-direction: column-reverse;
        align-items: flex-end;
        gap: 8px;
        pointer-events: none;
        z-index: 95;
        max-width: min(300px, calc(100vw - 32px));
      }
      .sumo-float-bubble {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 7px 14px;
        border-radius: 999px;
        background: linear-gradient(180deg, #fffdf5 0%, #f9ecd0 100%);
        border: 3px solid #32c27b;
        color: #3b2010;
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 4px 0 rgba(25, 100, 62, 0.75), 0 8px 18px rgba(24, 10, 2, 0.4);
        pointer-events: none;
        animation: sumoFloatUp 3.2s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        max-width: 100%;
        word-break: break-word;
      }
      .sumo-float-sender {
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-weight: 400;
        flex-shrink: 0;
      }
      .sumo-float-text {
        color: #3b2010;
        font-weight: 700;
      }
      .sumo-float-bubble.emoji-only .sumo-float-text {
        font-size: 24px;
        line-height: 1.1;
      }
      @keyframes sumoFloatUp {
        0% { opacity: 0; transform: translateY(18px) scale(0.88); }
        12% { opacity: 1; transform: translateY(0px) scale(1); }
        75% { opacity: 0.96; transform: translateY(-95px) scale(1); }
        100% { opacity: 0; transform: translateY(-155px) scale(0.95); }
      }
      @media (max-height: 539px) and (orientation: landscape) {
        .sumo-chat-drawer {
          bottom: max(10px, env(safe-area-inset-bottom));
          right: max(12px, env(safe-area-inset-right));
          height: min(270px, calc(100dvh - 52px));
          width: min(350px, calc(100vw - 24px - env(safe-area-inset-left) - env(safe-area-inset-right)));
        }
        .sumo-float-layer {
          bottom: max(20px, env(safe-area-inset-bottom));
          right: max(16px, env(safe-area-inset-right));
        }
      }
    `;
    document.head.appendChild(style);
  }

  function isEmojiOnlyText(text) {
    const stripped = String(text || '').replace(/\s+/g, '');
    if (!stripped) return false;
    return /^(?:[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D])+$/u.test(stripped);
  }

  function getFloatLayer() {
    let layer = document.getElementById('sumoFloatLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'sumoFloatLayer';
      layer.className = 'sumo-float-layer';
      document.body.appendChild(layer);
    }
    return layer;
  }

  function spawnFloatingBubble(msg) {
    if (!msg || !msg.text) return;
    injectChatStyles();
    const layer = getFloatLayer();
    const bubble = document.createElement('div');
    const emojiOnly = isEmojiOnlyText(msg.text);
    bubble.className = 'sumo-float-bubble' + (emojiOnly ? ' emoji-only' : '');
    bubble.style.borderColor = msg.color || '#f59e0b';

    const sender = document.createElement('span');
    sender.className = 'sumo-float-sender';
    sender.style.color = msg.color || '#f59e0b';
    sender.textContent = (msg.sender || 'Player') + ':';

    const text = document.createElement('span');
    text.className = 'sumo-float-text';
    text.textContent = msg.text;

    bubble.appendChild(sender);
    bubble.appendChild(text);
    layer.appendChild(bubble);

    while (layer.children.length > 6) {
      layer.firstChild.remove();
    }
    setTimeout(() => {
      if (bubble.parentNode) bubble.remove();
    }, 3250);
  }

  function formatTimestamp(ts) {
    try {
      const d = new Date(ts);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  const EMOJI_COOLDOWN_MS = 1200;
  let globalLastEmojiSentAt = 0;

  function handleEmojiClick({ emoji, emojiTray, onSend }) {
    if (!emoji || typeof onSend !== 'function') return false;
    const now = Date.now();
    if (now - globalLastEmojiSentAt < EMOJI_COOLDOWN_MS) return false;
    const ok = onSend(emoji);
    if (ok !== false) {
      globalLastEmojiSentAt = now;
      if (emojiTray) {
        emojiTray.classList.add('is-cooldown');
        clearTimeout(emojiTray._cooldownTimer);
        emojiTray._cooldownTimer = setTimeout(() => {
          emojiTray.classList.remove('is-cooldown');
        }, EMOJI_COOLDOWN_MS);
      }
      return true;
    }
    return false;
  }

  function createChatWidget({ mode, anchorEl, embedEl, onSend, enableFloating = true }) {
    injectChatStyles();

    const mountTarget = mode === 'drawer' ? anchorEl : embedEl;
    if (mountTarget && mountTarget._sumoChatApi) {
      return mountTarget._sumoChatApi;
    }

    let unread = 0;
    let isOpen = mode === 'embedded';
    const seenIds = new Set();

    let box;
    let toggleBtn = null;
    let badgeEl = null;

    if (mode === 'drawer') {
      toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'sumo-chat-toggle-btn';
      toggleBtn.innerHTML = '<span>💬 Chat</span><span class="sumo-chat-badge hidden">0</span>';
      badgeEl = toggleBtn.querySelector('.sumo-chat-badge');
      if (anchorEl) anchorEl.appendChild(toggleBtn);

      box = document.createElement('div');
      box.className = 'sumo-chat-drawer hidden';
      document.body.appendChild(box);
    } else {
      box = document.createElement('div');
      box.className = 'sumo-chat-embedded';
      if (embedEl) embedEl.appendChild(box);
    }

    box.innerHTML = `
      ${mode === 'drawer' ? `
        <div class="sumo-chat-head">
          <span>Room Chat &amp; Emojis</span>
          <button type="button" class="sumo-chat-close" aria-label="Close chat">✕</button>
        </div>
      ` : ''}
      <div class="sumo-chat-messages">
        <div class="sumo-chat-empty">No messages yet. Say hi or drop an emoji!</div>
      </div>
      <div class="sumo-emoji-tray hidden"></div>
      <form class="sumo-chat-form">
        <button type="button" class="sumo-chat-emoji-toggle" title="Pick emoji">😀</button>
        <input type="text" class="sumo-chat-input" maxlength="300" placeholder="Message room…" autocomplete="off" />
        <button type="submit" class="sumo-chat-send">Send</button>
      </form>
    `;

    const messagesEl = box.querySelector('.sumo-chat-messages');
    const emojiTray = box.querySelector('.sumo-emoji-tray');
    const emojiToggle = box.querySelector('.sumo-chat-emoji-toggle');
    const formEl = box.querySelector('.sumo-chat-form');
    const inputEl = box.querySelector('.sumo-chat-input');
    const closeBtn = box.querySelector('.sumo-chat-close');

    EMOJIS.forEach((em) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sumo-emoji-btn';
      b.textContent = em;
      b.dataset.emoji = em;
      emojiTray.appendChild(b);
    });

    if (!emojiTray.dataset.emojiBound) {
      emojiTray.dataset.emojiBound = '1';
      emojiTray.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.sumo-emoji-btn') : null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        handleEmojiClick({ emoji: btn.dataset.emoji || btn.textContent, emojiTray, onSend });
      });
    }

    if (!emojiToggle.dataset.toggleBound) {
      emojiToggle.dataset.toggleBound = '1';
      emojiToggle.addEventListener('click', () => {
        emojiTray.classList.toggle('hidden');
      });
    }

    function toggleDrawer(force) {
      if (mode !== 'drawer') return;
      isOpen = typeof force === 'boolean' ? force : !isOpen;
      box.classList.toggle('hidden', !isOpen);
      if (isOpen) {
        unread = 0;
        updateBadge();
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    }

    if (toggleBtn && !toggleBtn.dataset.drawerToggleBound) {
      toggleBtn.dataset.drawerToggleBound = '1';
      toggleBtn.addEventListener('click', () => toggleDrawer());
    }

    if (closeBtn && !closeBtn.dataset.closeBound) {
      closeBtn.dataset.closeBound = '1';
      closeBtn.addEventListener('click', () => toggleDrawer(false));
    }

    if (!formEl.dataset.submitBound) {
      formEl.dataset.submitBound = '1';
      formEl.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = inputEl.value.trim();
        if (!text) return;
        if (typeof onSend === 'function') {
          const ok = onSend(text);
          if (ok !== false) {
            inputEl.value = '';
            emojiTray.classList.add('hidden');
          }
        }
      });
    }

    function updateBadge() {
      if (badgeEl) {
        badgeEl.textContent = unread > 99 ? '99+' : String(unread);
        badgeEl.classList.toggle('hidden', unread <= 0);
      }
      document.querySelectorAll('[data-chat-badge-mirror]').forEach((el) => {
        el.textContent = unread > 99 ? '99+' : String(unread);
        el.classList.toggle('hidden', unread <= 0);
      });
    }

    function appendMessage(msg, skipFloat = false) {
      if (!msg || !msg.text) return;
      if (msg.id && seenIds.has(msg.id)) return;
      if (msg.id) seenIds.add(msg.id);

      const empty = messagesEl.querySelector('.sumo-chat-empty');
      if (empty) empty.remove();

      const item = document.createElement('div');
      item.className = 'sumo-chat-msg';

      const meta = document.createElement('div');
      meta.className = 'sumo-chat-msg-meta';

      const sender = document.createElement('span');
      sender.className = 'sumo-chat-sender';
      sender.style.color = msg.color || '#f59e0b';
      sender.textContent = msg.sender || 'Player';

      const time = document.createElement('span');
      time.className = 'sumo-chat-time';
      time.textContent = formatTimestamp(msg.timestamp || Date.now());

      const body = document.createElement('div');
      body.className = 'sumo-chat-text';
      body.textContent = msg.text;

      meta.appendChild(sender);
      meta.appendChild(time);
      item.appendChild(meta);
      item.appendChild(body);
      messagesEl.appendChild(item);

      while (messagesEl.children.length > 60) {
        messagesEl.firstChild.remove();
      }
      messagesEl.scrollTop = messagesEl.scrollHeight;

      if (!isOpen) {
        unread++;
        updateBadge();
      }
      if (enableFloating && !skipFloat) {
        spawnFloatingBubble(msg);
      }
    }

    function clearMessages() {
      seenIds.clear();
      messagesEl.innerHTML = '<div class="sumo-chat-empty">No messages yet. Say hi or drop an emoji!</div>';
      unread = 0;
      updateBadge();
    }

    const api = {
      appendMessage,
      clearMessages,
      toggle: toggleDrawer,
      setVisible(visible) {
        if (toggleBtn) toggleBtn.classList.toggle('hidden', !visible);
        if (!visible && mode === 'drawer') {
          toggleDrawer(false);
        }
      }
    };
    if (mountTarget) mountTarget._sumoChatApi = api;
    return api;
  }

  global.SumoChat = {
    EMOJIS,
    createChatWidget,
    handleEmojiClick,
    spawnFloatingBubble
  };
})(window);
