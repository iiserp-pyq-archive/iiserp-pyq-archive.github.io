const SHEET_NAME = 'Form Responses 1';
const FOLDERS_SHEET = 'Folders';
const EDITOR_COLS = ['Target Folder', 'Clean Filename', 'Approved', 'Status', 'GitHub Path'];
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_RUNTIME_MS = 5 * 60 * 1000;
// Script Properties:
//   GITHUB_TOKEN  - needs Contents: write on pyq_files and Actions: write on the site repo
//   GITHUB_OWNER  - iiserp-pyq-archive
//   GITHUB_REPO   - pyq_files (where papers are stored)
//   GITHUB_BRANCH - optional, default main
//   SITE_REPO     - optional, default iiserp-pyq-archive.github.io (rebuilds its manifest)
const DEFAULT_SITE_REPO = 'iiserp-pyq-archive.github.io';
const MANIFEST_WORKFLOW = 'build-manifest.yml';
const SEED_FOLDERS = [
  'Sem1-3/Others', 'Sem1-3/Sem-1', 'Sem1-3/Sem-2', 'Sem1-3/Sem-3',
  'Sem4-8/Biology', 'Sem4-8/Chemistry ', 'Sem4-8/Data Science', 'Sem4-8/ECS', 'Sem4-8/HSS',
  'Sem4-8/Maths', 'Sem4-8/Physics', 'Sem4-8/Science Education ', 'Sem4-8/Trans-Disciplinary'
];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Archive')
    .addItem('Sync Approved to GitHub', 'syncApproved')
    .addSeparator()
    .addItem('Set up sheet (run once)', 'setupSheet')
    .addToUi();
}

/* ---------- one-time setup ---------- */
function setupSheet() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) throw new Error('Tab "' + SHEET_NAME + '" not found. Link the Form first.');

  let col = headers(sh);
  EDITOR_COLS.forEach(name => {
    if (!(name in col)) {
      sh.getRange(1, sh.getLastColumn() + 1).setValue(name);
      col = headers(sh);
    }
  });

  let folders = ss.getSheetByName(FOLDERS_SHEET);
  if (!folders) {
    folders = ss.insertSheet(FOLDERS_SHEET);
    folders.getRange('A1').setValue('Folder');
    folders.getRange(2, 1, SEED_FOLDERS.length, 1).setValues(SEED_FOLDERS.map(f => [f]));
  }

  // Dropdown with a warning only, so editors can type new folders
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(folders.getRange('A2:A'), true)
    .setAllowInvalid(true)
    .build();
  sh.getRange(2, col['Target Folder'], 998, 1).setDataValidation(rule);
  sh.getRange(2, col['Approved'], 998, 1).insertCheckboxes();
  sh.hideColumns(col['GitHub Path']);

  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'handleFormSubmit')) {
    ScriptApp.newTrigger('handleFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  }
  SpreadsheetApp.getUi().alert('Setup done. Now add the Script Properties (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO=pyq_files).');
}

/* ---------- auto-fill on each new submission ---------- */
function handleFormSubmit(e) {
  const sh = e.range.getSheet();
  const row = e.range.getRow();
  const col = headers(sh);
  const get = n => String(sh.getRange(row, col[n]).getValue()).trim();

  const course = pascal(get('Course Name'));
  const group = get('Sem Group').replace(/[^A-Za-z0-9-]/g, '');
  const exam = pascal(get('Exam Type'));
  const year = get('Year').replace(/[^0-9]/g, '');
  const instructor = pascal(get('Instructor'));

  const name = [course, exam, year, instructor].filter(Boolean).join('_') + '.pdf';
  sh.getRange(row, col['Target Folder']).setValue(group + '/' + course);
  sh.getRange(row, col['Clean Filename']).setValue(name);
  sh.getRange(row, col['Approved']).setValue(false);
  sh.getRange(row, col['Status']).setValue('Pending');
}

/* ---------- sync approved rows to GitHub ---------- */
function syncApproved() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const cfg = {
    token: props.getProperty('GITHUB_TOKEN'),
    owner: props.getProperty('GITHUB_OWNER'),
    repo: props.getProperty('GITHUB_REPO'),
    branch: props.getProperty('GITHUB_BRANCH') || 'main',
    siteRepo: props.getProperty('SITE_REPO') || DEFAULT_SITE_REPO
  };
  if (!cfg.token || !cfg.owner || !cfg.repo) {
    ui.alert('Missing Script Properties: GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO');
    return;
  }

  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEET_NAME);
  const col = headers(sh);
  const data = sh.getDataRange().getValues();
  const start = Date.now();
  let ok = 0, failed = 0, stopped = false;

  for (let r = 1; r < data.length; r++) {
    const val = n => data[r][col[n] - 1];
    if (val('Approved') !== true || val('Status') === 'Synced') continue;
    if (Date.now() - start > MAX_RUNTIME_MS) { stopped = true; break; }

    const row = r + 1;
    try {
      const folder = cleanPath(val('Target Folder'));
      const filename = cleanName(val('Clean Filename'));
      if (!folder || !filename) throw new Error('Missing folder or filename');

      const fileId = extractId(String(val('PDF File')));
      if (!fileId) throw new Error('No Drive file found');
      const file = DriveApp.getFileById(fileId);
      if (file.getSize() > MAX_FILE_BYTES) throw new Error('File larger than 25 MB');
      const blob = file.getBlob();
      if (blob.getContentType() !== 'application/pdf') throw new Error('Not a PDF');

      const path = freePath(cfg, folder, filename);
      putFile(cfg, path, Utilities.base64Encode(blob.getBytes()), 'Add ' + path);

      sh.getRange(row, col['GitHub Path']).setValue(path);
      sh.getRange(row, col['Status']).setValue('Synced');
      addFolder(ss, folder);
      deleteDriveFile(fileId);
      ok++;
    } catch (err) {
      sh.getRange(row, col['Status']).setValue('Error: ' + err.message);
      failed++;
    }
  }

  let msg = ok + ' synced, ' + failed + ' failed.';
  if (ok > 0) {
    try { triggerManifest(cfg); msg += ' Website list will update in a few minutes.'; }
    catch (err) { msg += ' (Could not trigger website update: ' + err.message + '. It will update within 6 hours.)'; }
  }
  if (stopped) msg += ' Time limit reached. Click Sync again to continue.';
  ui.alert(msg);
}

/* ---------- GitHub helpers ---------- */
function apiUrl(cfg, path) {
  return 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + '/contents/' +
    path.split('/').map(encodeURIComponent).join('/');
}

function ghHeaders(cfg) {
  return {
    Authorization: 'Bearer ' + cfg.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function exists(cfg, path) {
  const res = UrlFetchApp.fetch(apiUrl(cfg, path) + '?ref=' + cfg.branch,
    { headers: ghHeaders(cfg), muteHttpExceptions: true });
  const code = res.getResponseCode();
  if (code === 200) return true;
  if (code === 404) return false;
  throw new Error('GitHub check failed (' + code + ')');
}

// Returns <folder>/<name> in the pyq_files repo, adding _v2, _v3... if taken
function freePath(cfg, folder, filename) {
  const base = filename.replace(/\.pdf$/i, '');
  let candidate = filename;
  for (let n = 2; n < 50; n++) {
    const p = folder + '/' + candidate;
    if (!exists(cfg, p)) return p;
    candidate = base + '_v' + n + '.pdf';
  }
  throw new Error('Too many duplicates');
}

function putFile(cfg, path, b64, message) {
  const payload = JSON.stringify({ message: message, content: b64, branch: cfg.branch });
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = UrlFetchApp.fetch(apiUrl(cfg, path), {
      method: 'put', contentType: 'application/json',
      headers: ghHeaders(cfg), payload: payload, muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code === 200 || code === 201) return;
    if (code === 409) { Utilities.sleep(1500); continue; } // concurrent commit, retry
    throw new Error('GitHub error ' + code + ': ' + res.getContentText().slice(0, 120));
  }
  throw new Error('GitHub kept rejecting the commit (409)');
}

// Ask the website repo to rebuild manifest.json so new papers show up
function triggerManifest(cfg) {
  const url = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.siteRepo +
    '/actions/workflows/' + MANIFEST_WORKFLOW + '/dispatches';
  const res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', headers: ghHeaders(cfg),
    payload: JSON.stringify({ ref: 'main' }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 204) throw new Error('GitHub error ' + res.getResponseCode());
}

/* ---------- small utilities ---------- */
function headers(sh) {
  const row = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const map = {};
  row.forEach((h, i) => { if (h) map[String(h).trim()] = i + 1; });
  return map;
}

function pascal(s) {
  return String(s).split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

function cleanSeg(s) {
  return String(s).replace(/\s+/g, '').replace(/[^A-Za-z0-9_.-]/g, '').replace(/^\.+/, '');
}

// Folder names in pyq_files contain spaces and brackets (some even end in a
// space, e.g. "Sem4-8/Chemistry "), so keep those; drop only unsafe characters.
function cleanFolderSeg(s) {
  return String(s).replace(/[^A-Za-z0-9 _.,&()+-]/g, '').replace(/^[.\s]+/, '');
}

function cleanPath(p) {
  return String(p).split('/').map(cleanFolderSeg).filter(s => s.trim()).join('/');
}

function cleanName(n) {
  let s = cleanSeg(n).replace(/\.pdf$/i, '');
  return s ? s + '.pdf' : '';
}

function extractId(s) {
  const m = s.split(',')[0].match(/[-\w]{25,}/);
  return m ? m[0] : null;
}

function addFolder(ss, folder) {
  const sh = ss.getSheetByName(FOLDERS_SHEET);
  const existing = sh.getRange('A2:A').getValues().flat().filter(String);
  if (existing.indexOf(folder) === -1) {
    existing.push(folder);
    existing.sort();
    sh.getRange('A2:A').clearContent();
    sh.getRange(2, 1, existing.length, 1).setValues(existing.map(x => [x]));
  }
}

function deleteDriveFile(id) {
  try { Drive.Files.remove(id); }                     // permanent (needs Drive API service)
  catch (e) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e2) {} }
}