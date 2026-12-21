// Arka plan indeksleyici (ayrı süreç, en düşük öncelik).
// İlk tarama + olay tabanlı izleme (ReadDirectoryChangesW) — boştayken CPU kullanmaz.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open, norm } = require('./db');
const { extractAny, CONTENT_EXT, MAX_FILE } = require('./extract');

try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch {}

const port = process.parentPort;
let db, upsert, delOne, delRange, sweep, putSize, sweepSizes, getMeta, setMeta, hasPath;
let cfg = { roots: [], excludeNames: [], excludePaths: [] };
let exNames = new Set();
let exPaths = [];
let watchers = [];
let scanning = false;
let queue = [];
let total = 0;

const post = (m) => port.postMessage(m);

function excludedName(name) {
  const l = name.toLowerCase();
  // '.' ile başlayanlar: araç ayar dosyaları ve macOS'un "._" artıkları
  return exNames.has(l) || l.startsWith('$') || l.startsWith('~$') || l.startsWith('.') || l === 'desktop.ini' || l === 'thumbs.db';
}
function excludedDir(name, full) {
  const l = name.toLowerCase();
  if (exNames.has(l) || l.startsWith('$') || l.startsWith('.')) return true;
  const fl = full.toLowerCase();
  return exPaths.some((p) => fl === p || fl.startsWith(p + '\\'));
}
function pathExcluded(full) {
  const fl = full.toLowerCase();
  if (exPaths.some((p) => fl === p || fl.startsWith(p + '\\'))) return true;
  const segs = full.split(path.sep);
  for (let i = 1; i < segs.length - 1; i++) {
    const l = segs[i].toLowerCase();
    if (exNames.has(l) || l.startsWith('$') || l.startsWith('.')) return true;
  }
  const last = segs[segs.length - 1].toLowerCase();
  return last.startsWith('~$') || last.startsWith('$') || last.startsWith('.');
}

function rowFor(full, st) {
  const name = path.basename(full);
  const isDir = st.isDirectory() ? 1 : 0;
  const ext = isDir ? null : (path.extname(name).slice(1).toLowerCase() || null);
  return [full, path.dirname(full), name, norm(name), ext, isDir, isDir ? null : st.size, Math.floor(st.mtimeMs)];
}

const tick = () => new Promise((r) => setImmediate(r));

async function walk(root, gen, skipped) {
  const stack = [root];
  let batch = [];
  let dirs = 0;
  const flush = () => {
    if (!batch.length) return;
    db.exec('BEGIN');
    try { for (const r of batch) upsert.run(...r, gen); db.exec('COMMIT'); } catch { try { db.exec('ROLLBACK'); } catch {} }
    total += batch.length;
    batch = [];
  };
  while (stack.length) {
    const dir = stack.pop();
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const full = dir.endsWith(path.sep) ? dir + e.name : dir + path.sep + e.name;
      if (e.isDirectory()) {
        if (excludedDir(e.name, full)) { if (skipped) skipped.push(full); continue; }
        batch.push([full, dir, e.name, norm(e.name), null, 1, null, 0]);
        stack.push(full);
      } else if (e.isFile()) {
        if (excludedName(e.name)) continue;
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        const ext = path.extname(e.name).slice(1).toLowerCase() || null;
        batch.push([full, dir, e.name, norm(e.name), ext, 0, st.size, Math.floor(st.mtimeMs)]);
      }
    }
    if (batch.length >= 2000) flush();
    if (++dirs % 50 === 0) {
      await tick();
      if (dirs % 500 === 0) post({ type: 'progress', scanning: true, current: dir, added: total });
    }
  }
  flush();
}

// Aramaya girmeyen klasörlerin (Windows, Program Files, AppData, node_modules…) yalnızca boyutunu ölçer.
// Dosya adları kaydedilmez; disk haritası için klasör başına bir toplam satırı tutulur.
// Ayrıntı derinliği: sistem klasörleri ve AppData için 3 seviye, diğerleri için tek toplam.
async function measure(dirs, gen) {
  let n = 0;
  for (const top of dirs) {
    const tl = top.toLowerCase();
    const cap = path.basename(tl) === 'appdata' || exPaths.some((p) => tl === p || tl.startsWith(p + '\\')) ? 3 : 0;
    const rows = new Map();
    const stack = [[top, 0, null]];
    while (stack.length) {
      const [dir, depth, up] = stack.pop();
      let row = up;
      if (depth <= cap) { row = { size: 0, files: 0, mtime: 0 }; rows.set(dir, row); }
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (e.isSymbolicLink()) continue;
        const full = dir + path.sep + e.name;
        if (e.isDirectory()) stack.push([full, depth + 1, row]);
        else if (e.isFile()) {
          let st; try { st = fs.statSync(full); } catch { continue; }
          row.size += st.size; row.files++; if (st.mtimeMs > row.mtime) row.mtime = Math.floor(st.mtimeMs);
        }
      }
      if (++n % 50 === 0) { await tick(); if (n % 2000 === 0) post({ type: 'progress', scanning: true, current: dir, added: total }); }
    }
    db.exec('BEGIN');
    try { for (const [p, r] of rows) putSize.run(p, r.size, r.files, r.mtime, gen); db.exec('COMMIT'); } catch { try { db.exec('ROLLBACK'); } catch {} }
  }
}

function rangeOf(dir) {
  const p = dir.endsWith(path.sep) ? dir : dir + path.sep;
  return [p, p.slice(0, -1) + ']']; // ']' = '\' + 1
}

async function scanRoot(root, network) {
  if (!fs.existsSync(root)) return; // sürücü takılı değil: mevcut indeks korunur
  const gen = Date.now();
  const skipped = [];
  await walk(root, gen, skipped);
  if (!fs.existsSync(root)) return; // tarama sürerken disk çıkarıldı: görülemeyen dosyalar indeksten silinmesin
  const [a, b] = rangeOf(root);
  sweep.run(gen, a, b);
  setMeta.run('scan:' + root, String(gen));
  if (!network) { // ağ sürücülerinde boyut ölçümü yapılmaz
    await measure(skipped, gen);
    sweepSizes.run(gen, a, b);
    setMeta.run('sizes:' + root, String(gen));
  }
}

let again = false;
// fresh: Pusula açıldığında çağrılır; izlenmeyen USB disklerin listesi 15 dakikadan eskiyse yenilenir.
async function scanAll(force, fresh) {
  if (scanning) { again = true; return; }
  scanning = true;
  total = 0;
  for (const r of cfg.roots) {
    const last = Number(getMeta.get('scan:' + r.path)?.v || 0);
    const maxAge = fresh && r.usb ? 15 * 60e3 : 22 * 3600e3; // tam tarama günde bir; aradaki değişiklikleri izleyici anında yakalar
    const sized = r.network || getMeta.get('sizes:' + r.path); // boyut ölçümü hiç yapılmadıysa bir kez tara
    if (!force && sized && Date.now() - last < maxAge) continue;
    post({ type: 'progress', scanning: true, current: r.path, added: total });
    try { await scanRoot(r.path, r.network); } catch (e) { post({ type: 'log', msg: String(e) }); }
  }
  scanning = false;
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
  post({ type: 'progress', scanning: false, added: total });
  if (again) { again = false; return scanAll(false, fresh); } // bu sırada yeni bir disk eklenmiş olabilir
  contentPass();
}

// ---- içerik indeksi: belgelerin metni (ilk 20 bin karakter) aranabilir olur ----
let contentBusy = false;
const CONTENT_CHARS = 20000;
async function contentPass() {
  if (contentBusy || scanning) return;
  contentBusy = true;
  try {
    db.exec('DELETE FROM cfts WHERE rowid IN (SELECT file_id FROM content WHERE file_id NOT IN (SELECT id FROM files))');
    db.exec('DELETE FROM content WHERE file_id NOT IN (SELECT id FROM files)');
    const skip = [process.env.OneDrive, process.env.OneDriveCommercial].filter(Boolean).map((s) => s.toLowerCase() + '\\'); // buluttaki dosyaları indirtmemek için
    const net = cfg.roots.filter((r) => r.network).map((r) => r.path.toLowerCase());
    // Takılı olmayan disklerin belgeleri atlanır; "okunamadı" diye işaretlenirse bir daha hiç denenmezdi.
    const offline = () => cfg.roots.filter((r) => !r.network && !fs.existsSync(r.path)).map((r) => rangeOf(r.path));
    const pick = (off) => db.prepare(`SELECT f.id, f.path, f.mtime FROM files f LEFT JOIN content c ON c.file_id = f.id
      WHERE f.is_dir = 0 AND f.ext IN (${CONTENT_EXT.map((e) => `'${e}'`).join(',')}) AND f.size > 0 AND f.size <= ${MAX_FILE}
      AND (c.file_id IS NULL OR c.mtime != f.mtime) ${off.map(() => 'AND NOT (f.path >= ? AND f.path < ?)').join(' ')} LIMIT 300`).all(...off.flat());
    const delC = db.prepare('DELETE FROM cfts WHERE rowid = ?');
    const insC = db.prepare('INSERT INTO cfts(rowid, body) VALUES(?, ?)');
    const mark = db.prepare('INSERT INTO content(file_id, mtime, ok) VALUES(?,?,?) ON CONFLICT(file_id) DO UPDATE SET mtime=excluded.mtime, ok=excluded.ok');
    let done = 0, errs = 0;
    for (;;) {
      const batch = pick(offline());
      if (!batch.length || scanning) break;
      for (const f of batch) {
        const pl = f.path.toLowerCase();
        let text = '';
        if (!skip.some((s) => pl.startsWith(s)) && !net.some((s) => pl.startsWith(s))) {
          try { text = await extractAny(f.path, CONTENT_CHARS); } catch (e) { if (!fs.existsSync(path.parse(f.path).root)) break; if (errs++ < 3) post({ type: 'log', msg: 'içerik okunamadı: ' + f.path + ' :: ' + (e && e.stack || e) }); }
        }
        try {
          delC.run(f.id);
          if (text && !text.startsWith('[')) insC.run(f.id, norm(text));
          mark.run(f.id, f.mtime, text ? 1 : 0);
        } catch {}
        if (++done % 25 === 0) { post({ type: 'progress', content: true, contentDone: done }); await tick(); }
      }
    }
  } catch (e) { post({ type: 'log', msg: 'content: ' + e }); }
  contentBusy = false;
  post({ type: 'progress', content: false });
}

// ---- izleme ----
const pending = new Set();
let flushTimer = null;
let overflow = false;

function onEvent(base, fn) {
  if (!fn) return;
  const full = path.join(base, fn);
  if (pathExcluded(full)) return;
  if (pending.size > 8000) { overflow = true; return; }
  pending.add(full);
  if (!flushTimer) flushTimer = setTimeout(flushEvents, 2000);
}

async function flushEvents() {
  flushTimer = null;
  if (scanning) { flushTimer = setTimeout(flushEvents, 5000); return; }
  const items = [...pending];
  pending.clear();
  const newDirs = [];
  db.exec('BEGIN');
  try {
    for (const full of items) {
      let st = null;
      try { st = fs.lstatSync(full); } catch {}
      if (st && !st.isSymbolicLink() && (st.isFile() || st.isDirectory())) {
        if (st.isDirectory() && !hasPath.get(full)) newDirs.push(full);
        upsert.run(...rowFor(full, st), Date.now());
      } else if (!st) {
        if (!fs.existsSync(path.parse(full).root)) continue; // disk çıkarıldı, dosya silinmedi
        delOne.run(full);
        const [a, b] = rangeOf(full);
        delRange.run(a, b);
      }
    }
    db.exec('COMMIT');
  } catch { try { db.exec('ROLLBACK'); } catch {} }
  for (const d of newDirs) { try { await walk(d, Date.now()); } catch {} }
  if (overflow) { overflow = false; scanAll(true); }
  post({ type: 'changed' });
  contentPass();
}

function watchPoints(root) {
  // Sistem sürücüsünde AppData/Windows gürültüsünü dinlememek için alt klasörlere böl.
  const home = os.homedir();
  const sysDrive = path.parse(home).root.toLowerCase();
  if (root.toLowerCase() !== sysDrive) return [root];
  const pts = [];
  const kids = (dir, skip) => {
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.isDirectory() || e.isSymbolicLink()) continue;
        const full = path.join(dir, e.name);
        if (excludedDir(e.name, full) || skip.includes(e.name.toLowerCase())) continue;
        pts.push(full);
      }
    } catch {}
  };
  kids(root, ['users']);
  kids(home, []);
  return pts;
}

let rewatchTimer = null;
function shallowPoints(root) {
  const home = os.homedir();
  if (root.toLowerCase() !== path.parse(home).root.toLowerCase()) return [];
  return [root, path.dirname(home), home];
}
function startWatch() {
  for (const w of watchers) { try { w.close(); } catch {} }
  watchers = [];
  for (const r of cfg.roots) {
    // USB diskler izlenmez: açık tutulan klasör, Windows'un "güvenli çıkar" demesini engeller. Onlar takılınca ve Pusula açılınca taranır.
    if (r.network || r.usb || !fs.existsSync(r.path)) continue;
    for (const p of watchPoints(r.path)) {
      try {
        const w = fs.watch(p, { recursive: true }, (ev, fn) => onEvent(p, fn));
        w.on('error', () => { try { w.close(); } catch {} });
        watchers.push(w);
      } catch {}
    }
    // Sistem sürücüsü alt klasörlere bölündüğü için, sonradan açılan üst düzey klasörler (ör. C:\Yeni) izlenmez.
    // Kök ve kullanıcı klasörü ayrıca yüzeysel izlenir: yeni klasör görülünce indekslenir ve izleme listesi yenilenir.
    for (const p of shallowPoints(r.path)) {
      try {
        const w = fs.watch(p, { recursive: false }, (ev, fn) => { onEvent(p, fn); if (!rewatchTimer) rewatchTimer = setTimeout(() => { rewatchTimer = null; startWatch(); }, 6000); });
        w.on('error', () => { try { w.close(); } catch {} });
        watchers.push(w);
      } catch {}
    }
  }
}

port.on('message', (e) => {
  const m = e.data;
  if (m.type === 'init') {
    db = open(m.dbPath);
    upsert = db.prepare(`INSERT INTO files(path,parent,name,nname,ext,is_dir,size,mtime,gen) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET size=excluded.size, mtime=excluded.mtime, gen=excluded.gen`);
    delOne = db.prepare('DELETE FROM files WHERE path = ?');
    delRange = db.prepare('DELETE FROM files WHERE path >= ? AND path < ?');
    sweep = db.prepare('DELETE FROM files WHERE gen < ? AND path >= ? AND path < ?');
    putSize = db.prepare('INSERT INTO sizes(path,size,files,mtime,gen) VALUES(?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET size=excluded.size, files=excluded.files, mtime=excluded.mtime, gen=excluded.gen');
    sweepSizes = db.prepare('DELETE FROM sizes WHERE gen < ? AND path >= ? AND path < ?');
    getMeta = db.prepare('SELECT v FROM meta WHERE k = ?');
    setMeta = db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
    hasPath = db.prepare('SELECT 1 FROM files WHERE path = ?');
  }
  if (m.type === 'init' || m.type === 'config') {
    cfg = m.cfg;
    cfg.roots = cfg.roots.filter((r) => r.enabled);
    exNames = new Set(cfg.excludeNames.map((s) => s.toLowerCase()));
    exPaths = cfg.excludePaths.map((s) => s.toLowerCase().replace(/\\+$/, ''));
    startWatch();
    if (!cfg.noScan) scanAll(false); // noScan: yalnızca geliştirme testlerinde
  }
  if (m.type === 'arrived') { for (const p of m.paths) setMeta.run('scan:' + p, '0'); scanAll(false); } // yeniden takılan disk: başka bilgisayarda değişmiş olabilir
  if (m.type === 'fresh' && !cfg.noScan) scanAll(false, true);
  if (m.type === 'rescan' && (m.force || !cfg.noScan)) scanAll(!!m.force);
});
