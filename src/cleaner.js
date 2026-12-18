// Temizlik: yalnızca kendiliğinden yeniden oluşan önbellek ve geçici dosyalar.
// Kural: önce tara (hiçbir şey silinmez), kullanıcı seçer, sonra sil. Kayıt defterine, programlara,
// belgelere ve İndirilenler'e dokunulmaz. Bağlantılar (junction/symlink) izlenmez; kullanımdaki dosyalar atlanır.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const DAY = 864e5;
const tick = () => new Promise((r) => setImmediate(r));
const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => path.join(p, e.name)); } catch { return []; } };
const exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

function running() {
  return new Promise((res) => execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 8e6 }, (e, out) => res(e ? '' : String(out).toLowerCase())));
}

// Her kategori: silinecek kök klasörler (kökün kendisi silinmez) ve isteğe bağlı dosya süzgeci.
function categories(localRoots) {
  const L = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const R = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const chromium = (base) => dirs(base).filter((d) => /^(default|profile \d+)$/i.test(path.basename(d)))
    .flatMap((d) => [path.join(d, 'Cache'), path.join(d, 'Code Cache'), path.join(d, 'GPUCache')]);
  const adobeDisk = [path.join(L, 'Temp', 'Adobe'), path.join(R, 'Adobe')]
    .flatMap((b) => dirs(b).flatMap((d) => [d, ...dirs(d)])).flatMap((d) => dirs(d)).filter((d) => /^disk cache/i.test(path.basename(d)));
  return [
    { id: 'temp', label: 'Geçici dosyalar', desc: 'Kullanıcı Temp klasöründe 3 günden eski dosyalar.', on: true,
      roots: [os.tmpdir()], keep: (st) => Date.now() - st.mtimeMs < 3 * DAY,
      skip: new Set(adobeDisk.map((d) => d.toLowerCase())) }, // Adobe disk önbelleği kendi kaleminde sayılır
    { id: 'adobe', label: 'Adobe medya önbelleği', desc: 'After Effects ve Premiere önbellekleri. Projeler ilk açılışta önizlemeyi yeniden üretir.', on: true,
      procs: ['afterfx.exe', 'adobe premiere pro.exe', 'adobe media encoder.exe'], lockMsg: 'Adobe programı açık; önce kapat.',
      roots: [path.join(R, 'Adobe', 'Common', 'Media Cache Files'), path.join(R, 'Adobe', 'Common', 'Media Cache'), path.join(R, 'Adobe', 'Common', 'Peak Files'), ...adobeDisk] },
    { id: 'browser', label: 'Tarayıcı önbelleği', desc: 'Chrome ve Edge önbelleği. Şifreler, oturumlar ve geçmiş etkilenmez; tarayıcı açıksa bir kısmı atlanır.', on: true,
      roots: [...chromium(path.join(L, 'Google', 'Chrome', 'User Data')), ...chromium(path.join(L, 'Microsoft', 'Edge', 'User Data'))] },
    { id: 'dumps', label: 'Çökme dökümleri ve hata raporları', desc: 'Programların çökünce bıraktığı döküm dosyaları.', on: true,
      roots: [path.join(L, 'CrashDumps'), path.join(L, 'Microsoft', 'Windows', 'WER', 'ReportArchive'), path.join(L, 'Microsoft', 'Windows', 'WER', 'ReportQueue')] },
    { id: 'thumbs', label: 'Küçük resim önbelleği', desc: 'Windows’un klasör önizlemeleri; kendiliğinden yeniden oluşur. Kullanımdaki dosyalar atlanır.', on: false,
      roots: [path.join(L, 'Microsoft', 'Windows', 'Explorer')], only: (name) => /^(thumbcache|iconcache)_.*\.db$/i.test(name), flat: true },
    { id: 'recycle', label: 'Geri dönüşüm kutusu', desc: 'Kutudaki her şey kalıcı olarak silinir.', on: false, recycle: true,
      roots: localRoots.map((r) => path.join(r, '$Recycle.Bin')) },
  ].map((c) => ({ ...c, roots: [...new Set(c.roots)].filter(exists) }));
}

// Kökün altındaki silinebilir dosyaları dolaşır; fn(full, st) her biri için çağrılır.
async function eachFile(c, fn) {
  let n = 0;
  for (const root of c.roots) {
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (e.isSymbolicLink()) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { if (!c.flat && !(c.skip && c.skip.has(full.toLowerCase()))) stack.push(full); continue; }
        if (!e.isFile() || (c.only && !c.only(e.name))) continue;
        let st; try { st = fs.statSync(full); } catch { continue; }
        if (c.keep && c.keep(st)) continue;
        fn(full, st, root);
      }
      if (++n % 40 === 0) await tick();
    }
  }
}

// Boşalan alt klasörleri aşağıdan yukarı kaldırır; kök klasör yerinde kalır.
async function pruneEmpty(root) {
  const all = []; const stack = [root]; let n = 0;
  while (stack.length) {
    const d = stack.pop();
    for (const s of dirs(d)) { all.push(s); stack.push(s); }
    if (++n % 40 === 0) await tick();
  }
  for (const d of all.reverse()) { try { fs.rmdirSync(d); } catch {} }
}

function makeCleaner({ getRoots }) {
  let busy = false;
  const cats = () => categories(getRoots());

  async function scan() {
    const procs = await running();
    const out = [];
    for (const c of cats()) {
      let size = 0, files = 0;
      await eachFile(c, (f, st) => { size += st.size; files++; });
      const locked = c.procs && c.procs.some((p) => procs.includes('"' + p + '"')) ? c.lockMsg : '';
      out.push({ id: c.id, label: c.label, desc: c.desc, on: c.on && !locked && size > 0, size, files, locked, where: c.roots.slice(0, 6) });
    }
    return out;
  }

  async function run(ids) {
    if (busy) return { error: 'Temizlik zaten sürüyor.' };
    busy = true;
    const res = { freed: 0, deleted: 0, skipped: 0 };
    try {
      const procs = await running();
      for (const c of cats()) {
        if (!ids.includes(c.id)) continue;
        if (c.procs && c.procs.some((p) => procs.includes('"' + p + '"'))) continue;
        if (c.recycle) {
          let size = 0, files = 0;
          await eachFile(c, (f, st) => { size += st.size; files++; });
          const ok = await new Promise((r) => execFile('powershell.exe', ['-NoProfile', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'], { windowsHide: true }, (e) => r(!e)));
          if (ok) { res.freed += size; res.deleted += files; } else res.skipped += files;
          continue;
        }
        const list = [];
        await eachFile(c, (f, st, root) => list.push([f, st.size, root]));
        let n = 0;
        for (const [f, size, root] of list) {
          // Son güvenlik: yalnızca kategori kökünün içindeki dosyalar silinir.
          if (!path.resolve(f).toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep)) { res.skipped++; continue; }
          try { fs.unlinkSync(f); res.freed += size; res.deleted++; } catch { res.skipped++; }
          if (++n % 200 === 0) await tick();
        }
        if (!c.flat) for (const root of c.roots) await pruneEmpty(root);
      }
    } finally { busy = false; }
    return res;
  }

  return { scan, run };
}

module.exports = { makeCleaner };
