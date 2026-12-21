// Güncelleme: GitHub'daki son sürümün küçük bir tanım dosyasını (latest.json) okur;
// yeni sürüm varsa uygulamanın kendi kod dosyalarını (update.json) indirip yerine yazar.
// Electron'un kendisi ve node_modules değişmez; onlar değiştiyse tam paket indirmeye yönlendirir.
const { app, net, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const cmp = (a, b) => {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
};
const okPath = (p) => typeof p === 'string' && !p.includes('..') && !path.isAbsolute(p) && !p.includes('\\') && (p === 'package.json' || /^(src|ui)\/[\w.\-/]+$/.test(p));

function makeUpdater({ repo, onChange }) {
  const base = (!app.isPackaged && process.env.PUSULA_UPDATE_URL) || (repo ? `https://github.com/${repo}/releases/latest/download` : '');
  const page = repo ? `https://github.com/${repo}/releases/latest` : '';
  const state = { current: app.getVersion(), configured: !!base, canApply: app.isPackaged, checking: false, applying: false, available: null, error: '', checkedAt: 0 };
  const pub = () => ({ ...state });
  const changed = () => onChange && onChange(pub());

  async function getJson(name) {
    const r = await net.fetch(`${base}/${name}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 404 ? 'Henüz yayınlanmış bir sürüm yok.' : `Sunucu ${r.status} yanıtı verdi.`);
    return r.json();
  }

  async function check() {
    if (!base) { state.error = 'Güncelleme kaynağı ayarlanmamış.'; return pub(); }
    if (state.checking || state.applying) return pub();
    state.checking = true; state.error = ''; changed();
    try {
      const l = await getJson('latest.json');
      state.available = cmp(l.version, state.current) > 0 ? { version: String(l.version), notes: String(l.notes || ''), date: l.date || '', full: !!l.full } : null;
    } catch (e) { state.error = /ERR_INTERNET|ERR_NAME|ERR_CONNECTION|ERR_NETWORK/.test(String(e.message)) ? 'İnternet bağlantısı kurulamadı.' : (e.message || 'Denetlenemedi.'); }
    state.checking = false; state.checkedAt = Date.now(); changed();
    return pub();
  }

  async function apply() {
    const a = state.available;
    if (!a || state.applying) return pub();
    if (a.full || !state.canApply) { if (page) shell.openExternal(page); return pub(); }
    state.applying = true; state.error = ''; changed();
    const root = app.getAppPath();
    const tmp = [];
    try {
      const b = await getJson('update.json');
      if (String(b.version) !== a.version || !Array.isArray(b.files) || !b.files.length) throw new Error('Güncelleme paketi beklenen sürümle eşleşmiyor.');
      for (const f of b.files) if (!okPath(f.path) || typeof f.text !== 'string') throw new Error('Güncelleme paketinde geçersiz dosya var.');
      for (const f of b.files) { // önce hepsini geçici ada yaz, sonra birlikte yerine koy
        const dst = path.join(root, f.path), t = dst + '.yeni';
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(t, f.text, 'utf8'); tmp.push([t, dst]);
      }
      for (const [t, dst] of tmp) fs.renameSync(t, dst);
      app.relaunch(); app.exit(0);
    } catch (e) {
      for (const [t] of tmp) { try { fs.unlinkSync(t); } catch {} }
      state.error = /EPERM|EACCES|EROFS/.test(String(e.code)) ? 'Uygulama klasörüne yazılamıyor. Yeni paketi elle indir.' : (e.message || 'Güncellenemedi.');
      state.applying = false; changed();
    }
    return pub();
  }

  return { get: pub, check, apply, openPage: () => page && shell.openExternal(page) };
}

module.exports = { makeUpdater, cmp };
