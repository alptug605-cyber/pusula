const { app, BrowserWindow, globalShortcut, Tray, Menu, nativeImage, shell, screen, utilityProcess, safeStorage, Notification, clipboard, dialog } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { open, kindOf, makeSearch, KINDS } = require('./db');
const { openUser, makeUsage } = require('./userdb');
const { parseQuery } = require('./query');
const { makeUpdater } = require('./updater');
const { makeAI } = require('./ai');
const { makeOrganizer, isInbox } = require('./organizer');
const { makeCapture } = require('./capture');
const guard = require('./guard');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const { UI } = guard;
const PRELOAD = path.join(__dirname, 'preload.js');
const TEST = !app.isPackaged && !!process.env.PUSULA_SHOT; // geliştirme testi: kısayol, tepsi ve bildirim kurulmaz
const ICON = nativeImage.createFromDataURL(require('./icon'));
const RADIAL_DEFAULT = ['search', 'chat', 'recent', 'downloads', 'app', 'folders', 'desktop', 'shot'];
let cfg, cfgPath, db, userDb, usage, search, ai, organizer, indexer, updater, capture;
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
    radial: RADIAL_DEFAULT,
    shotDir: '', // boş: Resimler'deki ekran görüntüleri klasörü
    organizer: { enabled: false, auto: false, hour: 18, minAgeHours: 24, lastRun: '' },
  };
}
function loadCfg() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  const d = defaults();
  try { const s = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); cfg = { ...d, ...s, organizer: { ...d.organizer, ...(s.organizer || {}) } }; } catch { cfg = d; }
  if (!Array.isArray(cfg.radial) || cfg.radial.length !== 8) cfg.radial = RADIAL_DEFAULT;
  // Tek seferlik geçiş (1.4): kayıtlı menüde Düzenleyici'nin yerini ekran görüntüsü alır; sonradan yapılan seçimlere dokunulmaz.
  if (!cfg.shotSlot) { cfg.shotSlot = true; const i = cfg.radial.indexOf('organizer'); if (i >= 0 && !cfg.radial.includes('shot')) { cfg.radial = cfg.radial.slice(); cfg.radial[i] = 'shot'; } }
}
function saveCfg() { fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)); }
// Bilinen klasörler. PUSULA_FAKE_HOME yalnızca geliştirme testlerinde düzenleyiciyi sahte bir ağaçta denemek içindir.
function known() {
  const fake = !app.isPackaged && process.env.PUSULA_FAKE_HOME;
  if (fake) return { home: fake, desktop: path.join(fake, 'Desktop'), downloads: path.join(fake, 'Downloads'), documents: path.join(fake, 'Documents'), pictures: path.join(fake, 'Pictures') };
  return { home: os.homedir(), desktop: app.getPath('desktop'), downloads: app.getPath('downloads'), documents: app.getPath('documents'), pictures: app.getPath('pictures') };
}
function publicCfg() { const { keyEnc, ...rest } = cfg; return { ...rest, hasKey: !!keyEnc, home: os.homedir(), known: known(), folders: myFolders(), offline: offlineRoots(), shotAuto: shotDirs(true)[0], version: app.getVersion() }; }
function getKey() {
  if (!cfg.keyEnc) return '';
  try { return safeStorage.decryptString(Buffer.from(cfg.keyEnc, 'base64')); } catch { return ''; }
}

// ---------- diskler ----------
// Takılı diskler; bağlantı türü (USB) ve adıyla. Okunamazsa null döner.
function detectDrives() {
  const ps = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $b = @{}; Get-Partition -ErrorAction SilentlyContinue | Where-Object DriveLetter | ForEach-Object { $b[\"$($_.DriveLetter):\"] = [string](Get-Disk -Number $_.DiskNumber -ErrorAction SilentlyContinue).BusType }; Get-CimInstance Win32_LogicalDisk | ForEach-Object { [pscustomobject]@{ id = $_.DeviceID; type = $_.DriveType; name = $_.VolumeName; sn = $_.VolumeSerialNumber; bus = $b[$_.DeviceID] } } | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, encoding: 'utf8', timeout: 20000 }, (err, out) => {
      try {
        let a = JSON.parse(out); if (!Array.isArray(a)) a = [a];
        a = a.filter((d) => d.type === 2 || d.type === 3 || d.type === 4);
        const real = new Set(a.filter((d) => d.bus && d.sn).map((d) => d.sn)), known = real.size > 0;
        resolve(a.filter((d) => d.bus || !d.sn || !real.has(d.sn)) // başka bir diskin klasörüne bağlanmış harfler (subst) ayrı disk değildir
          // Kendiliğinden taranan: gerçek diskler (harici SSD/HDD dahil). Ağ, USB bellek ve sanal sürücüler listeye girer ama kapalı gelir.
          .map((d) => ({ path: d.id + '\\', network: d.type === 4, enabled: d.type === 3 && (!!d.bus || !known), usb: d.bus === 'USB', label: d.name || '' })));
      } catch { resolve(null); }
    });
  });
}
let online = null, syncBusy = false, syncTimer = null;
// Kayıtlı disk listesini takılı disklerle eşitler: yenisi eklenir, yeniden takılan taranır. Çıkarılan diskin kaydı ve indeksi durur.
async function syncDrives() {
  if (syncBusy) return; syncBusy = true;
  const ds = await detectDrives().finally(() => { syncBusy = false; });
  if (!ds || !ds.length) return;
  const now = new Set(ds.map((d) => d.path)), before = online; online = now;
  let changed = false; const back = [];
  for (const d of ds) {
    const r = cfg.roots.find((x) => x.path.toLowerCase() === d.path.toLowerCase());
    if (!r) { cfg.roots.push(d); changed = true; continue; }
    if (!!r.usb !== d.usb || (r.label || '') !== d.label) { r.usb = d.usb; r.label = d.label; changed = true; }
    if (before && !before.has(d.path) && r.enabled && !r.network) back.push(r.path);
  }
  if (changed) { cfg.roots.sort((a, b) => a.path.localeCompare(b.path)); saveCfg(); indexer.postMessage({ type: 'config', cfg: idxCfg() }); }
  if (back.length) indexer.postMessage({ type: 'arrived', paths: back });
  if (changed || !before || before.size !== now.size || [...now].some((p) => !before.has(p))) send(mainWin, 'drives:changed');
}
const queueSync = (ms) => { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncDrives().catch(() => {}), ms); };
// Ucuz yoklama: disk harfleri değişmişse tam eşitleme yapılır (Windows bildirimi kaçarsa diye). Ağ harfleri yoklanmaz, yanıt vermeyebilirler.
function probeDrives() {
  if (!online) return;
  const net = new Set(cfg.roots.filter((r) => r.network).map((r) => r.path));
  for (let c = 67; c <= 90; c++) { const p = String.fromCharCode(c) + ':\\'; if (!net.has(p) && fs.existsSync(p) !== online.has(p)) return queueSync(0); }
}
const freshen = () => { probeDrives(); if (indexer) indexer.postMessage({ type: 'fresh' }); };
const offlineRoots = () => (online ? cfg.roots.filter((r) => !r.network && !online.has(r.path)).map((r) => r.path) : []);
const localRoots = () => cfg.roots.filter((r) => r.enabled && !r.network).map((r) => r.path);
// Yerel (ağ olmayan) bir sürücüdeki mutlak yol mu? Önizleme, sürükleme ve kopyalama yalnızca bunlar için yapılır.
const isLocal = (p) => { const r = path.parse(path.resolve(String(p))).root.toLowerCase(); return cfg.roots.some((x) => !x.network && x.path.toLowerCase() === r); };

// Arayüzden ya da asistanın yanıtından gelen yol: yalnızca sürücü harfli yollar ve kullanıcının kendi seçtiği klasörler geçer, gerisi null.
// Yabancı bir ağ yoluna (\\sunucu\...) yalnızca bakmak bile Windows oturum bilgisini o sunucuya gönderir; bu yüzden hiç dokunulmaz.
function userPath(p) {
  if (typeof p !== 'string' || p.includes('\0')) return null;
  const full = path.resolve(p), l = full.toLowerCase();
  if (/^[a-z]:[\\/]/i.test(p)) return full;
  if (!/^[\\/]{2}[^\\/?.]/.test(p)) return null;
  const own = [...Object.values(known()), cfg.shotDir, ...cfg.radial.map((s) => s && s.path)].filter((x) => typeof x === 'string' && x).map((x) => path.resolve(x).toLowerCase().replace(/\\+$/, ''));
  return own.some((b) => l === b || l.startsWith(b + '\\')) ? full : null;
}

// ---------- Klasörlerim ----------
// Masaüstünde duran klasörler ve klasöre giden kısayollar. Düzenleyicinin hedefleri, ana sayfa ve hızlı menü bunları kullanır.
let foldersCache = { t: 0, v: [] };
function myFolders() {
  if (Date.now() - foldersCache.t < 8000) return foldersCache.v;
  const desk = known().desktop, out = [], seen = new Set();
  let ents = [];
  try { ents = fs.readdirSync(desk, { withFileTypes: true }); } catch {}
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
    let p = null, name = e.name, via = 'folder';
    if (e.isDirectory()) p = path.join(desk, e.name);
    else if (/\.lnk$/i.test(e.name)) {
      try { const t = shell.readShortcutLink(path.join(desk, e.name)).target; if (t && isLocal(t) && fs.statSync(t).isDirectory()) { p = t; name = e.name.replace(/\.lnk$/i, ''); via = 'shortcut'; } } catch {}
    }
    if (!p || seen.has(p.toLowerCase())) continue;
    seen.add(p.toLowerCase());
    out.push({ name, path: p, via, inbox: isInbox(name) });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  foldersCache = { t: Date.now(), v: out };
  return out;
}

// Ekran görüntülerinin kaydedileceği yerler, öncelik sırasıyla: seçilen klasör, sonra Resimler.
// Windows'un kendi ekran görüntüsü klasörü varsa o kullanılır; hepsi tek yerde toplanır.
function shotDirs(auto) {
  if (!app.isPackaged && process.env.PUSULA_CAP_DIR) return [process.env.PUSULA_CAP_DIR];
  const pics = known().pictures, win = path.join(pics, 'Screenshots');
  return [!auto && cfg.shotDir, fs.existsSync(win) ? win : path.join(pics, 'Ekran Görüntüleri'), pics].filter(Boolean);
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
const idxCfg = () => ({ roots: cfg.roots, excludeNames: cfg.excludeNames, excludePaths: cfg.excludePaths, noScan: !app.isPackaged && !!process.env.PUSULA_NOSCAN });
function statusPayload() {
  let count = 0;
  try { count = db.prepare('SELECT count(*) c FROM files').get().c || 0; } catch {}
  let docs = 0;
  try { docs = db.prepare('SELECT count(*) c FROM content WHERE ok=1').get().c; } catch {}
  return { ...indexStatus, count, docs };
}
const send = (w, ch, data) => { if (w && !w.isDestroyed()) w.webContents.send(ch, data); };

// ---------- pencereler ----------
function showMain(view) {
  freshen();
  if (!mainWin || mainWin.isDestroyed()) {
    mainWin = new BrowserWindow({
      width: 1240, height: 800, minWidth: 940, minHeight: 580, show: false, autoHideMenuBar: true,
      backgroundColor: '#00000000', backgroundMaterial: 'acrylic', title: 'Pusula', icon: ICON,
      webPreferences: guard.webPrefs(PRELOAD),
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
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, fullscreenable: false, icon: ICON,
    webPreferences: guard.webPrefs(PRELOAD),
  });
  radialWin.setAlwaysOnTop(true, 'screen-saver');
  radialWin.loadFile(path.join(UI, 'radial.html'));
  // Windows disk takılıp çıkarıldığında tüm üst düzey pencerelere WM_DEVICECHANGE gönderir (0x8000 takıldı, 0x8004 çıkarıldı).
  radialWin.hookWindowMessage(0x0219, (w) => { const k = Buffer.isBuffer(w) ? w.readUInt32LE(0) : Number(w); if (k === 0x8000 || k === 0x8004) queueSync(1500); });
  radialWin.on('blur', () => { if (!TEST) hideRadial(); });
  radialWin.on('close', (e) => { if (!quitting) { e.preventDefault(); hideRadial(); } });
}
function hideRadial() { if (radialWin && radialWin.isVisible()) { radialWin.hide(); send(radialWin, 'radial:hidden'); } }
function toggleRadial() {
  if (!radialWin) return;
  if (radialWin.isVisible()) return hideRadial();
  freshen();
  const pt = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea; // imlecin bulunduğu ekranın ortası
  radialWin.setBounds(wa); // tüm ekranı kaplayan saydam katman: imleç gizliyken pencereden çıkamaz
  send(radialWin, 'radial:show', { radial: cfg.radial, folders: myFolders(), known: known() });
  radialWin.setOpacity(0); radialWin.show(); radialWin.focus();
  setTimeout(() => { if (radialWin.isVisible()) radialWin.setOpacity(1); }, 45); // eski kare görünmesin
  // İmleci kilitle (gizli + sınırsız hareket). Kullanıcı hareketi sayılması için ana süreçten tetiklenir.
  setTimeout(() => radialWin.webContents.executeJavaScript('lockPointer()', true).catch(() => {}), 60);
}

function registerHotkey() {
  if (TEST) return true;
  globalShortcut.unregisterAll();
  let ok = false;
  try { ok = globalShortcut.register(cfg.hotkey, toggleRadial); } catch {}
  return ok;
}
function applyAutostart() {
  app.setLoginItemSettings({ openAtLogin: !!cfg.autostart, path: process.execPath, args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'] });
}

// ---------- sorgular ----------
const JUNK_EXT = new Set(['lnk', 'tmp', 'ini', 'log', 'db', 'dat', 'lock', 'bak', 'pyc', 'cache', 'url']);
// Değiştirilme tarihine göre son dosyalar (asistanın aracı bunu kullanır).
function recent({ kind, days, limit = 40 } = {}) {
  const after = days ? Date.now() - days * 864e5 : 0;
  let rows;
  if (kind && KINDS[kind]) {
    const exts = KINDS[kind];
    rows = db.prepare(`SELECT * FROM files WHERE is_dir=0 AND mtime>=? AND mtime<=? AND ext IN (${exts.map(() => '?').join(',')}) ORDER BY mtime DESC LIMIT ?`).all(after, Date.now() + 864e5, ...exts, limit);
  } else {
    rows = db.prepare("SELECT * FROM files WHERE is_dir=0 AND mtime>=? AND mtime<=? AND ext IS NOT NULL AND ext NOT IN ('log','tmp','db','ini','dat','lock','bak','json','pyc','cache','lnk','url') ORDER BY mtime DESC LIMIT ?").all(after, Date.now() + 864e5, limit);
  }
  return rows.map((r) => ({ path: r.path, name: r.name, parent: r.parent, is_dir: 0, size: r.size, mtime: r.mtime, kind: kindOf(r) }));
}
// Gerçekten son AÇILAN dosyalar: Windows'un "Son kullanılanlar" listesi ile Pusula'dan açılanlar birleştirilir.
let recentCache = { t: 0, rows: [] };
function recentOpened(limit = 40) {
  if (Date.now() - recentCache.t > 20000) {
    const seen = new Map();
    const add = (p, when) => { if (!p || !isLocal(p)) return; const k = p.toLowerCase(), cur = seen.get(k); if (!cur || cur.when < when) seen.set(k, { p, when }); };
    for (const u of usage.recent(60)) add(u.path, u.last);
    try {
      const dir = app.getPath('recent');
      const links = fs.readdirSync(dir).filter((n) => /\.lnk$/i.test(n)).map((n) => { const f = path.join(dir, n); try { return { f, t: fs.statSync(f).mtimeMs }; } catch { return null; } })
        .filter(Boolean).sort((a, b) => b.t - a.t).slice(0, 70);
      for (const l of links) { try { add(shell.readShortcutLink(l.f).target, l.t); } catch {} }
    } catch {}
    const rows = [];
    for (const { p, when } of [...seen.values()].sort((a, b) => b.when - a.when)) {
      if (rows.length >= 60) break;
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (st.isDirectory()) continue;
      const ext = path.extname(p).slice(1).toLowerCase();
      if (!ext || JUNK_EXT.has(ext)) continue;
      rows.push({ path: p, name: path.basename(p), parent: path.dirname(p), is_dir: 0, size: st.size, mtime: st.mtimeMs, opened: when, kind: kindOf({ is_dir: 0, ext }) });
    }
    if (rows.length < 12) { // yeni kurulumda liste boş kalmasın: son değişenlerle tamamla
      const have = new Set(rows.map((r) => r.path.toLowerCase()));
      for (const r of recent({ limit: 40 })) if (!have.has(r.path.toLowerCase()) && rows.length < 40) rows.push(r);
    }
    recentCache = { t: Date.now(), rows };
  }
  return recentCache.rows.slice(0, limit);
}
// Arama: süzgeç sözcükleri ayıklanır, sık açılanlar öne alınır. { rows, chips } döner.
function find(q, o = {}) {
  const limit = Math.min(o.limit || 60, 200);
  const pq = parseQuery(q, Array.isArray(o.off) ? o.off : []);
  const base = { limit, kind: o.kind, boost: usage.boost, ...pq.filters };
  const chips = pq.chips.filter((c) => !c.soft);
  const soft = pq.chips.find((c) => c.soft);
  let rows = [];
  if (soft && !pq.textNoType) { rows = search.browse({ ...base, ...pq.soft }); chips.push(soft); } // yalnızca tür: "video", "pdf geçen hafta"
  else {
    if (pq.text) rows = search(pq.text, base);
    else if (Object.keys(pq.filters).length) rows = search.browse(base);
    if (soft && rows.length < 5) { // tür sözcüğü dosya adında geçmiyorsa süzgeç olarak dene
      const have = new Set(rows.map((r) => r.path));
      const extra = search(pq.textNoType, { ...base, ...pq.soft }).filter((r) => !have.has(r.path));
      if (extra.length) { rows = rows.concat(extra); chips.push(soft); }
    }
  }
  return { rows: rows.slice(0, limit), chips: chips.map(({ id, label }) => ({ id, label })) };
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
  out.sort((a, b) => b.is_dir - a.is_dir || a.name.localeCompare(b.name, 'tr', { numeric: true }));
  return out;
}

// ---------- zamanlayıcı (10 dk'da bir hafif kontrol) ----------
const notify = (opts) => { if (TEST) return { on() {}, show() {} }; return new Notification(opts); };
async function runOrganizer(manual) {
  const r = await organizer.propose(manual);
  cfg.organizer.lastRun = new Date().toDateString(); saveCfg();
  if (r.proposed && cfg.organizer.auto && !manual) {
    const ids = organizer.list().filter((m) => m.status === 'pending').map((m) => m.id);
    const a = organizer.apply(ids);
    notify({ title: 'Pusula', body: `${a.ok} öğe düzenlendi. Geri almak için Düzenleyici'yi aç.` }).show();
  } else if (r.proposed && !manual) {
    const n = notify({ title: 'Pusula', body: `${r.proposed} öğe için düzenleme önerisi hazır.` });
    n.on('click', () => showMain('organizer')); n.show();
  }
  send(mainWin, 'organizer:changed');
  return r;
}
function tickSchedule() {
  probeDrives();
  const o = cfg.organizer, now = new Date();
  if (o.enabled && now.getHours() >= o.hour && o.lastRun !== now.toDateString()) runOrganizer(false).catch(() => { cfg.organizer.lastRun = now.toDateString(); saveCfg(); });
  indexer.postMessage({ type: 'rescan', force: false });
}

// ---------- ağır işler süreci ----------
// Disk haritası, temizlik ve belge metni ana süreçte çalışırsa pencere donar; isteğe bağlı açılan ayrı bir süreçte çalışırlar.
let worker = null, workerSeq = 0, workerIdle = null;
const workerWait = new Map();
function workerCall(cmd, ...args) {
  if (!worker) {
    worker = utilityProcess.fork(path.join(__dirname, 'worker.js'), [], { serviceName: 'Pusula hesaplayıcı' });
    worker.on('message', (m) => { const w = workerWait.get(m.id); if (!w) return; workerWait.delete(m.id); m.error ? w.reject(new Error(m.error)) : w.resolve(m.result); });
    worker.on('exit', () => { worker = null; for (const w of workerWait.values()) w.reject(new Error('hesaplayıcı kapandı')); workerWait.clear(); });
    worker.postMessage({ init: { dbPath: path.join(app.getPath('userData'), 'index.db'), roots: localRoots() } });
  } else if (cmd !== 'map' && cmd !== 'text') worker.postMessage({ id: 0, cmd: 'roots', args: [localRoots()] });
  clearTimeout(workerIdle);
  workerIdle = setTimeout(() => { if (worker && !workerWait.size) { try { worker.kill(); } catch {} } }, 120000); // boştayken bellek tutmasın
  return new Promise((resolve, reject) => { const id = ++workerSeq; workerWait.set(id, { resolve, reject }); worker.postMessage({ id, cmd, args }); });
}

// ---------- IPC ----------
function ipc() {
  const h = (ch, fn) => guard.handle(ch, (e, ...a) => fn(...a));
  h('search', (q, o) => search(q, { ...(o || {}), boost: usage.boost }));
  h('find', (q, o) => find(String(q || ''), o || {}));
  h('recent', (o) => (o && o.kind ? recent(o) : recentOpened((o && o.limit) || 40)));
  h('listDir', (dir, dirsOnly) => { const p = userPath(dir); return p ? listDir(p, dirsOnly).catch(() => []) : []; });
  h('status', () => statusPayload());
  h('home:get', () => ({
    folders: myFolders(),
    disks: localRoots().map((p) => { try { const s = fs.statfsSync(p); return { path: p, total: s.blocks * s.bsize, free: s.bfree * s.bsize }; } catch { return null; } }).filter(Boolean),
    pending: organizer.list().filter((m) => m.status === 'pending').length,
  }));
  h('map:get', (dir) => workerCall('map', String(dir)));
  h('clean:scan', () => workerCall('cleanScan'));
  h('clean:run', (ids) => workerCall('cleanRun', Array.isArray(ids) ? ids.map(String) : []));
  h('file:info', async (paths) => {
    const out = [];
    for (const p0 of (Array.isArray(paths) ? paths : []).slice(0, 12)) {
      const p = userPath(p0);
      try {
        if (!p) throw new Error('izin yok');
        const st = await fs.promises.stat(p);
        const o = { exists: true, is_dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs };
        if (!o.is_dir && isLocal(p)) { try { o.thumb = (await nativeImage.createThumbnailFromPath(p, { width: 96, height: 96 })).toDataURL(); } catch {} }
        out.push(o);
      } catch { out.push({ exists: false }); }
    }
    return out;
  });
  h('file:preview', async (p0) => {
    const p = path.resolve(String(p0));
    if (!isLocal(p)) return null;
    let st; try { st = await fs.promises.stat(p); } catch { return null; }
    const isDir = st.isDirectory(), ext = isDir ? null : path.extname(p).slice(1).toLowerCase();
    const o = { path: p, name: path.basename(p) || p, parent: path.dirname(p), is_dir: isDir ? 1 : 0, size: isDir ? null : st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs, ext, kind: kindOf({ is_dir: isDir, ext }) };
    if (isDir) { try { const es = await fs.promises.readdir(p); o.count = es.length; o.items = es.filter((n) => !/^(\.|\$|desktop\.ini$)/i.test(n)).slice(0, 12); } catch {} return o; }
    try { o.thumb = (await nativeImage.createThumbnailFromPath(p, { width: 720, height: 720 })).toDataURL(); } catch {}
    try { o.text = await workerCall('text', p); } catch {}
    return o;
  });
  h('upd:get', () => updater.get());
  h('upd:check', () => updater.check());
  h('upd:apply', () => updater.apply());
  h('upd:page', () => updater.openPage());
  h('open', (p0) => { const p = userPath(p0); if (!p) return 'izin yok'; usage.record(p); recentCache.t = 0; return shell.openPath(p); });
  h('reveal', (p0) => { const p = userPath(p0); if (p) shell.showItemInFolder(p); });
  // Dosyayı panoya "dosya olarak" koyar: Outlook, WhatsApp ya da bir klasöre yapıştırılabilir.
  h('copy:file', (paths) => new Promise((resolve) => {
    const list = (Array.isArray(paths) ? paths : [paths]).map(String).filter((p) => isLocal(p) && fs.existsSync(p)).slice(0, 50);
    if (!list.length) return resolve(false);
    // Dosya adları komut metnine yazılmaz (PowerShell ’ işaretini de tırnak sayar), ortam değişkeniyle geçer. "|" dosya adında bulunamaz.
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath ($env:PUSULA_YOLLAR -split '\\|')"], { windowsHide: true, env: { ...process.env, PUSULA_YOLLAR: list.join('|') } }, (err) => resolve(!err));
  }));
  h('copy:path', async (p) => { await clipboard.writeText(String(p)); return true; });
  h('dialog:folder', async (start) => {
    const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'], defaultPath: typeof start === 'string' ? start : undefined, title: 'Klasör seç' });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  });
  h('cfg:get', () => publicCfg());
  h('cfg:set', (patch) => {
    const str = (v) => typeof v === 'string', valid = { // yalnızca bu ayarlar ve bu biçimde kabul edilir
      roots: (v) => Array.isArray(v) && v.every((r) => r && str(r.path) && /^[a-z]:\\$/i.test(r.path)), hotkey: str, model: (v) => str(v) && /^claude-[\w.-]+$/.test(v), autostart: (v) => typeof v === 'boolean',
      organizer: (v) => !!v && typeof v === 'object', excludeNames: (v) => Array.isArray(v) && v.every(str), radial: (v) => Array.isArray(v) && v.length === 8, shotDir: str };
    patch = Object.fromEntries(Object.entries(patch || {}).filter(([k, v]) => Object.hasOwn(valid, k) && valid[k](v)));
    const oldHot = cfg.hotkey;
    for (const k of Object.keys(patch)) cfg[k] = k === 'organizer' ? { ...cfg.organizer, ...patch.organizer } : patch[k];
    if (!Array.isArray(cfg.radial) || cfg.radial.length !== 8) cfg.radial = RADIAL_DEFAULT;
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
  h('org:apply', (ids) => { const r = organizer.apply(ids); foldersCache.t = 0; send(mainWin, 'organizer:changed'); return r; });
  h('org:reject', (ids) => organizer.reject(ids));
  h('org:undo', (id) => organizer.undo(id));
  h('org:setDest', (id, dir) => organizer.setDest(Number(id), String(dir)));
  h('chat:reset', () => ai.reset());
  guard.handle('chat:send', (e, text) => {
    const wc = e.sender;
    ai.chat(String(text), (type, data) => { if (!wc.isDestroyed()) wc.send('chat:event', { type, data }); });
  });
  h('cap:start', () => { hideRadial(); return capture.start(); });
  h('radial:hide', () => hideRadial());
  h('main:show', (view) => { hideRadial(); showMain(view); });
  // Sürükle-bırak: sonuç satırı başka bir programa (Outlook, WhatsApp, InDesign…) dosya olarak bırakılabilir.
  const dragIcon = ICON.resize({ width: 40, height: 40, quality: 'best' });
  guard.listen('drag', (e, paths) => {
    const list = (Array.isArray(paths) ? paths : [paths]).map(String).filter((p) => isLocal(p) && fs.existsSync(p)).slice(0, 50);
    if (!list.length) return;
    try { e.sender.startDrag({ file: list[0], files: list, icon: capture.dragIcon(list[0]) || dragIcon }); } catch {}
  });
}

// Yalnızca geliştirme testi: gerçek ekran yerine hazır bir görüntü ve pencere listesi kullanır.
function fakeScreen() {
  if (app.isPackaged || !process.env.PUSULA_CAP_FAKE) return null;
  const f = () => nativeImage.createFromPath(path.join(process.env.PUSULA_CAP_FAKE, 'ekran.png'));
  f.windows = JSON.parse(fs.readFileSync(path.join(process.env.PUSULA_CAP_FAKE, 'pencereler.json'), 'utf8'));
  return f;
}

// ---------- başlangıç ----------
app.whenReady().then(async () => {
  guard.install();
  app.setAppUserModelId('com.pusula.app'); // kurulumun kısayoluyla aynı kimlik: görev çubuğu simgesi ve bildirimler doğru eşleşir
  loadCfg();
  if (!cfg.roots.length) { cfg.roots = (await detectDrives()) || [{ path: path.parse(os.homedir()).root, network: false, enabled: true }]; saveCfg(); }
  const dbPath = path.join(app.getPath('userData'), 'index.db');
  // İndeks bozulmuşsa (ör. iki kopya aynı anda yazdıysa) kenara alınır ve baştan kurulur; indeks yalnızca bir önbellektir.
  try { const t = open(dbPath); const ok = t.prepare('PRAGMA quick_check').get(); t.close(); if (!ok || ok.quick_check !== 'ok') throw new Error('bozuk'); }
  catch { for (const ext of ['', '-wal', '-shm']) { try { fs.renameSync(dbPath + ext, dbPath + ext + '.bozuk-' + Date.now()); } catch {} } }
  db = open(dbPath);
  userDb = openUser(path.join(app.getPath('userData'), 'user.db'), db); // geri alma kayıtları ve kullanım sayaçları indeksten ayrı durur
  usage = makeUsage(userDb);
  search = makeSearch(db);
  ai = makeAI({ getKey, getModel: () => cfg.model, search, recent, inIndex, fake: !app.isPackaged && !!process.env.PUSULA_FAKE_AI });
  organizer = makeOrganizer({ db: userDb, getCfg: () => cfg, ai, getFolders: () => { foldersCache.t = 0; return myFolders(); }, known });
  updater = makeUpdater({ repo: require('../package.json').updateRepo || '', onChange: (st) => send(mainWin, 'update:status', st) });
  capture = makeCapture({ UI, preload: PRELOAD, icon: ICON, getDir: () => shotDirs(), setDir: (d) => { cfg.shotDir = d; saveCfg(); send(mainWin, 'drives:changed'); }, test: TEST, fake: fakeScreen() });
  ipc();
  startIndexer();
  createRadial();
  const hotOk = registerHotkey();
  queueSync(1200); // kapalıyken takılmış diskler

  if (!TEST) {
    tray = new Tray(ICON.resize({ width: 32, height: 32, quality: 'best' }));
    tray.setToolTip('Pusula · ' + cfg.hotkey.replace('Control', 'Ctrl'));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Pusula\'yı aç', click: () => showMain() },
      { label: 'Hızlı menü', click: toggleRadial },
      { type: 'separator' },
      { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('click', () => showMain());
  }

  if (!process.argv.includes('--hidden')) showMain();
  if (!hotOk) notify({ title: 'Pusula', body: `${cfg.hotkey} kısayolu başka bir uygulamada kullanılıyor. Ayarlardan değiştir.` }).show();
  setInterval(tickSchedule, 10 * 60e3);
  if (updater.get().configured && !TEST) { setTimeout(() => updater.check(), 8000); setInterval(() => updater.check(), 6 * 3600e3); }

  if (TEST) require('./shot')({ dir: process.env.PUSULA_SHOT, getMain: () => mainWin, getRadial: () => radialWin, capture, toggleRadial, quit: () => { quitting = true; app.quit(); } });
});
app.on('second-instance', () => showMain());
app.on('window-all-closed', () => {});
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); try { indexer.kill(); } catch {} try { worker && worker.kill(); } catch {} });
