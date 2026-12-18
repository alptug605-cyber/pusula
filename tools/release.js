// Yayın dosyalarını üretir: dist/release/{latest.json, update.json, Pusula-Windows.zip}
// Kullanım: node tools/release.js "Sürüm notu" [--full] [--no-zip]
//   --full   : node_modules ya da Electron değiştiyse; uygulama kendini güncellemek yerine tam paketi indirtir.
//   --no-zip : yalnızca latest.json ve update.json üretir (hızlı).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'release');
const args = process.argv.slice(2);
const notes = args.find((a) => !a.startsWith('--')) || '';
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const files = [{ path: 'package.json', text: fs.readFileSync(path.join(root, 'package.json'), 'utf8') }];
for (const dir of ['src', 'ui']) {
  for (const name of fs.readdirSync(path.join(root, dir)).sort()) {
    const p = path.join(root, dir, name);
    if (fs.statSync(p).isFile()) files.push({ path: `${dir}/${name}`, text: fs.readFileSync(p, 'utf8') });
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({ version: pkg.version, files }));
fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify({ version: pkg.version, notes, date: new Date().toISOString().slice(0, 10), full: args.includes('--full') }, null, 2));
console.log(`v${pkg.version}: ${files.length} dosya, update.json ${(fs.statSync(path.join(out, 'update.json')).size / 1024).toFixed(0)} KB`);

const skipPack = args.includes('--installer-only');
if (!args.includes('--no-zip')) {
  // Kabuk kullanılmaz: cmd.exe "^" işaretini yutar ve --ignore desenleri node_modules içindeki dist klasörlerini de siler.
  const cli = path.join(root, 'node_modules', '@electron', 'packager', 'bin', 'electron-packager.mjs');
  execFileSync(process.execPath, [cli, '.', 'Pusula', '--platform=win32', '--arch=x64', '--out=dist', '--overwrite', '--no-asar', '--prune=true', '--ignore=^/dist', '--ignore=^/tools', '--ignore=^/build', '--ignore=^/README', '--ignore=^/OPTIMIZASYON', '--ignore=^/\\.git', '--icon=build/icon.ico', `--app-version=${pkg.version}`, '--win32metadata.CompanyName=Pusula', '--win32metadata.FileDescription=Pusula'], { cwd: root, stdio: 'inherit' });
  if (!fs.existsSync(path.join(root, 'dist', 'Pusula-win32-x64', 'resources', 'app', 'node_modules', '@anthropic-ai', 'sdk', 'package.json'))) throw new Error('Paket eksik: bağımlılıklar kopyalanmamış.');
  // Kurulum programı: paketlenmiş klasörü NSIS ile sarar (kullanıcıya özel kurulum, yönetici izni istemez).
  // makensis 260 karakterden uzun yolları açamaz; proje klasörü geçici bir sürücü harfine bağlanır.
  const drv = ['W:', 'V:', 'U:', 'T:'].find((d) => !fs.existsSync(d + '\\'));
  execFileSync('subst', [drv, root]);
  try { execFileSync(process.execPath, [drv + '\\node_modules\\electron-builder\\cli.js', '--win', 'nsis', '--prepackaged', 'dist\\Pusula-win32-x64', '--publish', 'never'], { cwd: drv + '\\', stdio: 'inherit' }); }
  finally { execFileSync('subst', [drv, '/D']); }
  fs.copyFileSync(path.join(root, 'dist', 'installer', 'Pusula-Setup.exe'), path.join(out, 'Pusula-Setup.exe'));
  console.log(`Pusula-Setup.exe ${(fs.statSync(path.join(out, 'Pusula-Setup.exe')).size / 1048576).toFixed(0)} MB`);
  const zip = path.join(out, 'Pusula-Windows.zip');
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${path.join(root, 'dist', 'Pusula-win32-x64')}' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
  console.log(`Pusula-Windows.zip ${(fs.statSync(zip).size / 1048576).toFixed(0)} MB`);
}
