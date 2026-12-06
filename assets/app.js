const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fileUrl = p => 'papers/' + p.split('/').map(encodeURIComponent).join('/');
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const cwd = () => decodeURIComponent(location.hash.slice(1)).split('/').filter(Boolean);

let files = [];

function fileRow(f, showPath) {
  const name = f.path.split('/').pop();
  const where = f.path.split('/').slice(0, -1).join(' / ');
  return `<li class="row">
    <span>📄</span>
    <div class="grow"><div>${esc(name)}</div>${showPath ? `<small>${esc(where)}</small>` : ''}</div>
    <small>${fmtSize(f.size)}</small>
    <a href="${fileUrl(f.path)}" target="_blank" rel="noopener">View</a>
    <a href="${fileUrl(f.path)}" download>Download</a>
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
    const hits = files.filter(f => terms.every(t => f.path.toLowerCase().includes(t)));
    html = hits.map(f => fileRow(f, true)).join('') || '<li class="empty">No matches.</li>';
  } else {
    const folders = {};
    const here = [];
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
    here.sort((a, b) => a.path.localeCompare(b.path)).forEach(f => html += fileRow(f, false));
    if (!html) html = '<li class="empty">Nothing here yet.</li>';
  }
  $('list').innerHTML = html;
}

fetch('manifest.json', { cache: 'no-cache' })
  .then(r => r.json())
  .then(d => { files = d.files || []; render(); })
  .catch(() => { $('list').innerHTML = '<li class="empty">Could not load the archive index.</li>'; });

$('search').addEventListener('input', render);
window.addEventListener('hashchange', render);