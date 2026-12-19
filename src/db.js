// Ortak veritabanı katmanı: şema, normalizasyon ve arama.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const KINDS = {
  belge: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'csv', 'odt', 'ods', 'odp', 'key', 'pages', 'numbers'],
  gorsel: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'tif', 'tiff', 'heic', 'psd', 'ai', 'eps', 'raw', 'cr2', 'nef', 'fig', 'ico'],
  video: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'wmv', 'm4v', 'prproj', 'aep', 'mxf'],
  ses: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'wma'],
  arsiv: ['zip', 'rar', '7z', 'tar', 'gz', 'iso'],
  kod: ['js', 'ts', 'py', 'html', 'css', 'json', 'xml', 'cs', 'cpp', 'h', 'java', 'rs', 'go', 'sql', 'ps1', 'bat', 'sh', 'yml', 'yaml'],
  '3d': ['blend', 'fbx', 'obj', 'glb', 'gltf', 'stl', 'uasset', 'umap', 'max', 'c4d', 'ma', 'mb'],
  program: ['exe', 'msi', 'lnk', 'apk'],
};
const EXT2KIND = {};
for (const [k, list] of Object.entries(KINDS)) for (const e of list) EXT2KIND[e] = k;

function kindOf(row) {
  if (row.is_dir) return 'klasor';
  return EXT2KIND[row.ext || ''] || 'diger';
}

// Türkçe karakterleri ve büyük/küçük harfi katlar: "Sözleşme İÇİN" -> "sozlesme icin"
function norm(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
}

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=8000;
    CREATE TABLE IF NOT EXISTS files(
      id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, parent TEXT NOT NULL,
      name TEXT NOT NULL, nname TEXT NOT NULL, ext TEXT, is_dir INTEGER NOT NULL,
      size INTEGER, mtime INTEGER, gen INTEGER);
    CREATE INDEX IF NOT EXISTS idx_parent ON files(parent);
    CREATE INDEX IF NOT EXISTS idx_nname ON files(nname);
    CREATE INDEX IF NOT EXISTS idx_mtime ON files(is_dir, mtime);
    CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(nname, content='files', content_rowid='id', tokenize='trigram');
    CREATE TRIGGER IF NOT EXISTS files_ai AFTER INSERT ON files BEGIN
      INSERT INTO fts(rowid, nname) VALUES (new.id, new.nname); END;
    CREATE TRIGGER IF NOT EXISTS files_ad AFTER DELETE ON files BEGIN
      INSERT INTO fts(fts, rowid, nname) VALUES ('delete', old.id, old.nname); END;
    CREATE TABLE IF NOT EXISTS moves(
      id INTEGER PRIMARY KEY, ts INTEGER, src TEXT, dst TEXT, reason TEXT, status TEXT);
    CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS sizes(path TEXT PRIMARY KEY, size INTEGER, files INTEGER, mtime INTEGER, gen INTEGER);
    CREATE TABLE IF NOT EXISTS content(file_id INTEGER PRIMARY KEY, mtime INTEGER, ok INTEGER);
    CREATE VIRTUAL TABLE IF NOT EXISTS cfts USING fts5(body, tokenize='unicode61');
  `);
  return db;
}

function makeSearch(db) {
  const qFts = db.prepare(`SELECT f.* FROM fts JOIN files f ON f.id = fts.rowid
    WHERE fts MATCH ? ORDER BY f.mtime DESC LIMIT ?`);
  const qPrefix = db.prepare('SELECT * FROM files WHERE nname >= ? AND nname < ? LIMIT 800');
  const qContent = db.prepare(`SELECT f.*, snippet(cfts, 0, '', '', '…', 14) AS snip FROM cfts JOIN files f ON f.id = cfts.rowid
    WHERE cfts MATCH ? ORDER BY rank LIMIT ?`);
  const esc = (t) => '"' + t.replace(/"/g, '""') + '"';
  const now = () => Date.now();

  // Tarih, boyut ve uzantı süzgeçleri (query.js'in ürettiği alanlar).
  const passes = (r, o) => {
    if (o.after && (r.mtime || 0) < o.after) return false;
    if (o.before && (r.mtime || 0) > o.before) return false;
    if (o.dirs && !r.is_dir) return false;
    if (o.exts && (r.is_dir || !o.exts.includes(r.ext || ''))) return false;
    if (o.minSize && (r.is_dir || (r.size || 0) < o.minSize)) return false;
    if (o.maxSize && (r.is_dir || (r.size || 0) > o.maxSize)) return false;
    return true;
  };
  // Metin olmadan yalnızca süzgeçle listeleme: "pdf geçen hafta" gibi.
  function browse(o = {}) {
    const limit = Math.min(o.limit || 60, 300);
    const w = [], a = [];
    if (o.dirs) w.push('is_dir=1'); else w.push('is_dir=0');
    w.push('mtime >= ?', 'mtime <= ?'); a.push(o.after || 0, o.before || Date.now() + 864e5);
    let exts = o.exts || (o.kind && KINDS[o.kind]) || null;
    if (exts) { w.push(`ext IN (${exts.map(() => '?').join(',')})`); a.push(...exts); }
    else if (!o.dirs) w.push("ext IS NOT NULL AND ext NOT IN ('log','tmp','db','ini','dat','lock','bak','lnk','pyc','cache')");
    if (o.minSize) { w.push('size >= ?'); a.push(Math.floor(o.minSize)); }
    if (o.maxSize) { w.push('size <= ?'); a.push(Math.floor(o.maxSize)); }
    const order = o.minSize ? 'size DESC' : 'mtime DESC';
    let rows = [];
    try { rows = db.prepare(`SELECT * FROM files WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT ?`).all(...a, limit); } catch {}
    return rows.map((r) => ({ path: r.path, name: r.name, parent: r.parent, is_dir: r.is_dir, size: r.size, mtime: r.mtime, kind: kindOf(r), score: 0 }));
  }
  search.browse = browse;
  return search;
  function search(q, o = {}) {
    const limit = Math.min(o.limit || 60, 300);
    const nq = norm(q || '').trim();
    if (!nq) return [];
    const toks = nq.split(/\s+/);
    const long = toks.filter((t) => t.length >= 3);
    const rows = [];
    const seen = new Set();
    const add = (rs) => { for (const r of rs) if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); } };
    try {
      if (long.length) {
        add(qFts.all(long.map(esc).join(' AND '), 3000));
        if (long.length > 1 && rows.length < limit * 3) add(qFts.all(long.map(esc).join(' OR '), 3000));
      } else {
        add(qPrefix.all(nq, nq + '￿'));
      }
    } catch { return []; }
    const under = o.under ? norm(o.under) : null;
    const out = [];
    for (const r of rows) {
      const np = norm(r.path);
      if (!toks.every((t) => np.includes(t))) continue;
      if (under && !np.startsWith(under)) continue;
      const kind = kindOf(r);
      if (o.kind && o.kind !== kind) continue;
      if (!passes(r, o)) continue;
      let s = 0;
      const base = r.is_dir ? r.nname : r.nname.replace(/\.[^.]+$/, '');
      if (base === nq || r.nname === nq) s += 100;
      else if (r.nname.startsWith(nq)) s += 60;
      else if (r.nname.includes(nq)) s += 35;
      if (toks.every((t) => r.nname.includes(t))) s += 30;
      if (r.is_dir) s += 6;
      const ageDays = (now() - (r.mtime || 0)) / 864e5;
      s += Math.max(0, 20 - Math.log2(1 + ageDays) * 2);
      s -= Math.min(10, r.path.split(path.sep).length);
      s -= Math.min(8, r.name.length / 12);
      if (o.boost) s += o.boost(r.path); // sık ve yakın zamanda açılanlar öne çıkar
      out.push({ path: r.path, name: r.name, parent: r.parent, is_dir: r.is_dir, size: r.size, mtime: r.mtime, kind, score: s });
    }
    // İçerik eşleşmeleri: adında geçmese de metninde geçen belgeler (ad eşleşmelerinin altında sıralanır).
    if (o.content !== false) {
      const words = nq.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
      if (words.length && (words.length > 1 || words[0].length >= 3)) {
        let crow = [];
        try { crow = qContent.all(words.map((w) => '"' + w + '"*').join(' AND '), 40); } catch {}
        let rank = 0;
        for (const r of crow) {
          if (seen.has(r.id) && out.some((x) => x.path === r.path)) continue;
          const kind = kindOf(r);
          if (o.kind && o.kind !== kind) continue;
          if (under && !norm(r.path).startsWith(under)) continue;
          if (!passes(r, o)) continue;
          out.push({ path: r.path, name: r.name, parent: r.parent, is_dir: 0, size: r.size, mtime: r.mtime, kind, score: 18 - rank++ * 0.3, snippet: r.snip });
        }
      }
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  }
}

module.exports = { open, norm, kindOf, makeSearch, KINDS };
