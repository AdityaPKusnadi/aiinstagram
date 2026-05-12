/**
 * Admin Dashboard — Client-side JavaScript
 *
 * Single-page app that manages all tabs: Overview, Conversations,
 * Leads, Prompts, Settings. Communicates with /api/admin/* endpoints.
 */

// ── State ────────────────────────────────────────────────────
let authHeader = '';
let currentTab = 'overview';
let currentConvId = null;
let leadsPage = 1;
let convPage = 1;
let refreshInterval = null;

const API = '/api/admin';

// ── Helpers ──────────────────────────────────────────────────
async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    headers: {
      'Authorization': authHeader,
      'Content-Type': 'application/json',
      ...opts.headers,
    },
    ...opts,
  });
  if (res.status === 401) {
    showLogin();
    throw new Error('Unauthorized');
  }
  return res;
}

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function escHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// ── Login ────────────────────────────────────────────────────
function showLogin() {
  show($('#login-screen'));
  hide($('#dashboard'));
  authHeader = '';
  localStorage.removeItem('ig_bot_auth');
  if (refreshInterval) clearInterval(refreshInterval);
}

function showDashboard() {
  hide($('#login-screen'));
  show($('#dashboard'));
  loadTab('overview');
  // Auto-refresh stats every 15s
  refreshInterval = setInterval(() => {
    if (currentTab === 'overview') loadStats();
  }, 15000);
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = $('#login-user').value;
  const pass = $('#login-pass').value;
  authHeader = 'Basic ' + btoa(user + ':' + pass);

  try {
    const res = await api('/stats');
    if (res.ok) {
      localStorage.setItem('ig_bot_auth', authHeader);
      showDashboard();
    } else {
      show($('#login-error'));
      $('#login-error').textContent = 'Invalid credentials';
    }
  } catch (err) {
    show($('#login-error'));
    $('#login-error').textContent = 'Connection failed';
  }
});

$('#btn-logout').addEventListener('click', showLogin);

// Auto-login from stored auth
const stored = localStorage.getItem('ig_bot_auth');
if (stored) {
  authHeader = stored;
  (async () => {
    try {
      const res = await api('/stats');
      if (res.ok) showDashboard();
      else showLogin();
    } catch { showLogin(); }
  })();
}

// ── Tab Navigation ───────────────────────────────────────────
$$('.nav-links a').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const tab = link.dataset.tab;
    loadTab(tab);
  });
});

function loadTab(tab) {
  currentTab = tab;
  $$('.nav-links a').forEach(a => a.classList.remove('active'));
  $(`.nav-links a[data-tab="${tab}"]`).classList.add('active');
  $$('.tab-content').forEach(s => s.classList.remove('active'));
  $(`#tab-${tab}`).classList.add('active');

  switch(tab) {
    case 'overview': loadStats(); break;
    case 'conversations': loadConversations(); break;
    case 'leads': loadLeads(); break;
    case 'prompts': loadPrompts(); break;
    case 'settings': loadSettings(); break;
  }
}

// ══════════════════════════════════════════════════════════════
// OVERVIEW
// ══════════════════════════════════════════════════════════════
async function loadStats() {
  try {
    const res = await api('/stats');
    const data = await res.json();
    $('#stat-active').textContent = data.conversations?.active ?? '-';
    $('#stat-handoff').textContent = data.conversations?.handedOff ?? '-';
    $('#stat-total-msgs').textContent = data.messages?.total ?? '-';
    $('#stat-today-msgs').textContent = data.messages?.today ?? '-';
    $('#stat-total-leads').textContent = data.leads?.total ?? '-';
    $('#stat-today-leads').textContent = data.leads?.today ?? '-';
    $('#stat-concurrent').textContent = data.concurrent ?? 0;
    $('#stat-sheets').textContent = data.sheetsConnected ? '✅ Connected' : '❌ Not set';
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// ══════════════════════════════════════════════════════════════
// CONVERSATIONS
// ══════════════════════════════════════════════════════════════
async function loadConversations(search = '') {
  try {
    let res;
    if (search) {
      res = await api(`/conversations/search?q=${encodeURIComponent(search)}`);
    } else {
      res = await api(`/conversations?page=${convPage}&per_page=50`);
    }
    const data = await res.json();
    renderConvList(data.conversations || []);
  } catch (err) {
    console.error('Failed to load conversations:', err);
  }
}

function renderConvList(conversations) {
  const list = $('#conv-list');
  if (conversations.length === 0) {
    list.innerHTML = '<p class="placeholder">No conversations yet</p>';
    return;
  }
  list.innerHTML = conversations.map(c => `
    <div class="conv-item ${c.id === currentConvId ? 'active' : ''}" data-id="${c.id}">
      <div class="conv-item-header">
        <span class="conv-item-name">${escHtml(c.instagram_username || c.instagram_user_id)}</span>
        <span class="conv-item-status status-${c.status}">${c.status}</span>
      </div>
      <div class="conv-item-preview">${escHtml((c.last_message || '').substring(0, 80))}</div>
      <div class="conv-item-meta">${c.message_count || 0} msgs · ${c.language || 'en'} · ${formatDate(c.updated_at)}</div>
    </div>
  `).join('');

  list.querySelectorAll('.conv-item').forEach(el => {
    el.addEventListener('click', () => {
      currentConvId = el.dataset.id;
      loadConversationDetail(el.dataset.id);
      list.querySelectorAll('.conv-item').forEach(x => x.classList.remove('active'));
      el.classList.add('active');
    });
  });
}

async function loadConversationDetail(id) {
  try {
    const res = await api(`/conversations/${id}`);
    const data = await res.json();
    renderConvDetail(data);
  } catch (err) {
    console.error('Failed to load conversation detail:', err);
  }
}

function renderConvDetail(conv) {
  const detail = $('#conv-detail');
  const isHandedOff = conv.status === 'handed_off';
  const isActive = conv.status === 'active';

  detail.innerHTML = `
    <div class="conv-detail-header">
      <div class="conv-detail-info">
        <h3>${escHtml(conv.instagram_username || conv.instagram_user_id)}</h3>
        <small>Status: ${conv.status} · Language: ${conv.language} · Started: ${formatDate(conv.created_at)}</small>
      </div>
      <div class="conv-detail-actions">
        ${isActive ? `<button class="btn-sm" onclick="handoffConv('${conv.id}')">🙋 Hand off</button>` : ''}
        ${isHandedOff ? `<button class="btn-success" onclick="resumeConv('${conv.id}')">🤖 Resume AI</button>` : ''}
        <button class="btn-sm" onclick="closeConv('${conv.id}')">Close</button>
      </div>
    </div>
    <div class="conv-messages">
      ${(conv.messages || []).map(m => `
        <div class="msg ${m.role}">
          <div class="msg-bubble">${escHtml(m.content)}</div>
          <div class="msg-time">${m.role === 'system' ? '⚙️ system' : m.role === 'human_agent' ? '🙋 agent' : m.role} · ${formatDate(m.created_at)}</div>
        </div>
      `).join('')}
    </div>
    <div class="conv-reply-bar">
      <input type="text" id="reply-input" placeholder="Type a reply as human agent…" ${conv.status === 'closed' ? 'disabled' : ''}>
      <button onclick="sendReply('${conv.id}')" ${conv.status === 'closed' ? 'disabled' : ''}>Send</button>
    </div>
  `;

  // Scroll messages to bottom
  const msgContainer = detail.querySelector('.conv-messages');
  msgContainer.scrollTop = msgContainer.scrollHeight;

  // Enter key to send
  const input = detail.querySelector('#reply-input');
  if (input) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendReply(conv.id);
    });
  }
}

async function sendReply(convId) {
  const input = $('#reply-input');
  if (!input || !input.value.trim()) return;
  const text = input.value.trim();
  input.value = '';

  try {
    await api(`/conversations/${convId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
    loadConversationDetail(convId);
  } catch (err) {
    alert('Failed to send reply: ' + err.message);
  }
}

async function handoffConv(id) {
  await api(`/conversations/${id}/handoff`, { method: 'POST' });
  loadConversationDetail(id);
  loadConversations();
}

async function resumeConv(id) {
  await api(`/conversations/${id}/resume`, { method: 'POST' });
  loadConversationDetail(id);
  loadConversations();
}

async function closeConv(id) {
  await api(`/conversations/${id}/close`, { method: 'POST' });
  loadConversationDetail(id);
  loadConversations();
}

$('#conv-search').addEventListener('input', debounce((e) => {
  loadConversations(e.target.value);
}, 300));

$('#btn-conv-refresh').addEventListener('click', () => loadConversations());

// ══════════════════════════════════════════════════════════════
// LEADS
// ══════════════════════════════════════════════════════════════
async function loadLeads(search = '') {
  try {
    let res;
    if (search) {
      res = await api(`/leads/search?q=${encodeURIComponent(search)}`);
    } else {
      res = await api(`/leads?page=${leadsPage}&per_page=20`);
    }
    const data = await res.json();
    renderLeads(data.leads || [], data.total || 0);
  } catch (err) {
    console.error('Failed to load leads:', err);
  }
}

function renderLeads(leads, total) {
  const tbody = $('#leads-tbody');
  if (leads.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="placeholder">No leads captured yet</td></tr>';
    return;
  }
  tbody.innerHTML = leads.map(l => `
    <tr>
      <td>${l.id}</td>
      <td>${escHtml(l.full_name)}</td>
      <td>${escHtml(l.email)}</td>
      <td>${escHtml(l.phone)}</td>
      <td>${escHtml(l.interest)}</td>
      <td>${escHtml(l.instagram_username)}</td>
      <td>${formatDate(l.created_at)}</td>
      <td><button class="btn-danger" onclick="deleteLead(${l.id})">Delete</button></td>
    </tr>
  `).join('');

  // Pagination
  const pages = Math.ceil(total / 20);
  const pag = $('#leads-pagination');
  if (pages <= 1) { pag.innerHTML = ''; return; }
  let html = '';
  for (let i = 1; i <= pages; i++) {
    html += `<button class="${i === leadsPage ? 'active' : ''}" onclick="goLeadsPage(${i})">${i}</button>`;
  }
  pag.innerHTML = html;
}

function goLeadsPage(p) {
  leadsPage = p;
  loadLeads();
}

async function deleteLead(id) {
  if (!confirm('Delete this lead?')) return;
  await api(`/leads/${id}`, { method: 'DELETE' });
  loadLeads();
}

$('#lead-search').addEventListener('input', debounce((e) => {
  loadLeads(e.target.value);
}, 300));

$('#btn-lead-refresh').addEventListener('click', () => loadLeads());

$('#btn-lead-export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = API + '/leads/export/csv';
  // Encode auth in a temporary form
  fetch(API + '/leads/export/csv', { headers: { Authorization: authHeader } })
    .then(r => r.blob())
    .then(blob => {
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = 'leads-export.csv';
      a.click();
      URL.revokeObjectURL(url);
    });
});

$('#btn-lead-sync').addEventListener('click', async () => {
  try {
    const res = await api('/leads/sync-sheets', { method: 'POST' });
    const data = await res.json();
    alert(`Synced: ${data.synced}, Failed: ${data.failed}`);
  } catch (err) {
    alert('Sync failed: ' + err.message);
  }
});

// ══════════════════════════════════════════════════════════════
// PROMPTS
// ══════════════════════════════════════════════════════════════
async function loadPrompts() {
  try {
    const res = await api('/prompts');
    const data = await res.json();
    renderPrompts(data.prompts || []);
  } catch (err) {
    console.error('Failed to load prompts:', err);
  }
}

function renderPrompts(prompts) {
  const container = $('#prompts-list');
  if (prompts.length === 0) {
    container.innerHTML = '<p class="placeholder">No prompts configured</p>';
    return;
  }
  container.innerHTML = prompts.map(p => `
    <div class="prompt-card ${p.is_active ? 'active-prompt' : ''}">
      <div class="prompt-card-header">
        <h3>${escHtml(p.name)}</h3>
        <div>
          ${p.is_active ? '<span class="prompt-badge">ACTIVE</span>' : ''}
        </div>
      </div>
      <div class="prompt-preview">${escHtml(p.content)}</div>
      <div class="prompt-actions">
        <button class="btn-sm" onclick="editPrompt(${p.id}, '${escHtml(p.name)}')">Edit</button>
        ${!p.is_active ? `<button class="btn-success" onclick="activatePrompt(${p.id})">Activate</button>` : ''}
        ${!p.is_active ? `<button class="btn-danger" onclick="deletePrompt(${p.id})">Delete</button>` : ''}
      </div>
    </div>
  `).join('');
}

$('#btn-new-prompt').addEventListener('click', () => {
  $('#prompt-modal-title').textContent = 'New Prompt';
  $('#prompt-id').value = '';
  $('#prompt-name').value = '';
  $('#prompt-content').value = '';
  show($('#prompt-modal'));
});

async function editPrompt(id) {
  const res = await api('/prompts');
  const data = await res.json();
  const prompt = (data.prompts || []).find(p => p.id === id);
  if (!prompt) return;

  $('#prompt-modal-title').textContent = 'Edit Prompt';
  $('#prompt-id').value = id;
  $('#prompt-name').value = prompt.name;
  $('#prompt-content').value = prompt.content;
  show($('#prompt-modal'));
}

$('#prompt-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#prompt-id').value;
  const name = $('#prompt-name').value;
  const content = $('#prompt-content').value;

  if (id) {
    await api(`/prompts/${id}`, { method: 'PUT', body: JSON.stringify({ name, content }) });
  } else {
    await api('/prompts', { method: 'POST', body: JSON.stringify({ name, content }) });
  }

  hide($('#prompt-modal'));
  loadPrompts();
});

$('#btn-prompt-cancel').addEventListener('click', () => hide($('#prompt-modal')));

async function activatePrompt(id) {
  await api(`/prompts/${id}/activate`, { method: 'POST' });
  loadPrompts();
}

async function deletePrompt(id) {
  if (!confirm('Delete this prompt?')) return;
  await api(`/prompts/${id}`, { method: 'DELETE' });
  loadPrompts();
}

// ══════════════════════════════════════════════════════════════
// SETTINGS
// ══════════════════════════════════════════════════════════════
async function loadSettings() {
  try {
    const res = await api('/settings');
    const data = await res.json();
    const s = data.settings || {};
    $('#set-brand-name').value = s.brand_name || '';
    $('#set-welcome-message').value = s.welcome_message || '';
    $('#set-multilingual').value = s.multilingual_enabled || 'true';
    $('#set-handoff-threshold').value = s.handoff_threshold || '0.4';
    $('#set-max-tokens').value = s.max_reply_tokens || '500';
  } catch (err) {
    console.error('Failed to load settings:', err);
  }
}

$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const settings = {
    brand_name: $('#set-brand-name').value,
    welcome_message: $('#set-welcome-message').value,
    multilingual_enabled: $('#set-multilingual').value,
    handoff_threshold: $('#set-handoff-threshold').value,
    max_reply_tokens: $('#set-max-tokens').value,
  };

  try {
    await api('/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
    const status = $('#settings-status');
    status.textContent = '✅ Settings saved!';
    status.style.color = 'var(--success)';
    show(status);
    setTimeout(() => hide(status), 3000);
  } catch (err) {
    alert('Failed to save: ' + err.message);
  }
});

// ── Utilities ────────────────────────────────────────────────
function formatDate(d) {
  if (!d) return '';
  const date = new Date(d + (d.includes('Z') ? '' : 'Z'));
  const now = new Date();
  const diff = now - date;
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.floor(diff/60000) + 'm ago';
  if (diff < 86400000) return Math.floor(diff/3600000) + 'h ago';
  return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
