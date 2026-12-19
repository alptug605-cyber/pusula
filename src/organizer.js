// Düzenleyici: yanlış yerde duran dosya ve klasörler için "Klasörlerim"den (Masaüstünde duran klasörler ve
// klasör kısayolları) birine taşıma önerir. Nerede arar: Masaüstündeki dağınık dosyalar, "Ayıklanacak" klasörü,
// Klasörlerim'in en üst seviyesinde açıkta duran dosyalar, İndirilenler, Belgeler, Resimler ve kullanıcı klasörünün kökü.
// Güvenlik: asla silmez, asla üzerine yazmaz, yalnızca öneri hazırlar; uygulanan her taşıma geri alınabilir.
const fs = require('node:fs');
const path = require('node:path');

const SKIP_EXT = new Set(['lnk', 'url', 'ini', 'tmp', 'crdownload', 'part', 'partial', 'download', 'db', 'sys', 'exe', 'msi', 'msix', 'appinstaller', 'log', 'dmp']);
const MAX_PER_RUN = 120;
const isInbox = (name) => /^00(\s|$)|ay[ıi]klanacak|gelen kutusu|d[üu]zenlenecek|inbox/i.test(name);
const low = (s) => String(s).toLocaleLowerCase('tr');
const hidden = (n) => n.startsWith('.') || n.startsWith('~$') || n.startsWith('$') || /^(desktop\.ini|thumbs\.db)$/i.test(n);

function makeOrganizer({ db, getCfg, ai, getFolders, known }) {
  const ins = db.prepare('INSERT INTO moves(ts,src,dst,reason,status,is_dir) VALUES(?,?,?,?,?,?)');
  const setStatus = db.prepare('UPDATE moves SET status=?, dst=? WHERE id=?');
  const byId = db.prepare('SELECT * FROM moves WHERE id=?');
  const pending = db.prepare("SELECT * FROM moves WHERE status='pending'");
  const readDir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

  // Kaynağı artık yerinde olmayan bekleyen öneriler düşer.
  function dropStale() { for (const m of pending.all()) if (!fs.existsSync(m.src)) setStatus.run('stale', m.dst, m.id); }

  // Yeri sorgulanacak öğeler. manual: kullanıcı "Şimdi tara" dediyse yeni inen dosyalar da dahil edilir.
  function candidates(manual) {
    const o = getCfg().organizer, k = known();
    const minAge = (manual ? 0.03 : o.minAgeHours) * 3600e3;
    const folders = getFolders();
    const mine = new Set(folders.map((f) => low(f.path)));
    const already = new Set(pending.all().map((r) => low(r.src)));
    const out = []; let skipped = 0;
    const push = (it) => { if (already.has(low(it.path))) return; if (out.length >= MAX_PER_RUN) { skipped++; return; } out.push(it); };
    const file = (dir, e, where) => {
      const ext = path.extname(e.name).slice(1).toLowerCase();
      if (SKIP_EXT.has(ext) || hidden(e.name)) return;
      const full = path.join(dir, e.name);
      let st; try { st = fs.statSync(full); } catch { return; }
      if (Date.now() - st.mtimeMs < minAge) return; // hâlâ iniyor ya da üzerinde çalışılıyor olabilir
      push({ path: full, name: e.name, is_dir: 0, size: st.size, mtime: st.mtimeMs, where });
    };
    const folder = (dir, e, where) => {
      if (hidden(e.name) || e.isSymbolicLink()) return;
      const full = path.join(dir, e.name);
      if (mine.has(low(full)) || [...mine].some((m) => m.startsWith(low(full) + path.sep))) return; // Klasörlerim'in kendisi ya da üstü
      let st; try { st = fs.statSync(full); } catch { return; }
      if (Date.now() - st.mtimeMs < minAge) return;
      const kids = readDir(full).filter((x) => !hidden(x.name));
      if (!kids.length) return;
      push({ path: full, name: e.name, is_dir: 1, size: 0, mtime: st.mtimeMs, where, count: kids.length, kids: kids.slice(0, 6).map((x) => x.name) });
    };
    const scan = (dir, where, withDirs) => { for (const e of readDir(dir)) { if (e.isFile()) file(dir, e, where); else if (withDirs && e.isDirectory()) folder(dir, e, where); } };

    scan(k.desktop, 'Masaüstü', false);
    for (const f of folders.filter((x) => isInbox(x.name))) {
      for (const e of readDir(f.path)) {
        if (e.isFile()) file(f.path, e, f.name);
        else if (e.isDirectory() && !hidden(e.name)) scan(path.join(f.path, e.name), f.name + '\\' + e.name, true); // bir alt seviye: içindekiler tek tek
      }
    }
    for (const f of folders.filter((x) => !isInbox(x.name))) scan(f.path, f.name + ' (açıkta)', false);
    scan(k.downloads, 'İndirilenler', true);
    scan(k.documents, 'Belgeler', false);
    scan(k.pictures, 'Resimler', false);
    scan(k.home, 'Kullanıcı klasörü', false);
    return { items: out, skipped, folders };
  }

  // Modele gösterilen düzen: her üst klasör ve iki seviye altı.
  function folderTree(folders) {
    const lines = [];
    for (const f of folders) {
      if (isInbox(f.name)) continue;
      lines.push(f.name);
      const walk = (dir, rel, depth) => {
        if (depth > 2 || lines.length > 420) return;
        for (const e of readDir(dir)) {
          if (!e.isDirectory() || e.isSymbolicLink() || hidden(e.name)) continue;
          lines.push(rel + '\\' + e.name);
          walk(path.join(dir, e.name), rel + '\\' + e.name, depth + 1);
        }
      };
      walk(f.path, f.name, 1);
    }
    return lines.slice(0, 420).join('\n');
  }

  // Modelin verdiği göreli hedefi gerçek yola çevirir; Klasörlerim'in dışına çıkamaz.
  function resolveDest(folders, dest, it) {
    if (typeof dest !== 'string' || !dest.trim()) return null;
    const segs = dest.split(/[\\/]+/).map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim()).filter(Boolean);
    if (!segs.length || segs.length > 5 || segs.some((s) => s === '..' || s === '.')) return null;
    const first = segs.shift();
    const f = folders.find((x) => low(x.name) === low(first)) || folders.find((x) => low(x.name).startsWith(low(first) + ' '));
    if (!f || isInbox(f.name)) return null;
    const dir = path.resolve(f.path, ...segs);
    const rel = path.relative(f.path, dir);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    if (low(dir) === low(path.dirname(it.path))) return null; // zaten orada
    if (it.is_dir && (low(dir) === low(it.path) || low(dir).startsWith(low(it.path) + path.sep))) return null; // kendi içine taşınamaz
    return path.join(dir, it.name);
  }

  async function propose(manual) {
    dropStale();
    const { items, skipped, folders } = candidates(manual);
    if (!folders.filter((f) => !isInbox(f.name)).length) return { proposed: 0, skipped: 0, noFolders: true };
    if (!items.length) return { proposed: 0, skipped, scanned: 0 };
    const moves = await ai.planMoves(items, folderTree(folders));
    let n = 0;
    const used = new Set();
    for (const m of moves) {
      const it = items[m.id];
      if (!it || used.has(m.id)) continue;
      const dst = resolveDest(folders, m.dest, it);
      if (!dst) continue;
      used.add(m.id);
      ins.run(Date.now(), it.path, dst, String(m.reason || '').slice(0, 200), 'pending', it.is_dir ? 1 : 0);
      n++;
    }
    return { proposed: n, skipped, scanned: items.length };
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

  function move(src, dst, isDir) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    try { fs.renameSync(src, dst); } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      if (isDir) throw new Error('klasör başka bir sürücüye taşınamıyor');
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
        move(m.src, dst, !!m.is_dir);
        setStatus.run('applied', dst, id);
        res.ok++;
      } catch (e) { setStatus.run('failed', m.dst, id); res.failed.push({ id, error: String(e.message || e) }); }
    }
    return res;
  }

  function reject(ids) { for (const id of ids) { const m = byId.get(id); if (m && m.status === 'pending') setStatus.run('rejected', m.dst, id); } }

  // Kullanıcı önerilen hedefi beğenmezse başka bir klasör seçebilir.
  function setDest(id, dir) {
    const m = byId.get(id);
    if (!m || m.status !== 'pending') return false;
    try { if (!fs.statSync(dir).isDirectory()) return false; } catch { return false; }
    if (m.is_dir && (low(dir) === low(m.src) || low(dir).startsWith(low(m.src) + path.sep))) return false;
    setStatus.run('pending', path.join(dir, path.basename(m.src)), id);
    return true;
  }

  function undo(id) {
    const m = byId.get(id);
    if (!m || m.status !== 'applied') return { ok: false, error: 'geri alınamaz' };
    try {
      if (!fs.existsSync(m.dst)) throw new Error('öğe taşındığı yerde değil');
      if (fs.existsSync(m.src)) throw new Error('eski konumda aynı adlı öğe var');
      move(m.dst, m.src, !!m.is_dir);
      setStatus.run('undone', m.dst, id);
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }

  function list() {
    dropStale();
    return db.prepare("SELECT * FROM moves WHERE status IN ('pending','applied','failed','undone') ORDER BY id DESC LIMIT 400").all();
  }

  return { propose, apply, reject, undo, list, setDest, candidates };
}

module.exports = { makeOrganizer, isInbox };
