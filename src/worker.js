// Ağır işler için ayrı süreç: disk haritası hesabı ve temizlik taraması/silmesi.
// Bunlar ana süreçte çalışırsa pencere donar; burada çalışınca arayüz akıcı kalır.
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { makeDiskMap } = require('./diskmap');
const { makeCleaner } = require('./cleaner');
const { extractAny, CONTENT_EXT, MAX_FILE } = require('./extract');
const fs = require('node:fs');
const path = require('node:path');

try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
const port = process.parentPort;
let diskMap = null, cleaner = null, roots = [];

port.on('message', async (e) => {
  const { id, cmd, args, init } = e.data;
  if (init) {
    roots = init.roots;
    const db = new DatabaseSync(init.dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout=8000');
    diskMap = makeDiskMap(db);
    cleaner = makeCleaner({ getRoots: () => roots });
    return;
  }
  try {
    let result;
    if (cmd === 'roots') { roots = args[0]; result = true; }
    else if (cmd === 'map') result = diskMap.get(String(args[0]));
    else if (cmd === 'mapClear') { diskMap.clear(); result = true; }
    else if (cmd === 'text') { // önizleme için belge metninin başı
      const p = String(args[0]), ext = path.extname(p).slice(1).toLowerCase();
      result = '';
      if (CONTENT_EXT.includes(ext) && fs.statSync(p).size <= MAX_FILE) { const t = await extractAny(p, 1400); result = t && !t.startsWith('[') ? t : ''; }
    }
    else if (cmd === 'cleanScan') result = await cleaner.scan();
    else if (cmd === 'cleanRun') { result = await cleaner.run(args[0]); diskMap.clear(); }
    else throw new Error('bilinmeyen komut: ' + cmd);
    port.postMessage({ id, result });
  } catch (err) { port.postMessage({ id, error: String(err && err.message || err) }); }
});
