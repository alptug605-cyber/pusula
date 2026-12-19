// Kullanıcı verisi: düzenleyici geçmişi (geri alma kayıtları) ve hangi dosyanın ne sıklıkla açıldığı.
// İndeksten ayrı bir dosyada durur: indeks bozulup baştan kurulsa da bunlar kaybolmaz.
const { DatabaseSync } = require('node:sqlite');

function openUser(file, indexDb) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY, ts INTEGER, src TEXT, dst TEXT, reason TEXT, status TEXT, is_dir INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS usage(path TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
  `);
  // Tek seferlik aktarım: eski sürümler geçmişi indeks dosyasında tutuyordu.
  // Bekleyen eski öneriler aktarılmaz: Belgeler'e yönelikti, yeni düzenleyici farklı çalışıyor.
  if (!db.prepare("SELECT v FROM meta WHERE k='moved-from-index'").get()) {
    try {
      const rows = indexDb.prepare("SELECT ts,src,dst,reason,status FROM moves WHERE status IN ('applied','undone')").all();
      const ins = db.prepare('INSERT INTO moves(ts,src,dst,reason,status) VALUES(?,?,?,?,?)');
      db.exec('BEGIN'); for (const r of rows) ins.run(r.ts, r.src, r.dst, r.reason, r.status); db.exec('COMMIT');
    } catch { try { db.exec('ROLLBACK'); } catch {} }
    db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('moved-from-index','1')").run();
  }
  return db;
}

// Kullanım sayaçları: Pusula'dan açılan dosyalar aramada öne çıkar.
function makeUsage(db) {
  const map = new Map(db.prepare('SELECT path, n, last FROM usage').all().map((r) => [r.path.toLowerCase(), r]));
  const put = db.prepare('INSERT INTO usage(path,n,last) VALUES(?,1,?) ON CONFLICT(path) DO UPDATE SET n=n+1, last=excluded.last');
  function record(p) {
    const k = String(p).toLowerCase(), now = Date.now();
    try { put.run(String(p), now); } catch {}
    const cur = map.get(k);
    if (cur) { cur.n++; cur.last = now; } else map.set(k, { path: String(p), n: 1, last: now });
    if (map.size > 4000) { // en eskileri at
      const old = [...map.values()].sort((a, b) => a.last - b.last).slice(0, 800);
      for (const o of old) { map.delete(o.path.toLowerCase()); try { db.prepare('DELETE FROM usage WHERE path=?').run(o.path); } catch {} }
    }
  }
  // Açılma sayısı arttıkça yükselir, zamanla söner (30 günde yarıya iner). En fazla ~45 puan.
  function boost(p) {
    const u = map.get(String(p).toLowerCase());
    if (!u) return 0;
    const age = (Date.now() - u.last) / 864e5;
    return Math.min(45, 13 * Math.log2(1 + u.n)) * Math.pow(0.5, age / 30);
  }
  const recent = (limit = 40) => [...map.values()].sort((a, b) => b.last - a.last).slice(0, limit);
  return { record, boost, recent };
}

module.exports = { openUser, makeUsage };
