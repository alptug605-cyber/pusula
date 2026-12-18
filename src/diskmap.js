// Disk haritası: indeksteki boyutlardan bir klasörün alt öğelerini (iki seviye) toplar.
// Diske dokunmaz; yalnızca indeks veritabanını okur.
const fs = require('node:fs');
const { kindOf } = require('./db');

const MAX_KIDS = 14; // her kutunun içinde gösterilecek en büyük alt öğe sayısı
const TTL = 20000;

function makeDiskMap(db) {
  const q = db.prepare('SELECT path, is_dir, ext, size, mtime FROM files WHERE path >= ? AND path < ?');
  const qs = db.prepare('SELECT path, size, files, mtime FROM sizes WHERE path >= ? AND path < ?');
  const qs1 = db.prepare('SELECT path, size, files, mtime FROM sizes WHERE path = ?');
  const cache = new Map();

  const blank = (name, p, isDir) => ({ name, path: p, is_dir: isDir ? 1 : 0, size: 0, files: 0, dirs: 0, mtime: 0, cats: {} });
  const add = (n, size, kind, mtime, cnt = 1) => { n.size += size; n.files += cnt; n.cats[kind] = (n.cats[kind] || 0) + size; if (mtime > n.mtime) n.mtime = mtime; };
  const top = (cats) => { let k = 'diger', m = -1; for (const c in cats) if (cats[c] > m) { m = cats[c]; k = c; } return k; };

  function get(dir) {
    const base = dir.endsWith('\\') ? dir : dir + '\\';
    const hit = cache.get(base);
    if (hit && Date.now() - hit.t < TTL) return hit.v;

    const root = blank(dir, dir, true);
    const l1 = new Map();
    // rel: taban klasöre göre yol. Ölçülmüş (aranmayan) klasörler, içinde tek bir toplam varmış gibi eklenir.
    const put = (rel, isDirRow, size, kind, mt, cnt) => {
      const i = rel.indexOf('\\');
      const n1 = i < 0 ? rel : rel.slice(0, i);
      let a = l1.get(n1);
      if (!a) { a = blank(n1, base + n1, i >= 0 || isDirRow); a.kids = new Map(); l1.set(n1, a); }
      if (isDirRow) { root.dirs++; if (i >= 0) a.dirs++; else a.is_dir = 1; return; }
      add(root, size, kind, mt, cnt);
      if (i < 0) { add(a, size, kind, mt, cnt); a.kind = kind; return; }
      a.is_dir = 1;
      add(a, size, kind, mt, cnt);
      const rest = rel.slice(i + 1);
      const j = rest.indexOf('\\');
      const n2 = rest === '' ? 'bu klasördeki dosyalar' : j < 0 ? rest : rest.slice(0, j);
      let b = a.kids.get(n2);
      if (!b) { b = blank(n2, rest === '' ? a.path : a.path + '\\' + n2, rest !== '' && j >= 0); a.kids.set(n2, b); }
      add(b, size, kind, mt, cnt);
    };
    const hi = base + '\uffff';
    for (const r of q.iterate(base, hi)) put(r.path.slice(base.length), !!r.is_dir, r.size || 0, r.is_dir ? null : kindOf(r), r.mtime || 0, 1);
    let measured = 0;
    for (const r of qs.iterate(base, hi)) {
      const rel = r.path.slice(base.length);
      put(rel, true, 0, null, 0, 0);
      if (r.size > 0) { put(rel + '\\', false, r.size, 'sistem', r.mtime || 0, r.files || 0); measured += r.size; }
    }
    const own = qs1.get(base.slice(0, -1));
    if (own && own.size > 0) { put('bu klasördeki dosyalar', false, own.size, 'sistem', own.mtime || 0, own.files || 0); measured += own.size; }

    const children = [...l1.values()].sort((x, y) => y.size - x.size);
    for (const c of children) {
      if (c.is_dir) c.kind = top(c.cats);
      const kids = [...c.kids.values()].sort((x, y) => y.size - x.size);
      const shown = kids.slice(0, MAX_KIDS).filter((k) => k.size > 0).map((k) => ({ name: k.name, path: k.path, is_dir: k.is_dir, size: k.size, kind: k.is_dir ? top(k.cats) : top(k.cats) }));
      const restSize = kids.slice(MAX_KIDS).reduce((s, k) => s + k.size, 0);
      if (restSize > 0) shown.push({ name: `+${kids.length - MAX_KIDS} öğe`, path: c.path, is_dir: 1, size: restSize, kind: 'kucuk' });
      c.kids = shown;
      delete c.cats;
    }

    const v = { path: dir, size: root.size, files: root.files, dirs: root.dirs, mtime: root.mtime, cats: root.cats, measured, children: children.slice(0, 500), more: Math.max(0, children.length - 500) };
    if (/^[A-Za-z]:\\?$/.test(dir)) {
      try { const s = fs.statfsSync(base); v.disk = { total: s.blocks * s.bsize, free: s.bfree * s.bsize }; } catch {}
    }
    cache.set(base, { t: Date.now(), v });
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return v;
  }
  return { get, clear: () => cache.clear() };
}

module.exports = { makeDiskMap };
