// Ekran görüntüsü: ekran o anki haliyle dondurulur, üstünde pencere / alan / tam ekran seçilir.
// Sonuç PNG olarak kaydedilir, panoya kopyalanır ve sağ altta sürüklenebilir küçük bir kartta gösterilir.
// Pencerelerin yeri Windows'tan (EnumWindows + DWM) okunur; okunamazsa alan ve tam ekran yine çalışır.
const { BrowserWindow, desktopCapturer, screen, clipboard, ClipboardItem, nativeImage, shell, dialog } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const guard = require('./guard');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const two = (n) => String(n).padStart(2, '0');

// ---------- Windows yardımcıları ----------
const CS_LIST = `
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Diagnostics;
public static class PusulaWin {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, X, B; }
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int r, int s);
  static string Clean(string s) { return (s ?? "").Replace('\\t', ' ').Replace('\\r', ' ').Replace('\\n', ' ').Trim(); }
  static string App(uint pid, Dictionary<uint, string> cache) {
    string n; if (cache.TryGetValue(pid, out n)) return n;
    n = "";
    try { var p = Process.GetProcessById((int)pid); n = p.ProcessName; try { var d = p.MainModule.FileVersionInfo.FileDescription; if (!string.IsNullOrWhiteSpace(d)) n = d; } catch {} } catch {}
    cache[pid] = n; return n;
  }
  public static string List() {
    var o = new StringBuilder(); var cache = new Dictionary<uint, string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLong(h, -20); if ((ex & 0x80) != 0 || (ex & 0x20) != 0) return true;
      int ck; if (DwmGetWindowAttribute(h, 14, out ck, 4) == 0 && ck != 0) return true;
      var c = new StringBuilder(128); GetClassName(h, c, 128); var cn = c.ToString();
      if (cn == "Progman" || cn == "WorkerW" || cn == "Shell_TrayWnd" || cn == "Shell_SecondaryTrayWnd") return true;
      R r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0 || r.X - r.L < 40 || r.B - r.T < 30) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256); if (t.Length == 0) return true;
      uint p; GetWindowThreadProcessId(h, out p); var a = App(p, cache);
      o.Append(string.Join("\\t", new string[] { h.ToInt64().ToString(), r.L.ToString(), r.T.ToString(), (r.X - r.L).ToString(), (r.B - r.T).ToString(), IsZoomed(h) ? "1" : "0", Clean(a), Clean(t.ToString()) })).Append('\\n');
      return true; }, IntPtr.Zero);
    return o.ToString();
  }
}`;
// Üstü başka pencereyle kapalı bir pencerenin kendi görüntüsünü alır (PrintWindow).
const CS_PRINT = `
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class PusulaPrint {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, X, B; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
  public static bool Save(long hw, string file) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var h = new IntPtr(hw); R w, f; if (!GetWindowRect(h, out w) || DwmGetWindowAttribute(h, 9, out f, 16) != 0) return false;
    using (var b = new Bitmap(w.X - w.L, w.B - w.T, PixelFormat.Format32bppRgb)) {
      using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); var ok = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!ok) return false; }
      var cut = Rectangle.Intersect(new Rectangle(f.L - w.L, f.T - w.T, f.X - f.L, f.B - f.T), new Rectangle(0, 0, b.Width, b.Height));
      if (cut.Width < 10 || cut.Height < 10) return false;
      int first = b.GetPixel(cut.X + cut.Width / 2, cut.Y + cut.Height / 2).ToArgb(); bool same = true; // boş (tek renk) çıktıysa kullanma
      for (int i = 1; i < 24 && same; i++) for (int j = 1; j < 24 && same; j++) if (b.GetPixel(cut.X + cut.Width * i / 24, cut.Y + cut.Height * j / 24).ToArgb() != first) same = false;
      if (same) return false;
      using (var o = b.Clone(cut, PixelFormat.Format24bppRgb)) o.Save(file, ImageFormat.Png);
      return true;
    }
  }
}`;
function ps(script, env) {
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ' + script], { windowsHide: true, encoding: 'utf8', maxBuffer: 4e6, timeout: 9000, env: { ...process.env, ...env } }, (e, out) => resolve(e ? '' : out)));
}
// Görünür pencereler, en üstteki ilk sırada. Koordinatlar fiziksel piksel.
async function listWindows() {
  const out = await ps(`Add-Type -TypeDefinition @'\n${CS_LIST}\n'@; [PusulaWin]::List()`);
  return out.split('\n').map((l) => l.replace(/\r$/, '').split('\t')).filter((f) => f.length === 8).map((f) => {
    // Mağaza uygulamalarında süreç adı hep aynıdır (ApplicationFrameHost); pencere başlığı daha anlamlı.
    const app = /application ?frame ?host/i.test(f[6]) ? f[7] : f[6] || f[7];
    return { hwnd: f[0], x: +f[1], y: +f[2], width: +f[3], height: +f[4], max: f[5] === '1', app, title: f[7] };
  });
}
async function printWindow(hwnd) {
  const file = path.join(os.tmpdir(), `pusula-pencere-${process.pid}-${Date.now()}.png`);
  try {
    const ok = await ps(`Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'\n${CS_PRINT}\n'@; [PusulaPrint]::Save(${BigInt(hwnd)}, $env:PUSULA_DOSYA)`, { PUSULA_DOSYA: file });
    if (!/true/i.test(ok)) return null;
    const img = nativeImage.createFromBuffer(fs.readFileSync(file));
    return img.isEmpty() ? null : img;
  } catch { return null; } finally { try { fs.unlinkSync(file); } catch {} }
}
const handleOf = (w) => { try { const b = w.getNativeWindowHandle(); return (b.length >= 8 ? b.readBigUInt64LE() : BigInt(b.readUInt32LE())).toString(); } catch { return ''; } };
const inter = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), r = Math.min(a.x + a.width, b.x + b.width), t = Math.min(a.y + a.height, b.y + b.height); return r > x && t > y ? { x, y, width: r - x, height: t - y } : null; };

// Görüntüyü panoya koyar. Hata verse de kaydı ve kartı engellemez; sonuç kartta doğru yazsın diye başarı döner.
async function copyImage(png) {
  try { await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]); return true; } catch (e) { console.log('[ekran görüntüsü] kopyalanamadı:', e && e.message); return false; }
}

function makeCapture({ UI, preload, icon, getDir, setDir, test, fake }) {
  const live = !test || !!process.env.PUSULA_CAP_VISIBLE; // geliştirme testinde pano ve görünür kart yalnızca istenince kullanılır
  let session = null;       // seçim sürerken: { views, wins }
  let card = null, cardTimer = null;
  const shots = new Map();  // id -> { file, scale, displayId }
  let seq = 0;
  const editors = new Map(); // webContents.id -> { id, dirty, win }

  const page = (win, name) => win.loadFile(path.join(UI, name));
  const px = (d) => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) });
  async function grabAll(displays) { // aynı boyuttaki ekranlar tek çağrıda alınır
    if (fake) return displays.map(fake);
    const got = new Map();
    for (const d of displays) {
      const size = px(d), key = size.width + 'x' + size.height;
      if (!got.has(key)) got.set(key, await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size }).catch(() => []));
    }
    return displays.map((d) => { const src = got.get(px(d).width + 'x' + px(d).height), s = src.find((x) => String(x.display_id) === String(d.id)) || (displays.length === 1 ? src[0] : null); return s && !s.thumbnail.isEmpty() ? s.thumbnail : null; });
  }

  async function start() {
    if (session) return false;
    const me = session = { views: [], wins: [], done: false };
    hideCard();
    const winsP = fake ? Promise.resolve(fake.windows || []) : listWindows();
    const cursor = screen.getCursorScreenPoint(), here = screen.getDisplayNearestPoint(cursor).id;
    const displays = screen.getAllDisplays();
    // Kaplama pencereleri gizliyken hazırlanır; bu sırada ekran yakalanır. Böylece seçim ekranı beklemeden açılır.
    const made = displays.map((d) => {
      const win = new BrowserWindow({
        ...d.bounds, show: false, frame: false, thickFrame: false, roundedCorners: false, resizable: false, movable: false, minimizable: false, maximizable: false,
        alwaysOnTop: true, skipTaskbar: true, hasShadow: false, enableLargerThanScreen: true, backgroundColor: '#000000', title: 'Pusula ekran görüntüsü', icon,
        webPreferences: guard.webPrefs(preload),
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setBounds(d.bounds); // oluşturulurken görev çubuğunun üstünde kesilebiliyor; ekranın tamamı kaplanmalı
      if (test) { win.setOpacity(0); win.setIgnoreMouseEvents(true); } // testte kullanıcının ekranını kapatma
      win.on('blur', () => setTimeout(() => { if (session === me && !test && !me.views.some((x) => !x.win.isDestroyed() && x.win.isFocused())) cancel(); }, 160)); // başka programa geçilirse vazgeç
      win.on('closed', () => { if (session === me && !me.done) cancel(); });
      const v = { win, d, img: null, loaded: page(win, 'cap-select.html').catch(() => {}) };
      me.views.push(v);
      return v;
    });
    await wait(110); // hızlı menü ekrandan tamamen kalksın
    const imgs = await grabAll(displays);
    if (session !== me) return false;
    if (!imgs.some(Boolean)) { cancel(); return false; }
    made.forEach((v, i) => { v.img = imgs[i]; if (v.img) v.scale = v.img.getSize().width / v.d.bounds.width; });
    me.views = made.filter((v) => v.img);
    for (const v of made) if (!v.img) { v.win.removeAllListeners('closed'); v.win.destroy(); }
    await Promise.all(me.views.map(async (v) => {
      await v.loaded;
      if (session !== me || v.win.isDestroyed()) return;
      v.win.webContents.send('cap:init', { img: 'data:image/jpeg;base64,' + v.img.toJPEG(94).toString('base64'), scale: v.scale, cursor: v.d.id === here ? { x: cursor.x - v.d.bounds.x, y: cursor.y - v.d.bounds.y } : null });
    }));
    const own = new Set(me.views.map((v) => handleOf(v.win)));
    winsP.then((ws) => {
      if (session !== me) return;
      me.wins = ws.filter((w) => !own.has(w.hwnd));
      for (const v of me.views) {
        const list = me.wins.map((w) => { const dip = fake ? w : screen.screenToDipRect(null, w); const r = inter(dip, v.d.bounds); return r && { hwnd: w.hwnd, label: w.app, max: w.max, x: r.x - v.d.bounds.x, y: r.y - v.d.bounds.y, w: r.width, h: r.height }; }).filter(Boolean);
        if (!v.win.isDestroyed()) v.win.webContents.send('cap:windows', list);
      }
    });
    return true;
  }
  const viewOf = (e) => session && session.views.find((v) => !v.win.isDestroyed() && v.win.webContents === e.sender);
  function closeViews(s) { s.done = true; for (const v of s.views) if (!v.win.isDestroyed()) v.win.destroy(); }
  function cancel() { const s = session; if (!s) return; session = null; closeViews(s); }

  async function pick(e, sel) {
    const v = viewOf(e); if (!v || !sel) return;
    const s = session; session = null; // ikinci seçim kabul edilmez
    const size = v.img.getSize(), kx = size.width / (sel.W || v.d.bounds.width), ky = size.height / (sel.H || v.d.bounds.height);
    const x = Math.max(0, Math.round(sel.x * kx)), y = Math.max(0, Math.round(sel.y * ky));
    const rect = { x, y, width: Math.min(size.width - x, Math.round(sel.w * kx)), height: Math.min(size.height - y, Math.round(sel.h * ky)) };
    closeViews(s);
    if (rect.width < 2 || rect.height < 2) return;
    const box = (w) => (fake ? w : screen.screenToDipRect(null, w));
    let img = null, label = 'Tam ekran';
    if (sel.kind === 'window') {
      const i = s.wins.findIndex((w) => w.hwnd === String(sel.hwnd)), w = s.wins[i];
      label = w ? w.app : 'Pencere';
      if (w && !fake) { // üstü kapalıysa ya da ekran dışına taşıyorsa pencerenin kendisinden al
        const whole = inter(w, screen.dipToScreenRect(null, v.d.bounds));
        if (s.wins.slice(0, i).some((o) => inter(o, w)) || !whole || whole.width < w.width - 4 || whole.height < w.height - 4) img = await printWindow(w.hwnd);
      }
    } else if (sel.kind === 'area') { // alanın ortasındaki pencerenin adı dosya adına girer: sonra aramada bulunur
      const cx = v.d.bounds.x + sel.x + sel.w / 2, cy = v.d.bounds.y + sel.y + sel.h / 2;
      const w = s.wins.find((o) => { const b = box(o); return cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height; });
      label = w ? w.app : 'Alan';
    }
    if (!img) img = v.img.crop(rect);
    const png = img.toPNG(), shot = store(png, label, v.d.scaleFactor, v.d.id);
    const copied = live && await copyImage(png);
    if (shot) { shot.copied = copied; showCard(shot); }
    else dialog.showErrorBox('Pusula', copied ? 'Ekran görüntüsü kaydedilemedi, ama panoya kopyalandı. Ayarlar’dan kayıt klasörünü kontrol et.' : 'Ekran görüntüsü kaydedilemedi. Ayarlar’dan kayıt klasörünü kontrol et.');
    return shot;
  }

  // ---------- kaydetme ----------
  const freeFile = (dir, name) => { const { name: n, ext } = path.parse(name); let f = path.join(dir, name); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${n} (${i})${ext}`); return f; };
  function store(png, label, scale, displayId) {
    const d = new Date(), clean = String(label).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48).replace(/[. ]+$/, '') || 'Ekran';
    const name = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())} ${clean}.png`;
    for (const dir of getDir()) { // ilk yer yazılamıyorsa (ör. disk takılı değil) sıradaki denenir
      let file;
      try { fs.mkdirSync(dir, { recursive: true }); file = freeFile(dir, name); fs.writeFileSync(file, png, { flag: 'wx' }); } catch { continue; }
      const shot = { id: ++seq, file, scale, displayId, copied: false };
      shots.set(shot.id, shot);
      return shot;
    }
    return null;
  }

  // ---------- sağ alttaki kart ----------
  function hideCard() { clearTimeout(cardTimer); if (card && !card.isDestroyed()) card.destroy(); card = null; }
  const armCard = (ms) => { clearTimeout(cardTimer); if (!test) cardTimer = setTimeout(hideCard, ms); };
  function showCard(shot) {
    hideCard();
    const d = screen.getAllDisplays().find((x) => x.id === shot.displayId) || screen.getPrimaryDisplay();
    const W = 276, H = 236, a = d.workArea;
    // focusable:false: kart açılınca yazdığın programdan çıkmazsın, hemen Ctrl+V yapabilirsin
    const win = card = new BrowserWindow({ x: a.x + a.width - W - 4, y: a.y + a.height - H - 4, width: W, height: H, show: false, frame: false, transparent: true, resizable: false, movable: false, focusable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, title: 'Pusula önizleme', icon, webPreferences: guard.webPrefs(preload) });
    win.setAlwaysOnTop(true, 'pop-up-menu');
    page(win, 'cap-card.html').then(() => {
      if (win.isDestroyed()) return;
      win.webContents.send('cap:card', cardData(shot));
      if (!live) { win.setOpacity(0); win.setIgnoreMouseEvents(true); }
      win.showInactive(); armCard(10000);
    }).catch(() => {});
  }
  const cardData = (shot) => ({ id: shot.id, file: shot.file, dir: path.basename(path.dirname(shot.file)) || path.dirname(shot.file), copied: shot.copied, img: thumb(shot, 520) });
  const thumb = (shot, w) => { const i = nativeImage.createFromPath(shot.file), s = i.getSize(); return (s.width > w ? i.resize({ width: w, quality: 'best' }) : i).toDataURL(); };
  // Sürüklerken imlecin yanında görünen küçük resim (yalnızca bu oturumda alınan görüntüler için).
  function dragIcon(file) {
    const shot = [...shots.values()].find((s) => s.file === file); if (!shot) return null;
    const i = nativeImage.createFromPath(file), s = i.getSize(); if (!s.width) return null;
    return s.width >= s.height ? i.resize({ width: Math.min(s.width, 160) }) : i.resize({ height: Math.min(s.height, 160) });
  }

  // ---------- işaretleme penceresi ----------
  function edit(id) {
    const shot = shots.get(Number(id)); if (!shot || !fs.existsSync(shot.file)) return false;
    hideCard();
    const d = screen.getAllDisplays().find((x) => x.id === shot.displayId) || screen.getPrimaryDisplay();
    const s = nativeImage.createFromPath(shot.file).getSize(), w = s.width / shot.scale, h = s.height / shot.scale;
    const a = d.workArea, W = Math.round(Math.min(a.width * 0.9, Math.max(880, w + 64))), H = Math.round(Math.min(a.height * 0.9, Math.max(420, h + 150)));
    const win = new BrowserWindow({ x: Math.round(a.x + (a.width - W) / 2), y: Math.round(a.y + (a.height - H) / 2), width: W, height: H, minWidth: 860, minHeight: 360, show: false, autoHideMenuBar: true, backgroundColor: '#f5f5f7', title: 'Ekran görüntüsünü düzenle', icon, webPreferences: guard.webPrefs(preload) });
    const key = win.webContents.id, st = { id: shot.id, dirty: false, win };
    editors.set(key, st);
    win.on('page-title-updated', (e) => e.preventDefault());
    win.on('close', (e) => {
      if (!st.dirty) return;
      const r = dialog.showMessageBoxSync(win, { type: 'question', title: 'Pusula', message: 'Değişikliklerin kaydedilsin mi?', detail: 'Kaydetmezsen yalnızca eklediklerin silinir; ekran görüntüsü kalır.', buttons: ['Kaydet', 'Kaydetme', 'Vazgeç'], defaultId: 0, cancelId: 2, noLink: true });
      if (r === 1) return;
      e.preventDefault();
      if (r === 0) win.webContents.send('cap:saveNow');
    });
    win.on('closed', () => editors.delete(key));
    page(win, 'cap-edit.html').then(() => { if (!win.isDestroyed()) { if (test) { win.setOpacity(0); win.showInactive(); } else { win.show(); win.focus(); } } }).catch(() => {});
    return true;
  }

  // ---------- IPC ----------
  guard.handle('cap:ready', (e) => {
    const v = viewOf(e); if (!v) return;
    v.win.showInactive();
    const cur = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
    if (!test && (v.d.id === cur || session.views.length === 1)) v.win.focus();
  });
  guard.handle('cap:pick', (e, sel) => pick(e, sel).then((s) => !!s));
  guard.handle('cap:cancel', () => cancel());
  guard.handle('cap:hover', (e, on) => { if (card && e.sender === card.webContents) on ? clearTimeout(cardTimer) : armCard(2500); });
  guard.handle('cap:close', () => hideCard());
  guard.handle('cap:edit', (e, id) => edit(id));
  guard.handle('cap:reveal', (e, id) => { const s = shots.get(Number(id)); if (s) shell.showItemInFolder(s.file); hideCard(); });
  guard.handle('cap:editData', (e) => { const st = editors.get(e.sender.id), s = st && shots.get(st.id); return s ? { img: 'data:image/png;base64,' + fs.readFileSync(s.file).toString('base64'), scale: s.scale } : null; });
  guard.handle('cap:dirty', (e, on) => { const st = editors.get(e.sender.id); if (st) st.dirty = !!on; });
  guard.handle('cap:save', async (e, bytes) => { // yalnızca bu pencerenin açtığı görüntünün üzerine yazar
    const st = editors.get(e.sender.id), s = st && shots.get(st.id); if (!s) return false;
    const buf = Buffer.from(bytes); if (nativeImage.createFromBuffer(buf).isEmpty()) return false;
    try { fs.writeFileSync(s.file, buf); } catch { return false; }
    s.copied = live && await copyImage(buf);
    st.dirty = false; showCard(s);
    setTimeout(() => { if (!st.win.isDestroyed()) st.win.close(); }, 0);
    return true;
  });
  guard.handle('cap:saveAs', async (e, bytes) => { // seçilen yere ayrı bir kopya yazar, asıl görüntü değişmez
    const st = editors.get(e.sender.id), s = st && shots.get(st.id); if (!s) return null;
    const buf = Buffer.from(bytes); if (nativeImage.createFromBuffer(buf).isEmpty()) return null;
    const r = await dialog.showSaveDialog(st.win, { title: 'Farklı kaydet', defaultPath: s.file.replace(/\.png$/i, ' düzenlenmiş.png'), filters: [{ name: 'PNG görüntüsü', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return null;
    try { fs.writeFileSync(r.filePath, buf); st.dirty = false; return path.basename(r.filePath); } catch { return false; }
  });
  // Karttan kayıt klasörü seçme: yeni klasör kalıcı olur, az önce alınan görüntü de oraya taşınır.
  guard.handle('cap:folder', async (e, id) => {
    const s = shots.get(Number(id)); if (!s) return;
    clearTimeout(cardTimer);
    const r = await dialog.showOpenDialog({ title: 'Ekran görüntüleri nereye kaydedilsin?', defaultPath: path.dirname(s.file), properties: ['openDirectory', 'createDirectory'] });
    if (!r.canceled && r.filePaths[0]) moveTo(s, r.filePaths[0]);
    if (card && !card.isDestroyed()) { card.webContents.send('cap:card', cardData(s)); armCard(5000); }
  });
  function moveTo(s, dir) {
    if (path.resolve(dir).toLowerCase() === path.dirname(s.file).toLowerCase()) return setDir(dir);
    try { const to = freeFile(dir, path.basename(s.file)); fs.copyFileSync(s.file, to, fs.constants.COPYFILE_EXCL); fs.unlinkSync(s.file); s.file = to; setDir(dir); } catch { dialog.showErrorBox('Pusula', 'Bu klasöre yazılamıyor. Başka bir klasör seç.'); }
  }

  return { start, cancel, dragIcon, debug: () => ({ session, card, editors, shots, listWindows, printWindow, moveTo }) };
}

module.exports = { makeCapture };
