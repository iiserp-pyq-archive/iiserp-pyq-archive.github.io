// Papers live in this (public) Git LFS repo; manifest.json lists them.
const REPO = 'iiserp-pyq-archive/pyq_files';
const BRANCH = 'main';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const cwd = () => decodeURIComponent(location.hash.slice(1)).split('/').filter(Boolean);

// LFS files are served from media.githubusercontent.com; files committed
// without LFS (e.g. via the GitHub API) from raw.githubusercontent.com.
const fileUrl = f => (f.lfs
  ? `https://media.githubusercontent.com/media/${REPO}/${BRANCH}/`
  : `https://raw.githubusercontent.com/${REPO}/${BRANCH}/`) + f.path.split('/').map(encodeURIComponent).join('/');

// GitHub serves everything as octet-stream; retype so the browser can show it.
const MIME = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
const mimeOf = name => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

let files = [];
let byPath = {};

/* ---------- browsing ---------- */
function fileRow(f, showPath) {
  const name = f.path.split('/').pop();
  const where = f.path.split('/').slice(0, -1).join(' / ');
  const p = esc(f.path);
  return `<li class="row">
    <span>📄</span>
    <div class="grow"><div>${esc(name)}</div>${showPath ? `<small>${esc(where)}</small>` : ''}</div>
    <small>${fmtSize(f.size)}</small>
    <a href="${esc(fileUrl(f))}" data-path="${p}" data-mode="view">View</a>
    <a href="${esc(fileUrl(f))}" data-path="${p}" data-mode="download">Download</a>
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

// View / Download: fetch the file, then open it as a local blob with the right
// type (so PDFs/images display inline) and the right filename.
$('list').addEventListener('click', async e => {
  const a = e.target.closest('a[data-path]');
  if (!a) return;
  const f = byPath[a.dataset.path];
  if (!f) return;
  e.preventDefault();
  const name = f.path.split('/').pop();
  const w = a.dataset.mode === 'view' ? window.open('', '_blank') : null;
  const label = a.textContent;
  a.textContent = 'Loading...';
  try {
    const r = await fetch(fileUrl(f));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = new Blob([await r.blob()], { type: mimeOf(name) });
    const u = URL.createObjectURL(blob);
    if (w) w.location = u;
    else {
      const d = document.createElement('a');
      d.href = u;
      d.download = name;
      document.body.appendChild(d);
      d.click();
      d.remove();
    }
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (err) {
    if (w) w.close();
    alert('Could not load "' + name + '" (' + err.message + ').');
  } finally {
    a.textContent = label;
  }
});

fetch('manifest.json', { cache: 'no-cache' })
  .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
  .then(d => {
    files = d.files || [];
    byPath = Object.fromEntries(files.map(f => [f.path, f]));
    render();
  })
  .catch(() => { $('list').innerHTML = '<li class="empty">Could not load the archive index.</li>'; });

$('search').addEventListener('input', render);
window.addEventListener('hashchange', render);
