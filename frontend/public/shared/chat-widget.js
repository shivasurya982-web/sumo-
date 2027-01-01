/**
 * Shared Room Chat & Emoji Picker Widget for Host and Controller screens.
 * Supports non-obstructing side-panel drawer (mobile/controller) and embedded panel (host desktop).
 */
(function (global) {
  'use strict';

  const EMOJIS = ['😀', '😂', '🤣', '😎', '🔥', '❤️', '👍', '👎', '🎉', '😍', '😭', '💪', '👑', '🏆'];
  const QUICK_PHRASES = ['Good game', 'Ready?', 'Nice!'];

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
        min-width: 44px;
        min-height: 44px;
        padding: 7px 12px;
        border-radius: 999px;
        border: 2.5px solid #4e2108;
        background:
          repeating-linear-gradient(-45deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 6px, transparent 6px, transparent 12px),
          linear-gradient(180deg, #ffb25c 0%, #ee791d 60%, #cc5308 100%);
        color: #ffffff;
        text-shadow: 0 1.5px 0 rgba(78, 33, 8, 0.85);
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 12.5px;
        font-weight: 400;
        letter-spacing: 0.02em;
        cursor: pointer;
        box-shadow: 0 4px 0 #4e2108, 0 6px 12px rgba(32, 14, 4, 0.35), inset 0 2px 0 rgba(255, 240, 214, 0.6);
        transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease;
        flex-shrink: 0;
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
        box-sizing: border-box !important;
        position: fixed;
        right: max(10px, env(safe-area-inset-right));
        bottom: max(120px, calc(120px + env(safe-area-inset-bottom)));
        width: min(340px, calc(100vw - 20px));
        height: min(330px, 54dvh);
        background: linear-gradient(180deg, #fffdf5 0%, #fbf1da 100%);
        color: #3b2010;
        border: 3.5px solid #32c27b;
        outline: 2px solid #0f5d39;
        border-radius: 18px;
        box-shadow: 0 6px 0 #198d56, 0 9px 0 #0f5d39, 0 18px 34px rgba(28, 12, 4, 0.58), inset 0 2px 0 rgba(255,255,255,0.95);
        display: flex;
        flex-direction: column;
        z-index: 520;
        overflow: hidden;
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
        animation: sumoChatSlideIn 0.16s cubic-bezier(0.22, 1, 0.36, 1);
      }
      @keyframes sumoChatSlideIn {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .sumo-chat-drawer.hidden { display: none !important; }

      .sumo-chat-embedded {
        display: flex;
        flex-direction: column;
        background: linear-gradient(180deg, #f6e7ca 0%, #eed7b2 100%);
        border: 2.5px solid #c99f68;
        border-radius: 16px;
        height: clamp(275px, 34dvh, 335px);
        min-height: 270px;
        overflow: hidden;
        color: #3b2010;
        box-shadow: inset 0 2px 5px rgba(72, 40, 16, 0.14), 0 2px 0 rgba(255,255,255,0.65);
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
      }

      .sumo-chat-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 4px 10px;
        flex-shrink: 0;
        background: linear-gradient(180deg, #54321a 0%, #3d2210 100%);
        border-bottom: 2px solid #2b1608;
        font-family: var(--font-title, 'Luckiest Guy', 'Fredoka', Arial, sans-serif);
        font-size: 13px;
        font-weight: 400;
        color: #ffe39b;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .sumo-chat-close {
        min-width: 36px;
        height: 32px;
        border-radius: 999px;
        background: linear-gradient(180deg, #ff7c7c 0%, #ef4444 55%, #b91c1c 100%);
        border: 2px solid #651010;
        color: #ffffff;
        font-size: 15px;
        font-weight: 700;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 0 #651010;
      }
      .sumo-chat-close:active {
        transform: translateY(2px);
        box-shadow: 0 0.5px 0 #651010;
      }

      .sumo-chat-messages {
        flex: 1 1 0;
        min-height: 82px;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 7px 9px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 12.5px;
        background: rgba(255, 252, 244, 0.55);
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
        border-radius: 11px;
        padding: 5px 8px;
        word-break: break-word;
        flex-shrink: 0;
        box-shadow: 0 1.5px 0 rgba(130, 88, 42, 0.16);
      }
      .sumo-chat-msg-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 10.5px;
        margin-bottom: 1px;
      }
      .sumo-chat-sender { font-weight: 800; }
      .sumo-chat-time { color: #936f4f; font-weight: 700; }
      .sumo-chat-text { color: #3b2010; font-size: 12.5px; font-weight: 700; line-height: 1.3; }

      .sumo-chat-quickbar {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 5px 7px;
        flex-shrink: 0;
        background: #f3e0bb;
        border-top: 2px solid #d4b07e;
      }
      .sumo-phrase-row,
      .sumo-emoji-row {
        display: flex;
        flex-wrap: nowrap;
        align-items: center;
        gap: 5px;
        overflow-x: auto;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      .sumo-phrase-row::-webkit-scrollbar,
      .sumo-emoji-row::-webkit-scrollbar {
        display: none;
      }
      .sumo-phrase-btn {
        flex-shrink: 0;
        min-height: 32px;
        background: linear-gradient(180deg, #fffdf8 0%, #f5e5c7 100%);
        border: 2px solid #9e6b3d;
        color: #3b2010;
        border-radius: 999px;
        padding: 4px 10px;
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 11.5px;
        font-weight: 400;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 2px 0 #7b4d27;
        transition: transform 0.1s ease;
      }
      .sumo-phrase-btn:active {
        transform: translateY(2px);
        box-shadow: 0 0.5px 0 #7b4d27;
      }
      .sumo-emoji-btn {
        flex-shrink: 0;
        min-width: 34px;
        min-height: 34px;
        background: linear-gradient(180deg, #fffdf8 0%, #f5e5c7 100%);
        border: 2px solid #b58550;
        border-radius: 9px;
        font-size: 16px;
        padding: 3px 6px;
        cursor: pointer;
        line-height: 1.1;
        box-shadow: 0 2px 0 #8d5e31;
        transition: transform 0.12s cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      .sumo-emoji-btn:hover { transform: translateY(-1px); }
      .sumo-emoji-btn:active { transform: translateY(2px); box-shadow: 0 0.5px 0 #8d5e31; }
      .sumo-chat-quickbar.is-cooldown .sumo-emoji-btn,
      .sumo-chat-quickbar.is-cooldown .sumo-phrase-btn {
        opacity: 0.52;
        cursor: not-allowed;
        pointer-events: none;
      }

      .sumo-chat-form {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 7px;
        flex-shrink: 0;
        background: #ebd3ab;
        border-top: 2px solid #cca26c;
      }
      .sumo-chat-input {
        flex: 1;
        min-width: 0;
        min-height: 38px;
        background: #fffdf8;
        border: 2px solid #b68c5c;
        border-radius: 10px;
        color: #3b2010;
        padding: 6px 10px;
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
        min-height: 38px;
        background: linear-gradient(180deg, #fff546 0%, #ffb703 48%, #ff6b00 100%);
        color: #ffffff;
        text-shadow: 0 1.5px 0 #5a1214;
        border: 2px solid #5a1214;
        border-radius: 999px;
        padding: 6px 14px;
        font-family: var(--font-display, 'Lilita One', 'Fredoka', Arial, sans-serif);
        font-size: 13px;
        font-weight: 400;
        letter-spacing: 0.02em;
        cursor: pointer;
        box-shadow: 0 2.5px 0 #7b1416;
        flex-shrink: 0;
      }
      .sumo-chat-send:active { transform: translateY(2px); box-shadow: 0 0.5px 0 #7b1416; }

      /* When virtual keyboard is open, hide secondary bars inside drawer so latest messages + input stay above keyboard */
      .sumo-chat-drawer.is-kb-open .sumo-chat-quickbar {
        display: none !important;
      }
      .sumo-chat-drawer.is-kb-open .sumo-chat-head {
        padding: 2px 8px;
        font-size: 11.5px;
      }
      .sumo-chat-drawer.is-kb-open .sumo-chat-close {
        height: 28px;
        min-width: 30px;
        font-size: 13px;
      }
      .sumo-chat-drawer.is-kb-open .sumo-chat-messages {
        min-height: 44px;
        padding: 4px 8px;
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
        padding: 6px 13px;
        border-radius: 999px;
        background: linear-gradient(180deg, #fffdf5 0%, #f9ecd0 100%);
        border: 3px solid #32c27b;
        color: #3b2010;
        font-family: var(--font-body, 'Fredoka', Arial, sans-serif);
        font-size: 12.5px;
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
        0% { opacity: 0; transform: translateY(14px) scale(0.88); }
        12% { opacity: 1; transform: translateY(0px) scale(1); }
        75% { opacity: 0.96; transform: translateY(-65px) scale(1); }
        100% { opacity: 0; transform: translateY(-105px) scale(0.95); }
      }
      @media (max-height: 539px) and (orientation: landscape) {
        .sumo-float-layer {
          top: 44px;
          left: 50%;
          right: auto;
          bottom: auto;
          transform: translateX(-50%);
          flex-direction: column;
          align-items: center;
        }
        @keyframes sumoFloatUp {
          0% { opacity: 0; transform: translateY(8px) scale(0.88); }
          14% { opacity: 1; transform: translateY(0px) scale(1); }
          78% { opacity: 0.96; transform: translateY(10px) scale(1); }
          100% { opacity: 0; transform: translateY(20px) scale(0.95); }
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

    while (layer.children.length > 5) {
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

  function isElementVisible(el) {
    if (!el || el.classList && el.classList.contains('hidden')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function computeSafeDrawerBounds(inputEl) {
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvW = vv ? vv.width : (window.innerWidth || document.documentElement.clientWidth || 360);
    const vvH = vv ? vv.height : (window.innerHeight || document.documentElement.clientHeight || 640);
    const fullH = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0, vvH);

    const kbOpen = Boolean(
      (document.activeElement && document.activeElement === inputEl) ||
      (vv && fullH > 0 && vv.height < fullH * 0.78 && document.activeElement && document.activeElement.tagName === 'INPUT')
    );

    let minLeft = vvLeft + 8;
    let maxRight = vvLeft + vvW - 8;
    let minTop = vvTop + 8;
    let maxBottom = vvTop + vvH - 8;

    // Respect top scoreboard strip if visible
    const topStrip = document.querySelector('#gameScreen:not(.hidden) .game-top-bar, #playScreen:not(.hidden) .ctrl-top-strip');
    if (isElementVisible(topStrip)) {
      const tr = topStrip.getBoundingClientRect();
      if (tr.bottom > 0 && tr.bottom < vvTop + vvH * 0.45) {
        minTop = Math.max(minTop, tr.bottom + 4);
      }
    }

    // In match screen, avoid covering PUSH buttons on left, right, or bottom!
    const leftPushCol = document.querySelector('#gameScreen:not(.hidden) .ls-side-left, #playScreen:not(.hidden) .ctrl-left-col');
    if (isElementVisible(leftPushCol)) {
      const lr = leftPushCol.getBoundingClientRect();
      if (lr.right > 0 && lr.width < vvW * 0.4 && lr.height > vvH * 0.3) {
        minLeft = Math.max(minLeft, lr.right + 8);
      }
    }

    const rightPushCol = document.querySelector('#gameScreen:not(.hidden) .ls-side-right, #playScreen:not(.hidden) .ctrl-bottom-dock');
    if (isElementVisible(rightPushCol)) {
      const rr = rightPushCol.getBoundingClientRect();
      if (rr.left > vvW * 0.5 && rr.width < vvW * 0.45 && rr.height > vvH * 0.3) {
        // Landscape 3-column right PUSH column
        maxRight = Math.min(maxRight, rr.left - 8);
      } else if (!kbOpen && rr.top > vvH * 0.45 && rr.width > vvW * 0.55) {
        // Portrait bottom dock containing PUSH
        maxBottom = Math.min(maxBottom, rr.top - 8);
      }
    }

    const portraitBottomBar = document.querySelector('#gameScreen:not(.hidden) .game-bottom-bar');
    if (!kbOpen && isElementVisible(portraitBottomBar)) {
      const br = portraitBottomBar.getBoundingClientRect();
      if (br.top > vvH * 0.4 && br.width > vvW * 0.55) {
        maxBottom = Math.min(maxBottom, br.top - 8);
      }
    }

    const availW = Math.max(190, Math.floor(maxRight - minLeft));
    const width = Math.min(340, availW);
    const left = Math.max(minLeft, Math.floor(maxRight - width));
    const availH = Math.max(112, Math.floor(maxBottom - minTop));
    const height = kbOpen ? availH : Math.min(330, availH);
    const top = Math.max(minTop, Math.floor(maxBottom - height));

    return { left, top, width, height, kbOpen };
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
          <span>Room Chat</span>
          <button type="button" class="sumo-chat-close" aria-label="Close chat">✕</button>
        </div>
      ` : ''}
      <div class="sumo-chat-messages">
        <div class="sumo-chat-empty">No messages yet. Say hi or tap an emoji!</div>
      </div>
      <div class="sumo-chat-quickbar">
        <div class="sumo-phrase-row"></div>
        <div class="sumo-emoji-row"></div>
      </div>
      <form class="sumo-chat-form">
        <input type="text" class="sumo-chat-input" maxlength="300" placeholder="Type message…" autocomplete="off" />
        <button type="submit" class="sumo-chat-send">Send</button>
      </form>
    `;

    const messagesEl = box.querySelector('.sumo-chat-messages');
    const quickBar = box.querySelector('.sumo-chat-quickbar');
    const phraseRow = box.querySelector('.sumo-phrase-row');
    const emojiRow = box.querySelector('.sumo-emoji-row');
    const formEl = box.querySelector('.sumo-chat-form');
    const inputEl = box.querySelector('.sumo-chat-input');
    const closeBtn = box.querySelector('.sumo-chat-close');

    QUICK_PHRASES.forEach((phrase) => {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.tabIndex = -1;
      pBtn.className = 'sumo-phrase-btn';
      pBtn.textContent = phrase;
      pBtn.dataset.phrase = phrase;
      phraseRow.appendChild(pBtn);
    });

    EMOJIS.forEach((em) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'sumo-emoji-btn';
      b.textContent = em;
      b.dataset.emoji = em;
      emojiRow.appendChild(b);
    });

    if (!quickBar.dataset.quickBound) {
      quickBar.dataset.quickBound = '1';
      quickBar.addEventListener('click', (e) => {
        const phraseBtn = e.target && e.target.closest ? e.target.closest('.sumo-phrase-btn') : null;
        if (phraseBtn) {
          e.preventDefault();
          e.stopPropagation();
          handleEmojiClick({ emoji: phraseBtn.dataset.phrase || phraseBtn.textContent, emojiTray: quickBar, onSend });
          return;
        }
        const emojiBtn = e.target && e.target.closest ? e.target.closest('.sumo-emoji-btn') : null;
        if (emojiBtn) {
          e.preventDefault();
          e.stopPropagation();
          handleEmojiClick({ emoji: emojiBtn.dataset.emoji || emojiBtn.textContent, emojiTray: quickBar, onSend });
        }
      });
    }

    function positionDrawer() {
      if (mode !== 'drawer' || !isOpen) return;
      const bounds = computeSafeDrawerBounds(inputEl);
      box.classList.toggle('is-kb-open', bounds.kbOpen);
      box.style.left = Math.round(bounds.left) + 'px';
      box.style.top = Math.round(bounds.top) + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      box.style.width = Math.round(bounds.width) + 'px';
      box.style.height = Math.round(bounds.height) + 'px';
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function toggleDrawer(force) {
      if (mode !== 'drawer') return;
      isOpen = typeof force === 'boolean' ? force : !isOpen;
      box.classList.toggle('hidden', !isOpen);
      if (isOpen) {
        unread = 0;
        updateBadge();
        positionDrawer();
        requestAnimationFrame(() => {
          positionDrawer();
          messagesEl.scrollTop = messagesEl.scrollHeight;
        });
      } else {
        box.classList.remove('is-kb-open');
        if (document.activeElement === inputEl) {
          try { inputEl.blur(); } catch {}
        }
      }
    }

    if (mode === 'drawer') {
      const onVvChange = () => {
        if (!isOpen) return;
        positionDrawer();
      };
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', onVvChange, { passive: true });
        window.visualViewport.addEventListener('scroll', onVvChange, { passive: true });
      }
      window.addEventListener('resize', onVvChange, { passive: true });
      window.addEventListener('orientationchange', () => setTimeout(onVvChange, 120), { passive: true });
      inputEl.addEventListener('focus', () => {
        positionDrawer();
        setTimeout(positionDrawer, 140);
      });
      inputEl.addEventListener('blur', () => {
        setTimeout(positionDrawer, 120);
      });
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
            try { inputEl.blur(); } catch {}
            if (mode === 'drawer') {
              setTimeout(positionDrawer, 80);
            }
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
        if (enableFloating && !skipFloat) {
          spawnFloatingBubble(msg);
        }
      }
    }

    function clearMessages() {
      seenIds.clear();
      messagesEl.innerHTML = '<div class="sumo-chat-empty">No messages yet. Say hi or tap an emoji!</div>';
      unread = 0;
      updateBadge();
    }

    const api = {
      appendMessage,
      clearMessages,
      toggle: toggleDrawer,
      isOpen: () => isOpen,
      reposition: positionDrawer,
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
    QUICK_PHRASES,
    createChatWidget,
    handleEmojiClick,
    spawnFloatingBubble
  };
})(window);
