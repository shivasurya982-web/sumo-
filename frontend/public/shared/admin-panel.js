/**
 * Dynamically loaded Admin Console UI mounted inside social.html ONLY when the server
 * confirms an active short-lived admin session (scope: 'admin', 15m expiry).
 */
(function (global) {
  'use strict';

  const TOKEN_KEY = 'sumo_admin_jwt';
  const EXP_KEY = 'sumo_admin_exp';

  let currentPage = 1;
  let totalPages = 1;
  let userLoadSeq = 0;
  let searchDebounce = null;
  let timerInterval = null;
  let overviewInterval = null;
  let overviewInFlight = false;
  let visHandler = null;
  let mountContainer = null;
  let expireCallback = null;
  let pendingDeleteUser = null;

  function injectStyles() {
    if (document.getElementById('sumoAdminPanelStyle')) return;
    const st = document.createElement('style');
    st.id = 'sumoAdminPanelStyle';
    st.textContent = `
      .adm-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 18px; align-items: stretch; }
      .adm-kpi-card { padding: 14px 16px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; }
      .adm-kpi-label { font-family: var(--font-title); font-size: 13px; font-weight: 400; text-transform: uppercase; color: var(--mint-dark); letter-spacing: 0.04em; line-height: 1.25; }
      .adm-kpi-val { font-family: var(--font-display); font-size: clamp(24px, 3vw, 30px); font-weight: 400; color: var(--text-dark); line-height: 1.1; margin: 0; }
      .adm-overview-err { margin: -8px 0 14px; padding: 8px 12px; border-radius: 10px; background: #fee2e2; border: 2px solid #ef4444; color: #991b1b; font-size: 12.5px; font-weight: 700; }
      .adm-help-txt { font-family: var(--font-body); font-size: 12px; font-weight: 600; color: var(--text-muted); line-height: 1.4; margin-top: 4px; }
      .adm-panel-card { padding: 18px; margin-bottom: 18px; }
      .adm-toolbar { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; align-items: stretch; }
      .adm-toolbar input { flex: 1 1 200px; min-width: 0; min-height: 44px; padding: 9px 13px; border-radius: 12px; border: 2.5px solid #b68c5c; background: #fffdf8; color: var(--text-dark); font-family: var(--font-body); font-weight: 700; font-size: 14px; }
      .adm-toolbar select { flex: 0 1 170px; min-width: 0; min-height: 44px; padding: 9px 12px; border-radius: 12px; border: 2.5px solid #b68c5c; background: #fffdf8; color: var(--text-dark); font-family: var(--font-body); font-weight: 700; font-size: 13.5px; }
      .adm-table-wrap { overflow-x: auto; border-radius: 14px; border: 2px solid #cfab77; background: #fffdf7; }
      .adm-table-wrap table { width: 100%; border-collapse: collapse; min-width: 860px; font-family: var(--font-body); font-size: 13px; }
      .adm-table-wrap th, .adm-table-wrap td { padding: 9px 10px; text-align: left; border-bottom: 1px solid #ead8b8; vertical-align: middle; }
      .adm-table-wrap th { background: #f3e2c2; font-family: var(--font-body); font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text-dark); }
      .adm-user-row { cursor: pointer; transition: background-color 0.12s ease; }
      .adm-user-row:hover td { background: #fff4da; }
      .adm-detail-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin: 12px 0; }
      .adm-detail-cell { background: #fff8e7; border: 1.5px solid #e2c595; border-radius: 10px; padding: 8px 10px; font-size: 12.5px; }
      .adm-detail-lbl { font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; }
      .adm-detail-val { font-weight: 700; color: var(--text-dark); margin-top: 2px; word-break: break-word; }
      .adm-badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; border: 1.5px solid transparent; white-space: nowrap; }
      .adm-b-online { background: #dcfce7; color: #166534; border-color: #22c55e; }
      .adm-b-playing { background: #fef3c7; color: #b45309; border-color: #f59e0b; }
      .adm-b-offline { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
      .adm-b-active { background: #e0f2fe; color: #075985; border-color: #38bdf8; }
      .adm-b-suspended { background: #fee2e2; color: #991b1b; border-color: #ef4444; }
      .adm-b-hint { background: #dcfce7; color: #166534; border-color: #22c55e; }
      .adm-b-nohint { background: #fef3c7; color: #92400e; border-color: #d49a3a; }
      .adm-actions-cell { display: flex; flex-wrap: wrap; gap: 6px; }
      .adm-pagination { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 12px; font-size: 13px; font-weight: 700; }
      .adm-log-list { display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow-y: auto; }
      .adm-log-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; background: #fff9eb; border: 1.5px solid #e2c595; border-radius: 10px; padding: 8px 11px; font-size: 12.5px; font-weight: 600; }
      .adm-modal-backdrop { position: fixed; inset: 0; z-index: 9800; background: rgba(24,12,4,0.72); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
      .adm-modal-card { width: min(440px, 100%); padding: 20px; max-height: 90dvh; overflow-y: auto; overscroll-behavior: contain; }
      .adm-mono-box { font-family: var(--font-mono); font-size: 12px; word-break: break-all; background: #fff; border: 2px solid #cfa870; border-radius: 10px; padding: 10px; margin: 10px 0; }
      @media (max-width: 760px) {
        .adm-panel-card { padding: 14px 12px; }
        .adm-toolbar input, .adm-toolbar select, .adm-toolbar button { flex: 1 1 100%; width: 100%; }
        .adm-table-wrap { overflow-x: visible; border: none; background: transparent; }
        .adm-table-wrap table, .adm-table-wrap tbody { display: block; width: 100%; min-width: 0; }
        .adm-table-wrap thead { display: none; }
        .adm-table-wrap tr.adm-user-row {
          display: flex; flex-direction: column; gap: 4px;
          background: linear-gradient(180deg, #fffdf5 0%, #f7e9cd 100%);
          border: 2.5px solid #32c27b; outline: 2px solid #0f5d39;
          border-radius: 16px; padding: 12px; margin-bottom: 12px;
          box-shadow: 0 4px 0 #16804c, 0 8px 16px rgba(34, 15, 4, 0.22);
        }
        .adm-table-wrap tr.adm-empty-row,
        .adm-table-wrap tr.adm-empty-row td { display: block; width: 100%; border: none; text-align: center; }
        .adm-table-wrap td {
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
          width: 100%; padding: 6px 0; border-bottom: 1px dashed #d4b07e; text-align: right;
          word-break: break-word;
        }
        .adm-table-wrap td::before {
          content: attr(data-label);
          font-size: 11px; font-weight: 700; text-transform: uppercase;
          color: var(--text-muted); text-align: left; flex-shrink: 0;
        }
        .adm-table-wrap td.adm-td-player { padding-top: 2px; border-bottom: 2px dashed #c8a26a; }
        .adm-table-wrap td.adm-td-actions {
          display: block; padding-top: 8px; padding-bottom: 0; border-bottom: none; text-align: left;
        }
        .adm-table-wrap td.adm-td-actions::before { display: block; margin-bottom: 6px; }
        .adm-actions-cell { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
        .adm-actions-cell button { width: 100%; }
      }
      @media (max-width: 480px) {
        .adm-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
        .adm-kpi-card { padding: 11px 12px; }
        .adm-detail-grid { grid-template-columns: 1fr; }
      }
      @media (orientation: landscape) and (max-height: 540px),
             (orientation: landscape) and (max-width: 899px) {
        .adm-kpi-grid { grid-template-columns: repeat(6, minmax(84px, 1fr)); gap: 8px; margin-bottom: 12px; }
        .adm-kpi-card { padding: 9px 10px; }
        .adm-kpi-label { font-size: 11px; }
        .adm-kpi-val { font-size: 22px; }
        .adm-toolbar input { flex: 1 1 200px; min-height: 40px; }
        .adm-toolbar select { flex: 0 0 140px; width: auto; min-height: 40px; }
        .adm-toolbar button { flex: 0 0 auto; width: auto; min-height: 40px; }
        .adm-modal-card { width: min(560px, 94vw); max-height: calc(100dvh - 16px); padding: 14px 16px; }
        .adm-detail-grid { grid-template-columns: repeat(2, 1fr); }
      }
      @media (orientation: landscape) and (max-width: 760px) {
        .adm-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .adm-table-wrap tbody {
          display: grid !important;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          align-items: start;
        }
        .adm-table-wrap tr.adm-empty-row { grid-column: 1 / -1; }
        .adm-table-wrap tr.adm-user-row { margin-bottom: 0; }
      }
    `;
    document.head.appendChild(st);
  }

  function getToken() {
    try {
      const tok = sessionStorage.getItem(TOKEN_KEY) || '';
      const exp = Number(sessionStorage.getItem(EXP_KEY) || 0);
      if (!tok || (exp && Date.now() >= exp)) {
        clearSession();
        return '';
      }
      return tok;
    } catch {
      return '';
    }
  }

  function setSession(token, expiresInSec) {
    try {
      const expVal = String(Date.now() + (Number(expiresInSec) || 900) * 1000);
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(EXP_KEY, expVal);
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EXP_KEY);
    } catch {}
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(EXP_KEY);
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EXP_KEY);
    } catch {}
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtDate(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  async function adminFetch(url, options = {}) {
    const resolved = (global.SumoConfig && typeof global.SumoConfig.apiUrl === 'function')
      ? global.SumoConfig.apiUrl(url)
      : url;
    const tok = getToken();
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const res = await fetch(resolved, { ...options, headers });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      if ((res.status === 404 || res.status === 401) && tok) {
        clearSession();
        if (typeof expireCallback === 'function') expireCallback('Admin session expired. Sign in again to access Admin Console.');
      }
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function buildMarkup() {
    return `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <div>
          <span class="adm-badge adm-b-online" id="admTimerBadge">Admin Session: 15m 00s</span>
          <div class="adm-help-txt" id="admSessionHelp" style="display:inline-block;background:rgba(255,250,236,0.92);border:1.5px solid #cfa870;border-radius:8px;padding:3px 9px;color:var(--text-dark);margin-top:5px;">Locks Admin Console 15m after login (fixed window; closing the tab clears the session).</div>
        </div>
        <button id="admRefreshBtn" type="button" class="btn btn-ghost btn-sm">Refresh Admin Data</button>
      </div>

      <div class="adm-kpi-grid">
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">Total Users</div><div class="adm-kpi-val" id="admKpiTotal">&mdash;</div></div>
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">Online Now</div><div class="adm-kpi-val" id="admKpiOnline">&mdash;</div></div>
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">Playing Now</div><div class="adm-kpi-val" id="admKpiPlaying">&mdash;</div></div>
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">New Users Today</div><div class="adm-kpi-val" id="admKpiNew">&mdash;</div></div>
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">Matches Played</div><div class="adm-kpi-val" id="admKpiMatches">&mdash;</div></div>
        <div class="tactile-panel adm-kpi-card"><div class="adm-kpi-label">App Installs</div><div class="adm-kpi-val" id="admKpiInstalls">&mdash;</div></div>
      </div>
      <div id="admOverviewErr" class="adm-overview-err hidden" role="alert"></div>

      <div class="tactile-panel adm-panel-card">
        <div class="card-head">
          <span class="card-title">Users Directory</span>
          <span id="admUserCount" style="font-size:12.5px;font-weight:800;color:var(--text-muted);">0 users</span>
        </div>
        <form id="admSearchForm" class="adm-toolbar">
          <input id="admSearchInput" type="text" placeholder="Type any letters to search name, email, or ID… (click row for details)">
          <select id="admFilterSelect" aria-label="Filter users">
            <option value="all">All Users</option>
            <option value="online">Online Now</option>
            <option value="playing">Playing Now</option>
            <option value="active">Active Status</option>
            <option value="suspended">Suspended</option>
            <option value="with_hint">Hint Set</option>
            <option value="no_hint">No Hint</option>
          </select>
          <button type="submit" class="btn btn-green btn-sm">Apply</button>
        </form>
        <div class="adm-help-txt" id="admResetLinkHelp" style="margin:-4px 0 10px;">
          <strong>Reset Link:</strong> Issues a 15m single-use <code>/social?resetToken=…</code> link (active users only; prior unused links expire or clear when one is used). Click any row for full player details.
        </div>
        <div class="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Player</th><th>Email</th><th>Joined / Seen / Played</th><th>Live</th><th>Record</th><th>Status</th><th>Hint</th><th>Actions</th>
              </tr>
            </thead>
            <tbody id="admUsersBody"><tr class="adm-empty-row"><td colspan="8" style="text-align:center;color:var(--text-muted);font-weight:700;padding:18px;">Loading users…</td></tr></tbody>
          </table>
        </div>
        <div class="adm-pagination">
          <button id="admPrevBtn" type="button" class="btn btn-ghost btn-sm">&larr; Prev</button>
          <span id="admPageText">Page 1 of 1</span>
          <button id="admNextBtn" type="button" class="btn btn-ghost btn-sm">Next &rarr;</button>
        </div>
      </div>

      <div class="tactile-panel adm-panel-card">
        <div class="card-head">
          <span class="card-title">Recent Admin Action Log</span>
          <button id="admClearLogsBtn" type="button" class="btn btn-danger btn-sm">Clear All</button>
        </div>
        <div id="admLogsList" class="adm-log-list">
          <div style="font-size:12.5px; font-weight:700; color:var(--text-muted);">Loading admin logs…</div>
        </div>
      </div>

      <div id="admUserDetailModal" class="adm-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="tactile-panel tactile-pop-in adm-modal-card" style="width:min(520px,100%);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:10px;border-bottom:2px dashed #d4b07e;">
            <div>
              <div id="admDetailName" style="font-family:var(--font-display);font-size:21px;font-weight:400;">—</div>
              <div id="admDetailId" style="font-size:12px;font-weight:700;color:var(--text-muted);">—</div>
            </div>
            <button id="admCloseDetailBtn" type="button" class="btn btn-danger btn-sm">&times;</button>
          </div>
          <div id="admDetailBody" class="adm-detail-grid"></div>
          <div id="admDetailActions" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;padding-top:8px;border-top:2px dashed #d4b07e;"></div>
        </div>
      </div>

      <div id="admResetModal" class="adm-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="tactile-panel tactile-pop-in adm-modal-card">
          <div style="font-family:var(--font-title);font-size:19px;font-weight:400;letter-spacing:0.03em;margin-bottom:6px;">One-Time Password Reset Link</div>
          <div id="admResetNote" style="font-size:13px;font-weight:600;color:var(--text-muted);">Share this single-use expiring link:</div>
          <div id="admResetBox" class="adm-mono-box"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            <button id="admCopyResetBtn" type="button" class="btn btn-green btn-sm">Copy Link</button>
            <button id="admCloseResetBtn" type="button" class="btn btn-ghost btn-sm">Close</button>
          </div>
        </div>
      </div>

      <div id="admDeleteModal" class="adm-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="tactile-panel tactile-pop-in adm-modal-card">
          <div style="font-family:var(--font-title);font-size:19px;font-weight:400;letter-spacing:0.03em;color:#b91c1c;margin-bottom:8px;">Delete User Account</div>
          <div style="font-size:13px;font-weight:600;color:var(--text-muted);margin-bottom:10px;line-height:1.45;">
            Type <strong id="admDelTargetName" style="color:var(--text-dark);">—</strong> to permanently delete this user:
          </div>
          <input id="admDelInput" type="text" autocomplete="off" placeholder="Type exact username" style="width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:2.5px solid #b68c5c;background:#fffdf8;font-family:var(--font-body);font-weight:700;margin-bottom:10px;">
          <div id="admDelErr" style="font-size:12.5px;font-weight:800;color:#b91c1c;min-height:16px;margin-bottom:8px;"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button id="admCancelDelBtn" type="button" class="btn btn-ghost btn-sm">Cancel</button>
            <button id="admConfirmDelBtn" type="button" class="btn btn-danger btn-sm" disabled>Delete Permanently</button>
          </div>
        </div>
      </div>
    `;
  }

  function updateTimerBadge() {
    const el = document.getElementById('admTimerBadge');
    if (!el) return;
    const exp = Number(sessionStorage.getItem(EXP_KEY) || 0);
    const remMs = exp - Date.now();
    if (!getToken() || remMs <= 0) {
      clearSession();
      clearInterval(timerInterval);
      clearInterval(overviewInterval);
      overviewInterval = null;
      if (typeof expireCallback === 'function') expireCallback('Admin session expired. Sign in again to access Admin Console.');
      return;
    }
    const mins = Math.floor(remMs / 60000);
    const secs = Math.floor((remMs % 60000) / 1000);
    el.textContent = `Admin Session: ${mins}m ${String(secs).padStart(2, '0')}s`;
  }

  function setKpiFallback() {
    ['admKpiTotal', 'admKpiOnline', 'admKpiPlaying', 'admKpiNew', 'admKpiMatches', 'admKpiInstalls'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });
  }

  async function loadOverview() {
    if (overviewInFlight || !getToken()) return;
    overviewInFlight = true;
    const errEl = document.getElementById('admOverviewErr');
    try {
      const d = await adminFetch('/api/admin/overview');
      const setVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (v === null || v === undefined || Number.isNaN(Number(v))) ? '—' : String(v);
      };
      setVal('admKpiTotal', d.totalUsers);
      setVal('admKpiOnline', d.onlineNow);
      setVal('admKpiPlaying', d.playingNow);
      setVal('admKpiNew', d.newUsersToday);
      setVal('admKpiMatches', d.matchesPlayed);
      setVal('admKpiInstalls', d.appInstalls !== undefined ? d.appInstalls : d.estimatedAppInstalls);
      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    } catch (err) {
      setKpiFallback();
      if (errEl) {
        errEl.textContent = err && err.message ? `Could not load statistics: ${err.message}` : 'Could not load statistics.';
        errEl.classList.remove('hidden');
      }
    } finally {
      overviewInFlight = false;
    }
  }

  async function openUserDetailModal(userId) {
    try {
      const data = await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}`);
      const u = data.user;
      if (!u) return;
      document.getElementById('admDetailName').textContent = u.username + (u.isMainAdmin ? ' (ADMIN)' : '');
      document.getElementById('admDetailId').textContent = `${u.playerId} • ${u.email}`;
      document.getElementById('admDetailBody').innerHTML = `
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Live Status</div><div class="adm-detail-val">${u.playing ? 'Playing Now' : (u.online ? 'Online' : 'Offline')}</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Account Status</div><div class="adm-detail-val">${u.status === 'suspended' ? 'Suspended' : 'Active'}</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Matches</div><div class="adm-detail-val">${u.gamesPlayed} Games (${u.gamesWon} Wins / ${u.gamesLost} Losses)</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Win Rate</div><div class="adm-detail-val">${u.winPercentage}% (${u.friendsCount} Friends)</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Recovery Hint</div><div class="adm-detail-val">${u.hasHint ? 'Hint Set' : 'No Hint'}</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Joined</div><div class="adm-detail-val">${escapeHtml(fmtDate(u.joinedAt))}</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Last Seen</div><div class="adm-detail-val">${escapeHtml(fmtDate(u.lastSeen))}</div></div>
        <div class="adm-detail-cell"><div class="adm-detail-lbl">Last Played</div><div class="adm-detail-val">${escapeHtml(fmtDate(u.lastPlayedAt))}</div></div>
      `;
      const actEl = document.getElementById('admDetailActions');
      actEl.innerHTML = '';

      const closeDetail = () => document.getElementById('admUserDetailModal').classList.add('hidden');
      const rBtn = document.createElement('button');
      rBtn.type = 'button'; rBtn.className = 'btn btn-ghost btn-sm'; rBtn.textContent = 'Reset Link';
      rBtn.disabled = u.status === 'suspended';
      rBtn.addEventListener('click', async () => {
        const r = await adminFetch(`/api/admin/users/${encodeURIComponent(u.id)}/reset-link`, { method: 'POST' });
        closeDetail();
        document.getElementById('admResetNote').textContent = `One-time reset link for ${u.username} (expires ${fmtDate(r.expiresAt)}):`;
        document.getElementById('admResetBox').textContent = location.origin + r.resetPath;
        document.getElementById('admResetModal').classList.remove('hidden');
        loadLogs();
      });
      actEl.appendChild(rBtn);

      if (!u.isMainAdmin) {
        const sBtn = document.createElement('button');
        sBtn.type = 'button';
        sBtn.className = u.status === 'suspended' ? 'btn btn-green btn-sm' : 'btn btn-danger btn-sm';
        sBtn.textContent = u.status === 'suspended' ? 'Unsuspend' : 'Suspend';
        sBtn.addEventListener('click', async () => {
          const act = u.status === 'suspended' ? 'unsuspend' : 'suspend';
          const ok = global.SumoAuth && SumoAuth.confirmDialog
            ? await SumoAuth.confirmDialog({ title: `${act === 'suspend' ? 'Suspend' : 'Unsuspend'} ${u.username}?`, message: act === 'suspend' ? 'Immediately signs out the user and blocks login/play.' : 'Restores account access.', confirmLabel: act === 'suspend' ? 'Suspend' : 'Unsuspend' })
            : true;
          if (!ok) return;
          await adminFetch(`/api/admin/users/${encodeURIComponent(u.id)}/${act}`, { method: 'POST' });
          closeDetail();
          refresh();
        });
        actEl.appendChild(sBtn);

        const dBtn = document.createElement('button');
        dBtn.type = 'button'; dBtn.className = 'btn btn-danger btn-sm'; dBtn.textContent = 'Delete';
        dBtn.addEventListener('click', () => {
          closeDetail();
          pendingDeleteUser = u;
          document.getElementById('admDelTargetName').textContent = u.username;
          document.getElementById('admDelInput').value = '';
          document.getElementById('admDelErr').textContent = '';
          document.getElementById('admConfirmDelBtn').disabled = true;
          document.getElementById('admDeleteModal').classList.remove('hidden');
        });
        actEl.appendChild(dBtn);
      }

      document.getElementById('admUserDetailModal').classList.remove('hidden');
    } catch {}
  }

  async function loadUsers() {
    const seq = ++userLoadSeq;
    const search = document.getElementById('admSearchInput').value.trim();
    const filter = document.getElementById('admFilterSelect').value;
    const qs = new URLSearchParams({ search, filter, page: String(currentPage), limit: '10' });
    const d = await adminFetch(`/api/admin/users?${qs.toString()}`);
    if (seq !== userLoadSeq) return;

    totalPages = d.totalPages || 1;
    document.getElementById('admPageText').textContent = `Page ${d.page} of ${totalPages}`;
    document.getElementById('admUserCount').textContent = `${d.total} user(s)`;
    document.getElementById('admPrevBtn').disabled = d.page <= 1;
    document.getElementById('admNextBtn').disabled = d.page >= totalPages;

    const tbody = document.getElementById('admUsersBody');
    tbody.innerHTML = '';
    if (!d.users.length) {
      tbody.innerHTML = '<tr class="adm-empty-row"><td colspan="8" style="text-align:center;color:var(--text-muted);font-weight:700;padding:18px;">No matching users found.</td></tr>';
      return;
    }

    d.users.forEach((u) => {
      const tr = document.createElement('tr');
      tr.className = 'adm-user-row';
      tr.title = 'Click to view full player details';
      tr.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('button')) return;
        openUserDetailModal(u.id);
      });

      const liveBadge = u.playing
        ? '<span class="adm-badge adm-b-playing">Playing</span>'
        : (u.online ? '<span class="adm-badge adm-b-online">Online</span>' : '<span class="adm-badge adm-b-offline">Offline</span>');
      const statusBadge = u.status === 'suspended'
        ? '<span class="adm-badge adm-b-suspended">Suspended</span>'
        : '<span class="adm-badge adm-b-active">Active</span>';
      const hintBadge = u.hasHint
        ? '<span class="adm-badge adm-b-hint">Hint Set</span>'
        : '<span class="adm-badge adm-b-nohint">No Hint</span>';

      tr.innerHTML = `
        <td class="adm-td-player" data-label="Player">
          <div>
            <div style="font-family:var(--font-display);font-size:15px;font-weight:400;text-decoration:underline;text-decoration-style:dotted;">${escapeHtml(u.username)} ${u.isMainAdmin ? '<span class="adm-badge adm-b-online">ADMIN</span>' : ''}</div>
            <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(u.playerId)}</div>
          </div>
        </td>
        <td data-label="Email" style="font-weight:600;">${escapeHtml(u.email)}</td>
        <td data-label="Activity" style="font-size:11.5px;">
          <div>J: ${escapeHtml(fmtDate(u.joinedAt))}</div>
          <div>S: ${escapeHtml(fmtDate(u.lastSeen))}</div>
          <div>P: ${escapeHtml(fmtDate(u.lastPlayedAt))}</div>
        </td>
        <td data-label="Live">${liveBadge}</td>
        <td data-label="Record" style="font-weight:700;">${u.gamesPlayed}G / ${u.gamesWon}W / ${u.gamesLost}L</td>
        <td data-label="Status">${statusBadge}</td>
        <td data-label="Hint">${hintBadge}</td>
        <td class="adm-td-actions" data-label="Actions"><div class="adm-actions-cell"></div></td>
      `;

      const actions = tr.querySelector('.adm-actions-cell');
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-ghost btn-sm';
      resetBtn.textContent = 'Reset Link';
      resetBtn.disabled = u.status === 'suspended';
      resetBtn.addEventListener('click', () => {
        if (!global.SumoAuth || !SumoAuth.withButtonLock) return;
        SumoAuth.withButtonLock(resetBtn, 'Creating…', async () => {
          const r = await adminFetch(`/api/admin/users/${encodeURIComponent(u.id)}/reset-link`, { method: 'POST' });
          document.getElementById('admResetNote').textContent = `One-time reset link for ${u.username} (expires ${fmtDate(r.expiresAt)}):`;
          document.getElementById('admResetBox').textContent = location.origin + r.resetPath;
          document.getElementById('admResetModal').classList.remove('hidden');
          loadLogs();
        });
      });
      actions.appendChild(resetBtn);

      const clearHintBtn = document.createElement('button');
      clearHintBtn.type = 'button';
      clearHintBtn.className = 'btn btn-ghost btn-sm';
      clearHintBtn.textContent = 'Clear Hint';
      clearHintBtn.disabled = !u.hasHint;
      clearHintBtn.addEventListener('click', async () => {
        const ok = global.SumoAuth && SumoAuth.confirmDialog
          ? await SumoAuth.confirmDialog({ title: 'Clear Recovery Hint?', message: `Clear secret hint for ${u.username}?`, confirmLabel: 'Clear Hint' })
          : true;
        if (!ok) return;
        await adminFetch(`/api/admin/users/${encodeURIComponent(u.id)}/clear-hint`, { method: 'POST' });
        refresh();
      });
      actions.appendChild(clearHintBtn);

      if (!u.isMainAdmin) {
        const suspBtn = document.createElement('button');
        suspBtn.type = 'button';
        suspBtn.className = u.status === 'suspended' ? 'btn btn-green btn-sm' : 'btn btn-danger btn-sm';
        suspBtn.textContent = u.status === 'suspended' ? 'Unsuspend' : 'Suspend';
        suspBtn.addEventListener('click', async () => {
          const act = u.status === 'suspended' ? 'unsuspend' : 'suspend';
          const ok = global.SumoAuth && SumoAuth.confirmDialog
            ? await SumoAuth.confirmDialog({
                title: `${act === 'suspend' ? 'Suspend' : 'Unsuspend'} ${u.username}?`,
                message: act === 'suspend' ? 'Immediately signs out the user and blocks login/play.' : 'Restores account access.',
                confirmLabel: act === 'suspend' ? 'Suspend' : 'Unsuspend'
              })
            : true;
          if (!ok) return;
          await adminFetch(`/api/admin/users/${encodeURIComponent(u.id)}/${act}`, { method: 'POST' });
          refresh();
        });
        actions.appendChild(suspBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger btn-sm';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => {
          pendingDeleteUser = u;
          document.getElementById('admDelTargetName').textContent = u.username;
          document.getElementById('admDelInput').value = '';
          document.getElementById('admDelErr').textContent = '';
          document.getElementById('admConfirmDelBtn').disabled = true;
          document.getElementById('admDeleteModal').classList.remove('hidden');
        });
        actions.appendChild(delBtn);
      }

      tbody.appendChild(tr);
    });
  }

  async function loadLogs() {
    const d = await adminFetch('/api/admin/logs?limit=30');
    const list = document.getElementById('admLogsList');
    const clearBtn = document.getElementById('admClearLogsBtn');
    list.innerHTML = '';
    if (clearBtn) clearBtn.disabled = !d.logs.length;
    if (!d.logs.length) {
      list.innerHTML = '<div style="font-size:12.5px; font-weight:700; color:var(--text-muted);">No actions logged yet.</div>';
      return;
    }
    d.logs.forEach((l) => {
      const row = document.createElement('div');
      row.className = 'adm-log-row';
      const left = document.createElement('span');
      left.innerHTML = `<strong>${escapeHtml(l.action)}</strong> &bull; ${escapeHtml(l.targetUsername)} — ${escapeHtml(l.details)}`;
      const right = document.createElement('span');
      right.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
      const tm = document.createElement('span');
      tm.style.cssText = 'color:var(--text-muted);font-size:11.5px;';
      tm.textContent = fmtDate(l.createdAt);
      const delLogBtn = document.createElement('button');
      delLogBtn.type = 'button';
      delLogBtn.className = 'btn btn-danger btn-sm';
      delLogBtn.dataset.logDel = l.id;
      delLogBtn.textContent = 'Delete';
      delLogBtn.addEventListener('click', async () => {
        const ok = global.SumoAuth && SumoAuth.confirmDialog
          ? await SumoAuth.confirmDialog({
              title: 'Delete Log Entry?',
              message: 'Remove this log entry from history? This does not undo any action or change any user account.',
              confirmLabel: 'Delete'
            })
          : true;
        if (!ok) return;
        delLogBtn.disabled = true;
        try {
          await adminFetch(`/api/admin/logs/${encodeURIComponent(l.id)}`, { method: 'DELETE' });
          loadLogs();
        } catch {
          delLogBtn.disabled = false;
        }
      });
      right.appendChild(tm);
      right.appendChild(delLogBtn);
      row.appendChild(left);
      row.appendChild(right);
      list.appendChild(row);
    });
  }

  async function refresh() {
    if (!getToken()) return;
    await Promise.all([
      loadOverview().catch(() => {}),
      loadUsers().catch((err) => {
        const tbody = document.getElementById('admUsersBody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#b91c1c;font-weight:800;padding:18px;">${escapeHtml(err && err.message ? err.message : 'Could not load users.')}</td></tr>`;
        }
      }),
      loadLogs().catch((err) => {
        const list = document.getElementById('admLogsList');
        if (list) {
          list.innerHTML = `<div style="font-size:12.5px;font-weight:800;color:#b91c1c;">${escapeHtml(err && err.message ? err.message : 'Could not load logs.')}</div>`;
        }
      })
    ]);
  }

  async function mount(container, { onExpire } = {}) {
    if (!container || !getToken()) return false;
    injectStyles();
    mountContainer = container;
    expireCallback = onExpire || null;
    currentPage = 1;
    container.innerHTML = buildMarkup();

    document.getElementById('admRefreshBtn').addEventListener('click', refresh);
    document.getElementById('admSearchInput').addEventListener('input', () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        currentPage = 1;
        loadUsers();
      }, 300);
    });
    document.getElementById('admSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(searchDebounce);
      currentPage = 1;
      loadUsers();
    });
    document.getElementById('admFilterSelect').addEventListener('change', () => {
      currentPage = 1;
      loadUsers();
    });
    document.getElementById('admPrevBtn').addEventListener('click', () => {
      if (currentPage > 1) { currentPage--; loadUsers(); }
    });
    document.getElementById('admNextBtn').addEventListener('click', () => {
      if (currentPage < totalPages) { currentPage++; loadUsers(); }
    });
    document.getElementById('admClearLogsBtn').addEventListener('click', async () => {
      const ok = global.SumoAuth && SumoAuth.confirmDialog
        ? await SumoAuth.confirmDialog({
            title: 'Clear All Admin Logs?',
            message: 'Remove existing admin log entries? One entry recording when the log was cleared will remain. This does not undo any action or delete any user data.',
            confirmLabel: 'Clear All'
          })
        : true;
      if (!ok) return;
      await adminFetch('/api/admin/logs', { method: 'DELETE' });
      loadLogs();
    });
    document.getElementById('admCloseDetailBtn').addEventListener('click', () => {
      document.getElementById('admUserDetailModal').classList.add('hidden');
    });
    document.getElementById('admUserDetailModal').addEventListener('click', (e) => {
      if (e.target && e.target.id === 'admUserDetailModal') {
        document.getElementById('admUserDetailModal').classList.add('hidden');
      }
    });
    document.getElementById('admCopyResetBtn').addEventListener('click', () => {
      const txt = document.getElementById('admResetBox').textContent;
      if (navigator.clipboard && txt) navigator.clipboard.writeText(txt).catch(() => {});
      document.getElementById('admCopyResetBtn').textContent = 'Copied!';
      setTimeout(() => { document.getElementById('admCopyResetBtn').textContent = 'Copy Link'; }, 1500);
    });
    document.getElementById('admCloseResetBtn').addEventListener('click', () => {
      document.getElementById('admResetModal').classList.add('hidden');
    });

    const delInput = document.getElementById('admDelInput');
    const delBtn = document.getElementById('admConfirmDelBtn');
    delInput.addEventListener('input', () => {
      delBtn.disabled = !(pendingDeleteUser && delInput.value.trim() === pendingDeleteUser.username);
    });
    document.getElementById('admCancelDelBtn').addEventListener('click', () => {
      pendingDeleteUser = null;
      document.getElementById('admDeleteModal').classList.add('hidden');
    });
    delBtn.addEventListener('click', async () => {
      if (!pendingDeleteUser) return;
      delBtn.disabled = true;
      try {
        await adminFetch(`/api/admin/users/${encodeURIComponent(pendingDeleteUser.id)}`, {
          method: 'DELETE',
          body: JSON.stringify({ confirmUsername: delInput.value.trim() })
        });
        pendingDeleteUser = null;
        document.getElementById('admDeleteModal').classList.add('hidden');
        refresh();
      } catch (err) {
        document.getElementById('admDelErr').textContent = err.message || 'Delete failed.';
        delBtn.disabled = false;
      }
    });

    clearInterval(timerInterval);
    clearInterval(overviewInterval);
    if (visHandler) {
      document.removeEventListener('visibilitychange', visHandler);
      visHandler = null;
    }
    updateTimerBadge();
    timerInterval = setInterval(updateTimerBadge, 1000);
    overviewInterval = setInterval(() => {
      if (!document.hidden && mountContainer && mountContainer.offsetParent !== null && getToken()) {
        loadOverview();
      }
    }, 10000);
    visHandler = () => {
      if (!document.hidden && mountContainer && mountContainer.offsetParent !== null) {
        updateTimerBadge();
        if (getToken()) loadOverview();
      }
    };
    document.addEventListener('visibilitychange', visHandler);
    refresh();
    return true;
  }

  function unmount() {
    clearInterval(timerInterval);
    clearInterval(overviewInterval);
    overviewInterval = null;
    overviewInFlight = false;
    if (visHandler) {
      document.removeEventListener('visibilitychange', visHandler);
      visHandler = null;
    }
    clearTimeout(searchDebounce);
    if (mountContainer) mountContainer.innerHTML = '';
    pendingDeleteUser = null;
  }

  async function logoutAdmin() {
    const tok = getToken();
    if (tok) {
      try { await adminFetch('/api/admin/logout', { method: 'POST' }); } catch {}
    }
    clearSession();
    unmount();
  }

  global.SumoAdminUI = {
    getToken,
    setSession,
    clearSession,
    mount,
    unmount,
    logoutAdmin
  };
})(window);
