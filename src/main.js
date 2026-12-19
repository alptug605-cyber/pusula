const { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, shell, screen, utilityProcess, safeStorage, Notification } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { open, kindOf, makeSearch, KINDS } = require('./db');
const { makeUpdater } = require('./updater');
const { makeAI } = require('./ai');
const { makeOrganizer } = require('./organizer');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const UI = path.join(__dirname, '..', 'ui');
let cfg, cfgPath, db, search, ai, organizer, indexer, updater;
let mainWin = null, radialWin = null, tray = null;
let indexStatus = { scanning: false, current: '', added: 0 };
let quitting = false;

// ---------- ayarlar ----------
function defaults() {
  const home = os.homedir();
  const sys = path.parse(home).root;
  return {
    roots: [],
    excludeNames: ['node_modules', 'appdata', '__pycache__', 'venv', 'deriveddatacache', 'system volume information', 'msocache', 'config.msi'],
    excludePaths: [sys + 'Windows', sys + 'Program Files', sys + 'Program Files (x86)', sys + 'ProgramData', sys + 'Recovery', sys + 'PerfLogs', sys + 'Users\\Public', sys + 'Users\\Default'],
    hotkey: 'Control+Space',
    model: 'claude-sonnet-5-5',
    autostart: false,
    keyEnc: '',
    organizer: { enabled: false, auto: false, hour: 18, zones: [app.getPath('desktop'), app.getPath('downloads')], target: app.getPath('documents'), minAgeHours: 24, lastRun: '' },
  };
}
function loadCfg() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  const d = defaults();
  try { const s = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); cfg = { ...d, ...s, organizer: { ...d.organizer, ...(s.organizer || {}) } }; } catch { cfg = d; }
}
function saveCfg() { fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)); }
function publicCfg() { const { keyEnc, ...rest } = cfg; return { ...rest, hasKey: !!keyEnc, home: os.homedir(), known: { desktop: app.getPath('desktop'), downloads: app.getPath('downloads'), documents: app.getPath('documents'), pictures: app.getPath('pictures') } }; }
function getKey() {
  if (!cfg.keyEnc) return '';
  try { return safeStorage.decryptString(Buffer.from(cfg.keyEnc, 'base64')); } catch { return ''; }
}

function detectDrives() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,DriveType | ConvertTo-Json -Compress'], { windowsHide: true }, (err, out) => {
      try {
        let a = JSON.parse(out); if (!Array.isArray(a)) a = [a];
        resolve(a.filter((d) => d.DriveType === 3 || d.DriveType === 4 || d.DriveType === 2).map((d) => ({ path: d.DeviceID + '\\', network: d.DriveType === 4, enabled: d.DriveType === 3 })));
      } catch { resolve([{ path: path.parse(os.homedir()).root, network: false, enabled: true }]); }
    });
  });
}

// ---------- indeksleyici ----------
function startIndexer() {
  indexer = utilityProcess.fork(path.join(__dirname, 'indexer.js'), [], { serviceName: 'Pusula indeksleyici' });
  indexer.on('message', (m) => {
    if (m.type === 'progress') { indexStatus = { ...indexStatus, ...m }; send(mainWin, 'index:status', statusPayload()); }
    if (m.type === 'changed') send(mainWin, 'index:changed');
    if (m.type === 'log') console.log('[indexer]', m.msg);
  });
  indexer.postMessage({ type: 'init', dbPath: path.join(app.getPath('userData'), 'index.db'), cfg: idxCfg() });
}
const idxCfg = () => ({ roots: cfg.roots, excludeNames: cfg.excludeNames, excludePaths: cfg.excludePaths });
function statusPayload() {
  let count = 0;
  try { count = db.prepare('SELECT max(rowid) c FROM files').get().c || 0; } catch {}
  let docs = 0;
  try { docs = db.prepare('SELECT count(*) c FROM content WHERE ok=1').get().c; } catch {}
  return { ...indexStatus, count, docs };
}
const send = (w, ch, data) => { if (w && !w.isDestroyed()) w.webContents.send(ch, data); };

// ---------- pencereler ----------
function trayIcon() {
  const n = 32, buf = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x - 15.5, dy = y - 15.5, d = Math.hypot(dx, dy), i = (y * n + x) * 4;
    if (d > 15) continue;
    let c = [0xeb, 0x63, 0x25]; // BGR mavi
    if (Math.abs(dx) * 2.6 + Math.abs(dy) < 11) c = dy < 0 ? [255, 255, 255] : [0xfd, 0xc5, 0x93];
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  }
  return nativeImage.createFromBitmap(buf, { width: n, height: n });
}

function showMain(view) {
  if (!mainWin || mainWin.isDestroyed()) {
    mainWin = new BrowserWindow({
      width: 1240, height: 800, minWidth: 900, minHeight: 560, show: false, autoHideMenuBar: true,
      backgroundColor: '#00000000', backgroundMaterial: 'acrylic', title: 'Pusula', icon: trayIcon(),
      webPreferences: { preload: path.join(__dirname, 'preload.js') },
    });
    mainWin.loadFile(path.join(UI, 'app.html'));
    mainWin.once('ready-to-show', () => { mainWin.show(); if (view) send(mainWin, 'nav', view); });
    mainWin.on('close', (e) => { if (!quitting) { e.preventDefault(); mainWin.hide(); } });
    return;
  }
  mainWin.show(); mainWin.focus();
  if (view) send(mainWin, 'nav', view);
}

function createRadial() {
  radialWin = new BrowserWindow({
    width: 760, height: 700, show: false, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  radialWin.setAlwaysOnTop(true, 'screen-saver');
  radialWin.loadFile(path.join(UI, 'radial.html'));
  radialWin.on('blur', () => { if (!process.env.PUSULA_SHOT) hideRadial(); });
  radialWin.on('close', (e) => { if (!quitting) { e.preventDefault(); hideRadial(); } });
}
function hideRadial() { if (radialWin && radialWin.isVisible()) { radialWin.hide(); send(radialWin, 'radial:hidden'); } }
function toggleRadial() {
  if (!radialWin) return;
  if (radialWin.isVisible()) return hideRadial();
  const pt = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea; // imlecin bulunduğu ekranın ortası
  radialWin.setBounds(wa); // tüm ekranı kaplayan saydam katman: imleç gizliyken pencereden çıkamaz
  send(radialWin, 'radial:show');
  radialWin.setOpacity(0); radialWin.show(); radialWin.focus();
  setTimeout(() => { if (radialWin.isVisible()) radialWin.setOpacity(1); }, 45); // eski kare görünmesin
  // İmleci kilitle (gizli + sınırsız hareket). Kullanıcı hareketi sayılması için ana süreçten tetiklenir.
  setTimeout(() => radialWin.webContents.executeJavaScript('lockPointer()', true).catch(() => {}), 60);
}

function registerHotkey() {
  globalShortcut.unregisterAll();
  let ok = false;
  try { ok = globalShortcut.register(cfg.hotkey, toggleRadial); } catch {}
  return ok;
}
function applyAutostart() {
  app.setLoginItemSettings({ openAtLogin: !!cfg.autostart, path: process.execPath, args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'] });
}

// ---------- sorgular ----------
function recent({ kind, days, limit = 40 } = {}) {
  const after = days ? Date.now() - days * 864e5 : 0;
  let rows;
  if (kind && KINDS[kind]) {
    const exts = KINDS[kind];
    rows = db.prepare(`SELECT * FROM files WHERE is_dir=0 AND mtime>=? AND mtime<=? AND ext IN (${exts.map(() => '?').join(',')}) ORDER BY mtime DESC LIMIT ?`).all(after, Date.now() + 864e5, ...exts, limit);
  } else {
    rows = db.prepare("SELECT * FROM files WHERE is_dir=0 AND mtime>=? AND mtime<=? AND ext IS NOT NULL AND ext NOT IN ('log','tmp','db','ini','dat','lock','bak','json','pyc','cache') ORDER BY mtime DESC LIMIT ?").all(after, Date.now() + 864e5, limit);
  }
  return rows.map((r) => ({ path: r.path, name: r.name, parent: r.parent, is_dir: 0, size: r.size, mtime: r.mtime, kind: kindOf(r) }));
}
function inIndex(p) {
  if (typeof p !== 'string') return false;
  const full = path.resolve(p);
  if (db.prepare('SELECT 1 FROM files WHERE path=?').get(full)) return true;
  return cfg.roots.some((r) => r.enabled && full.toLowerCase() === r.path.toLowerCase());
}
async function listDir(dir, dirsOnly) {
  const ents = await fs.promises.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const e of ents.slice(0, 3000)) {
    const isDir = e.isDirectory();
    if (!isDir && (dirsOnly || !e.isFile())) continue;
    if (e.name.startsWith('$') || e.name.startsWith('~$') || e.name.toLowerCase() === 'desktop.ini') continue;
    if (isDir && dirsOnly && e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    const row = { path: full, name: e.name, parent: dir, is_dir: isDir ? 1 : 0, ext: isDir ? null : path.extname(e.name).slice(1).toLowerCase(), size: null, mtime: null };
    if (!dirsOnly) { try { const st = await fs.promises.stat(full); row.size = isDir ? null : st.size; row.mtime = st.mtimeMs; } catch { continue; } }
    row.kind = kindOf(row);
    out.push(row);
  }
  out.sort((a, b) => b.is_dir - a.is_dir || a.name.localeCompare(b.name, 'tr'));
  return out;
}

// ---------- zamanlayıcı (10 dk'da bir hafif kontrol) ----------
async function runOrganizer(manual) {
  const r = await organizer.propose();
  cfg.organizer.lastRun = new Date().toDateString(); saveCfg();
  if (r.proposed && cfg.organizer.auto && !manual) {
    const ids = organizer.list().filter((m) => m.status === 'pending').map((m) => m.id);
    const a = organizer.apply(ids);
    new Notification({ title: 'Pusula', body: `${a.ok} dosya düzenlendi. Geri almak için Düzenleyici'yi aç.` }).show();
  } else if (r.proposed && !manual) {
    const n = new Notification({ title: 'Pusula', body: `${r.proposed} dosya için düzenleme önerisi hazır.` });
    n.on('click', () => showMain('organizer')); n.show();
  }
  send(mainWin, 'organizer:changed');
  return r;
}
function tickSchedule() {
  const o = cfg.organizer, now = new Date();
  if (o.enabled && now.getHours() >= o.hour && o.lastRun !== now.toDateString()) runOrganizer(false).catch(() => { cfg.organizer.lastRun = now.toDateString(); saveCfg(); });
  indexer.postMessage({ type: 'rescan', force: false });
}

// ---------- ağır işler süreci ----------
// Disk haritası ve temizlik ana süreçte çalışırsa pencere donar; isteğe bağlı açılan ayrı bir süreçte çalışırlar.
let worker = null, workerSeq = 0, workerIdle = null;
const workerWait = new Map();
const localRoots = () => cfg.roots.filter((r) => r.enabled && !r.network).map((r) => r.path);
function workerCall(cmd, ...args) {
  if (!worker) {
    worker = utilityProcess.fork(path.join(__dirname, 'worker.js'), [], { serviceName: 'Pusula hesaplayıcı' });
    worker.on('message', (m) => { const w = workerWait.get(m.id); if (!w) return; workerWait.delete(m.id); m.error ? w.reject(new Error(m.error)) : w.resolve(m.result); });
    worker.on('exit', () => { worker = null; for (const w of workerWait.values()) w.reject(new Error('hesaplayıcı kapandı')); workerWait.clear(); });
    worker.postMessage({ init: { dbPath: path.join(app.getPath('userData'), 'index.db'), roots: localRoots() } });
  } else if (cmd !== 'map') worker.postMessage({ id: 0, cmd: 'roots', args: [localRoots()] });
  clearTimeout(workerIdle);
  workerIdle = setTimeout(() => { if (worker && !workerWait.size) { try { worker.kill(); } catch {} } }, 120000); // boştayken bellek tutmasın
  return new Promise((resolve, reject) => { const id = ++workerSeq; workerWait.set(id, { resolve, reject }); worker.postMessage({ id, cmd, args }); });
}

// ---------- IPC ----------
function ipc() {
  const h = (ch, fn) => ipcMain.handle(ch, (e, ...a) => fn(...a));
  h('search', (q, o) => search(q, o));
  h('recent', (o) => recent(o));
  h('listDir', (dir, dirsOnly) => listDir(dir, dirsOnly).catch(() => []));
  h('status', () => statusPayload());
  h('map:get', (dir) => workerCall('map', String(dir)));
  h('clean:scan', () => workerCall('cleanScan'));
  h('clean:run', (ids) => workerCall('cleanRun', Array.isArray(ids) ? ids.map(String) : []));
  h('file:info', async (paths) => {
    const out = [];
    for (const p of (Array.isArray(paths) ? paths : []).slice(0, 12).map(String)) {
      try {
        const st = await fs.promises.stat(p);
        const o = { exists: true, is_dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs };
        // Küçük resim yalnızca indeksteki dosyalar için istenir (Windows'un kendi önizlemesi).
        if (!o.is_dir && inIndex(p)) { try { o.thumb = (await nativeImage.createThumbnailFromPath(p, { width: 96, height: 96 })).toDataURL(); } catch {} }
        out.push(o);
      } catch { out.push({ exists: false }); }
    }
    return out;
  });
  h('upd:get', () => updater.get());
  h('upd:check', () => updater.check());
  h('upd:apply', () => updater.apply());
  h('upd:page', () => updater.openPage());
  h('open', (p) => shell.openPath(p));
  h('reveal', (p) => shell.showItemInFolder(p));
  h('cfg:get', () => publicCfg());
  h('cfg:set', (patch) => {
    const allowed = ['roots', 'hotkey', 'model', 'autostart', 'organizer', 'excludeNames'];
    const oldHot = cfg.hotkey;
    for (const k of allowed) if (k in patch) cfg[k] = k === 'organizer' ? { ...cfg.organizer, ...patch.organizer } : patch[k];
    let hotkeyOk = true;
    if ('hotkey' in patch) { hotkeyOk = registerHotkey(); if (!hotkeyOk) { cfg.hotkey = oldHot; registerHotkey(); } }
    if ('autostart' in patch) applyAutostart();
    if ('roots' in patch || 'excludeNames' in patch) indexer.postMessage({ type: 'config', cfg: idxCfg() });
    saveCfg();
    return { ...publicCfg(), hotkeyOk };
  });
  h('key:set', (k) => { cfg.keyEnc = k ? safeStorage.encryptString(String(k).trim()).toString('base64') : ''; saveCfg(); return !!cfg.keyEnc; });
  h('rescan', () => indexer.postMessage({ type: 'rescan', force: true }));
  h('org:list', () => organizer.list());
  h('org:run', async () => { try { return await runOrganizer(true); } catch (e) { return { error: ai.explain(e) }; } });
  h('org:apply', (ids) => { const r = organizer.apply(ids); send(mainWin, 'organizer:changed'); return r; });
  h('org:reject', (ids) => organizer.reject(ids));
  h('org:undo', (id) => organizer.undo(id));
  h('chat:reset', () => ai.reset());
  ipcMain.handle('chat:send', (e, text) => {
    const wc = e.sender;
    ai.chat(String(text), (type, data) => { if (!wc.isDestroyed()) wc.send('chat:event', { type, data }); });
  });
  h('radial:hide', () => hideRadial());
  h('main:show', (view) => { hideRadial(); showMain(view); });
}

// ---------- başlangıç ----------
app.whenReady().then(async () => {
  app.setAppUserModelId('Pusula');
  loadCfg();
  if (!cfg.roots.length) { cfg.roots = await detectDrives(); saveCfg(); }
  const dbPath = path.join(app.getPath('userData'), 'index.db');
  // İndeks bozulmuşsa (ör. iki kopya aynı anda yazdıysa) kenara alınır ve baştan kurulur; indeks yalnızca bir önbellektir.
  try { const t = open(dbPath); const ok = t.prepare('PRAGMA quick_check').get(); t.close(); if (!ok || ok.quick_check !== 'ok') throw new Error('bozuk'); }
  catch { for (const ext of ['', '-wal', '-shm']) { try { fs.renameSync(dbPath + ext, dbPath + ext + '.bozuk-' + Date.now()); } catch {} } }
  db = open(dbPath);
  search = makeSearch(db);
  ai = makeAI({ getKey, getModel: () => cfg.model, search, recent, inIndex });
  organizer = makeOrganizer({ db, getCfg: () => cfg, ai });
  updater = makeUpdater({ repo: require('../package.json').updateRepo || '', onChange: (st) => send(mainWin, 'update:status', st) });
  ipc();
  startIndexer();
  createRadial();
  const hotOk = registerHotkey();

  tray = new Tray(trayIcon());
  tray.setToolTip('Pusula — ' + cfg.hotkey.replace('Control', 'Ctrl'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Pusula\'yı aç', click: () => showMain() },
    { label: 'Hızlı menü', click: toggleRadial },
    { type: 'separator' },
    { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => showMain());

  if (!process.argv.includes('--hidden')) showMain();
  if (!hotOk) new Notification({ title: 'Pusula', body: `${cfg.hotkey} kısayolu başka bir uygulamada kullanılıyor. Ayarlardan değiştir.` }).show();
  setInterval(tickSchedule, 10 * 60e3);
  if (updater.get().configured) { setTimeout(() => updater.check(), 8000); setInterval(() => updater.check(), 6 * 3600e3); }

  if (process.env.PUSULA_SHOT) require('./shot')({ dir: process.env.PUSULA_SHOT, getMain: () => mainWin, getRadial: () => radialWin, toggleRadial, quit: () => { quitting = true; app.quit(); } });
});
app.on('second-instance', () => showMain());
app.on('window-all-closed', () => {});
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); try { indexer.kill(); } catch {} try { worker && worker.kill(); } catch {} });
