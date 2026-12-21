// Güvenlik sınırı: pencereler yalnızca uygulamanın kendi sayfalarını gösterir, arka plana yalnızca onlar istek gönderebilir.
const { app, ipcMain, session } = require('electron');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const UI = path.join(__dirname, '..', 'ui');

// Adres, uygulamanın ui klasöründeki bir sayfa mı? (Türkçe karakterli ve boşluklu kullanıcı adlarında da doğru çalışsın diye yol olarak karşılaştırılır.)
function ownPage(url) {
  try { return path.dirname(fileURLToPath(String(url).split(/[?#]/)[0])).toLowerCase() === UI.toLowerCase(); } catch { return false; }
}
// İstek, uygulamanın kendi sayfasının ana çerçevesinden mi geliyor?
function trusted(e) { const f = e.senderFrame; return !!f && !f.parent && ownPage(f.url); }

// ipcMain.handle ve ipcMain.on yerine bunlar kullanılır; yabancı bir sayfadan gelen istek reddedilir.
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!trusted(e)) throw new Error('izin yok: ' + ch); return fn(e, ...a); });
const listen = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (trusted(e)) fn(e, ...a); });

// Tüm pencerelerin ortak ayarları. Electron'un varsayılanları da böyle; yanlışlıkla gevşemesin diye açıkça yazılır.
const webPrefs = (preload) => ({ preload, contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged });

// Sayfadan ayrılma, yeni pencere ve gömülü sayfa kapalı. İzinlerden yalnızca hızlı menünün kullandığı imleç kilidi verilir.
function install() {
  app.on('web-contents-created', (e, wc) => {
    wc.on('will-navigate', (ev) => ev.preventDefault());
    wc.on('will-redirect', (ev) => ev.preventDefault());
    wc.on('will-attach-webview', (ev) => ev.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  const ok = (wc, perm) => perm === 'pointerLock' && !!wc && ownPage(wc.getURL());
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ok(wc, perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ok(wc, perm));
}

module.exports = { UI, handle, listen, webPrefs, install };
