const API = 'https://qp-archive-api.riddhiman-biswas.workers.dev';
const CLIENT_ID = '739561297834-qdq4di3177dh69lhg5009rptj05tutfd.apps.googleusercontent.com';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const cwd = () => decodeURIComponent(location.hash.slice(1)).split('/').filter(Boolean);

let files = [];
let session = loadSession();

/* ---------- session / login ---------- */
function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem('qp_session'));
    if (s && s.exp > Date.now() / 1000) return s;
  } catch (e) {}
  return null;
}

function showLogin(msg) {
  $('app').hidden = true;
  $('login').hidden = false;
  $('who').textContent = '';
  $('logout').hidden = true;
  $('login-msg').textContent = msg || '';
}

function initLogin() {
  google.accounts.id.initialize({
    client_id: CLIENT_ID,
    callback: onCredential,
    auto_select: false
  });
  google.accounts.id.renderButton($('gbtn'), { theme: 'outline', size: 'large' });
}
window.onGoogleLibraryLoad = () => { if (!session) initLogin(); };

async function onCredential(resp) {
  $('login-msg').textContent = 'Checking...';
  try {
    const r = await fetch(API + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: resp.credential })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Login failed');
    session = d;
    localStorage.setItem('qp_session', JSON.stringify(d));
    start();
  } catch (e) {
    $('login-msg').textContent = e.message;
  }
}

$('logout').addEventListener('click', e => {
  e.preventDefault();
  localStorage.removeItem('qp_session');
  location.reload();
});

async function api(path) {
  const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + session.token } });
  if (r.status === 401) {
    localStorage.removeItem('qp_session');
    session = null;
    showLogin('Session expired. Please sign in again.');
    if (window.google) initLogin();
    throw new Error('auth');
  }
  if (!r.ok) {
    let msg = 'Request failed (' + r.status + ')';
    try { msg = (await r.json()).error || msg; } catch (e) {}
    throw new Error(msg);
  }
  return r;
}

/* ---------- browsing ---------- */
function fileRow(f, showPath) {
  const name = f.path.split('/').pop();
  const where = f.path.split('/').slice(0, -1).join(' / ');
  const p = esc(f.path);
  return `<li class="row">
    <span>📄</span>
    <div class="grow"><div>${esc(name)}</div>${showPath ? `<small>${esc(where)}</small>` : ''}</div>
    <small>${fmtSize(f.size)}</small>
    <a href="#" data-path="${p}" data-mode="view">View</a>
    <a href="#" data-path="${p}" data-mode="download">Download</a>
  </li>`;
}

function render() {
  const q = $('search').value.trim().toLowerCase();
  const path = cwd();
  const crumbs = ['<a href="#">Home</a>'].concat(
    path.map((seg, i) => `<a href="#${path.slice(0, i + 1).map(encodeURIComponent).join('/')}">${esc(seg)}</a>`)
  );
  $('crumbs').innerHTML = crumbs.join(' / ');

  let html = '';
  if (q) {
    const terms = q.split(/\s+/);
    html = files.filter(f => terms.every(t => f.path.toLowerCase().includes(t)))
      .map(f => fileRow(f, true)).join('') || '<li class="empty">No matches.</li>';
  } else {
    const folders = {}, here = [];
    files.forEach(f => {
      const parts = f.path.split('/');
      if (parts.length > path.length && path.every((s, i) => parts[i] === s)) {
        const rest = parts.slice(path.length);
        if (rest.length === 1) here.push(f);
        else folders[rest[0]] = (folders[rest[0]] || 0) + 1;
      }
    });
    Object.keys(folders).sort().forEach(name => {
      const href = '#' + path.concat(name).map(encodeURIComponent).join('/');
      html += `<li class="row"><span>📁</span><a class="grow" href="${href}">${esc(name)}</a><small>${folders[name]} files</small></li>`;
    });
    here.sort((a, b) => a.path.localeCompare(b.path)).forEach(f => (html += fileRow(f, false)));
    if (!html) html = '<li class="empty">Nothing here yet.</li>';
  }
  $('list').innerHTML = html;
}

// View / Download: fetch with the login token, then open the result as a local blob
$('list').addEventListener('click', async e => {
  const a = e.target.closest('a[data-path]');
  if (!a) return;
  e.preventDefault();
  const w = a.dataset.mode === 'view' ? window.open('', '_blank') : null;
  try {
    const blob = await (await api('/api/file?path=' + encodeURIComponent(a.dataset.path))).blob();
    const u = URL.createObjectURL(blob);
    if (w) w.location = u;
    else {
      const d = document.createElement('a');
      d.href = u;
      d.download = a.dataset.path.split('/').pop();
      d.click();
    }
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (err) {
    if (w) w.close();
  }
});

async function start() {
  $('login').hidden = true;
  $('app').hidden = false;
  $('logout').hidden = false;
  $('who').textContent = session.email;
  try {
    files = (await (await api('/api/manifest')).json()).files || [];
    render();
  } catch (e) {
    if (e.message !== 'auth') $('list').innerHTML = '<li class="empty">Error: ' + esc(e.message) + '</li>';
  }
}

$('search').addEventListener('input', render);
window.addEventListener('hashchange', render);
if (session) start(); else showLogin();