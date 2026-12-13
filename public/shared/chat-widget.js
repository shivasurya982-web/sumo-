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
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: 999px;
        border: 1.5px solid #f59e0b;
        background: rgba(245, 158, 11, 0.14);
        color: #f59e0b;
        font-family: Arial, sans-serif;
        font-size: 12px;
        font-weight: bold;
        cursor: pointer;
        position: relative;
      }
      .sumo-chat-badge {
        background: #ef4444;
        color: #fff;
        font-size: 10px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .sumo-chat-badge.hidden { display: none !important; }
      .sumo-chat-drawer {
        position: fixed;
        right: 12px;
        bottom: 152px;
        width: min(350px, calc(100vw - 24px));
        height: min(300px, 42vh);
        background: rgba(18, 18, 25, 0.97);
        border: 2px solid #f59e0b;
        border-radius: 14px;
        box-shadow: 0 14px 35px rgba(0,0,0,0.75);
        display: flex;
        flex-direction: column;
        z-index: 80;
        overflow: hidden;
        font-family: Arial, sans-serif;
      }
      .sumo-chat-drawer.hidden { display: none !important; }
      .sumo-chat-embedded {
        display: flex;
        flex-direction: column;
        background: #0d0d13;
        border: 1px solid #2b2b36;
        border-radius: 10px;
        height: 210px;
        overflow: hidden;
        font-family: Arial, sans-serif;
      }
      .sumo-chat-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 10px;
        background: #14141d;
        border-bottom: 1px solid #2b2b36;
        font-size: 11px;
        font-weight: bold;
        color: #f59e0b;
        text-transform: uppercase;
        letter-spacing: 0.6px;
      }
      .sumo-chat-close {
        background: transparent;
        border: none;
        color: #cbd5e1;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        padding: 2px 5px;
      }
      .sumo-chat-messages {
        flex: 1;
        overflow-y: auto;
        padding: 8px 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
      }
      .sumo-chat-empty {
        color: #64748b;
        font-size: 11px;
        text-align: center;
        margin: auto 0;
      }
      .sumo-chat-msg {
        background: #171722;
        border: 1px solid #252532;
        border-radius: 8px;
        padding: 5px 8px;
        word-break: break-word;
      }
      .sumo-chat-msg-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 10px;
        margin-bottom: 2px;
      }
      .sumo-chat-sender { font-weight: bold; }
      .sumo-chat-time { color: #64748b; }
      .sumo-chat-text { color: #f1f5f9; font-size: 12.5px; line-height: 1.35; }
      .sumo-emoji-tray {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        padding: 6px 8px;
        background: #12121a;
        border-top: 1px solid #272734;
      }
      .sumo-emoji-tray.hidden { display: none !important; }
      .sumo-emoji-btn {
        background: #1e1e2a;
        border: 1px solid #303040;
        border-radius: 6px;
        font-size: 16px;
        padding: 3px 6px;
        cursor: pointer;
        line-height: 1.1;
      }
      .sumo-emoji-btn:hover { background: #2d2d3d; }
      .sumo-chat-form {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 6px;
        background: #14141d;
        border-top: 1px solid #2b2b36;
      }
      .sumo-chat-emoji-toggle {
        background: #232330;
        border: 1px solid #3b3b4d;
        border-radius: 8px;
        padding: 5px 8px;
        font-size: 15px;
        cursor: pointer;
        line-height: 1;
      }
      .sumo-chat-input {
        flex: 1;
        min-width: 0;
        background: #0a0a0f;
        border: 1px solid #333344;
        border-radius: 8px;
        color: #fff;
        padding: 6px 8px;
        font-size: 12px;
        font-family: Arial, sans-serif;
        user-select: text !important;
        -webkit-user-select: text !important;
      }
      .sumo-chat-send {
        background: #f59e0b;
        color: #111;
        border: none;
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 12px;
        font-weight: bold;
        cursor: pointer;
      }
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
        padding: 7px 12px;
        border-radius: 999px;
        background: rgba(15, 15, 22, 0.92);
        border: 1.5px solid #f59e0b;
        color: #fff;
        font-family: Arial, sans-serif;
        font-size: 13px;
        font-weight: bold;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
        pointer-events: none;
        animation: sumoFloatUp 3.2s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        max-width: 100%;
        word-break: break-word;
      }
      .sumo-float-sender {
        font-weight: 900;
        flex-shrink: 0;
      }
      .sumo-float-text {
        color: #f8fafc;
        font-weight: normal;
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

  function createChatWidget({ mode, anchorEl, embedEl, onSend, enableFloating = true }) {
    injectChatStyles();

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
      b.addEventListener('click', () => {
        inputEl.value += em;
        inputEl.focus();
      });
      emojiTray.appendChild(b);
    });

    emojiToggle.addEventListener('click', () => {
      emojiTray.classList.toggle('hidden');
    });

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isOpen = !isOpen;
        box.classList.toggle('hidden', !isOpen);
        if (isOpen) {
          unread = 0;
          updateBadge();
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      });
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        isOpen = false;
        box.classList.add('hidden');
      });
    }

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

    function updateBadge() {
      if (!badgeEl) return;
      badgeEl.textContent = unread > 99 ? '99+' : String(unread);
      badgeEl.classList.toggle('hidden', unread <= 0);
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

    return {
      appendMessage,
      clearMessages,
      setVisible(visible) {
        if (toggleBtn) toggleBtn.classList.toggle('hidden', !visible);
        if (!visible && mode === 'drawer') {
          isOpen = false;
          box.classList.add('hidden');
        }
      }
    };
  }

  global.SumoChat = {
    EMOJIS,
    createChatWidget,
    spawnFloatingBubble
  };
})(window);
