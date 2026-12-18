// Tam tarama ölçümü: indeksleyiciyle aynı yürüyüş (readdir + stat), veritabanına yazmadan.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const cfg = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'pusula', 'config.json'), 'utf8'));
const exNames = new Set(cfg.excludeNames.map((s) => s.toLowerCase()));
const exPaths = cfg.excludePaths.map((s) => s.toLowerCase());
const exDir = (n, f) => { const l = n.toLowerCase(); if (exNames.has(l) || l.startsWith('$') || l.startsWith('.')) return true; const fl = f.toLowerCase(); return exPaths.some((p) => fl === p || fl.startsWith(p + '\\')); };
for (const r of cfg.roots.filter((r) => r.enabled)) {
  const t0 = Date.now(); let dirs = 0, files = 0; const stack = [r.path];
  while (stack.length) {
    const d = stack.pop(); let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    dirs++;
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const full = d.endsWith('\\') ? d + e.name : d + '\\' + e.name;
      if (e.isDirectory()) { if (!exDir(e.name, full)) stack.push(full); }
      else if (e.isFile()) { try { fs.statSync(full); files++; } catch {} }
    }
  }
  console.log(`${r.path} ${((Date.now() - t0) / 1000).toFixed(1)} sn | ${dirs} klasör, ${files} dosya`);
}
const u = process.resourceUsage(); console.log(`CPU: ${((u.userCPUTime + u.systemCPUTime) / 1e6).toFixed(1)} sn`);
