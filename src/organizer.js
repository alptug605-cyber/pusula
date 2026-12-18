// Düzenleyici ajan: dağınık bölgelerdeki (Masaüstü, İndirilenler) tek dosyalar için taşıma önerir.
// Güvenlik: asla silmez, asla üzerine yazmaz, klasörlere/projelere dokunmaz, her taşıma geri alınabilir.
const fs = require('node:fs');
const path = require('node:path');

const SKIP_EXT = new Set(['lnk', 'url', 'ini', 'tmp', 'crdownload', 'part', 'partial', 'download', 'db', 'sys']);
const MAX_PER_RUN = 150;

function makeOrganizer({ db, getCfg, ai }) {
  const ins = db.prepare('INSERT INTO moves(ts,src,dst,reason,status) VALUES(?,?,?,?,?)');
  const setStatus = db.prepare('UPDATE moves SET status=?, dst=? WHERE id=?');
  const byId = db.prepare('SELECT * FROM moves WHERE id=?');
  const pendingSrc = db.prepare("SELECT src FROM moves WHERE status='pending'");

  function looseFiles() {
    const o = getCfg().organizer;
    const already = new Set(pendingSrc.all().map((r) => r.src));
    const out = [];
    let skipped = 0;
    for (const zone of o.zones) {
      let ents;
      try { ents = fs.readdirSync(zone, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (!e.isFile()) continue; // klasörler proje olabilir: dokunma
        const ext = path.extname(e.name).slice(1).toLowerCase();
        if (SKIP_EXT.has(ext) || e.name.startsWith('.') || e.name.startsWith('~$') || e.name.toLowerCase() === 'desktop.ini') continue;
        const full = path.join(zone, e.name);
        if (already.has(full)) continue;
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        if (Date.now() - st.mtimeMs < o.minAgeHours * 3600e3) continue; // hâlâ üzerinde çalışılıyor olabilir
        if (out.length >= MAX_PER_RUN) { skipped++; continue; }
        out.push({ path: full, name: e.name, size: st.size, mtime: st.mtimeMs, zone: path.basename(zone) });
      }
    }
    return { items: out, skipped };
  }

  function folderTree(root) {
    const lines = [];
    const walk = (dir, depth, rel) => {
      if (depth > 2 || lines.length > 300) return;
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith('.') || e.name.startsWith('$')) continue;
        const r = rel ? rel + '\\' + e.name : e.name;
        lines.push(r);
        walk(path.join(dir, e.name), depth + 1, r);
      }
    };
    walk(root, 0, '');
    return lines.slice(0, 300).join('\n');
  }

  function safeDest(target, folder, name) {
    if (typeof folder !== 'string' || !folder.trim()) return null;
    const segs = folder.split(/[\\/]+/).map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim()).filter(Boolean);
    if (!segs.length || segs.length > 4 || segs.some((s) => s === '..' || s === '.')) return null;
    const dst = path.resolve(target, ...segs, name);
    const rel = path.relative(target, dst);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return dst;
  }

  async function propose() {
    const o = getCfg().organizer;
    const { items, skipped } = looseFiles();
    if (!items.length) return { proposed: 0, skipped };
    const moves = await ai.planMoves(items, folderTree(o.target), o.target);
    let n = 0;
    const used = new Set();
    for (const m of moves) {
      const it = items[m.id];
      if (!it || used.has(m.id)) continue;
      const dst = safeDest(o.target, m.folder, it.name);
      if (!dst || path.dirname(dst).toLowerCase() === path.dirname(it.path).toLowerCase()) continue;
      used.add(m.id);
      ins.run(Date.now(), it.path, dst, String(m.reason || '').slice(0, 200), 'pending');
      n++;
    }
    return { proposed: n, skipped };
  }

  function freeName(dst) {
    if (!fs.existsSync(dst)) return dst;
    const { dir, name, ext } = path.parse(dst);
    for (let i = 2; i < 1000; i++) {
      const c = path.join(dir, `${name} (${i})${ext}`);
      if (!fs.existsSync(c)) return c;
    }
    throw new Error('uygun ad bulunamadı');
  }

  function moveFile(src, dst) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    try { fs.renameSync(src, dst); } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL); // farklı sürücü: kopyala, doğrula, sonra kaynağı kaldır
      if (fs.statSync(dst).size !== fs.statSync(src).size) { fs.unlinkSync(dst); throw new Error('kopya doğrulanamadı'); }
      fs.unlinkSync(src);
    }
  }

  function apply(ids) {
    const res = { ok: 0, failed: [] };
    for (const id of ids) {
      const m = byId.get(id);
      if (!m || m.status !== 'pending') continue;
      try {
        if (!fs.existsSync(m.src)) throw new Error('kaynak artık yok');
        const dst = freeName(m.dst);
        moveFile(m.src, dst);
        setStatus.run('applied', dst, id);
        res.ok++;
      } catch (e) { setStatus.run('failed', m.dst, id); res.failed.push({ id, error: String(e.message || e) }); }
    }
    return res;
  }

  function reject(ids) { for (const id of ids) { const m = byId.get(id); if (m && m.status === 'pending') setStatus.run('rejected', m.dst, id); } }

  function undo(id) {
    const m = byId.get(id);
    if (!m || m.status !== 'applied') return { ok: false, error: 'geri alınamaz' };
    try {
      if (!fs.existsSync(m.dst)) throw new Error('dosya taşındığı yerde değil');
      if (fs.existsSync(m.src)) throw new Error('eski konumda aynı adlı dosya var');
      moveFile(m.dst, m.src);
      setStatus.run('undone', m.dst, id);
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }

  const list = () => db.prepare("SELECT * FROM moves WHERE status IN ('pending','applied','failed','undone') ORDER BY id DESC LIMIT 400").all();

  return { propose, apply, reject, undo, list };
}

module.exports = { makeOrganizer };
