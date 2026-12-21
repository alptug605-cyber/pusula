// İki pencerenin ortak yardımcıları: biçimlendirme, simgeler, dosya kartları, cam küre, sohbet ve önizleme.
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtSize(n) {
  if (n == null) return '';
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < 3);
  return (n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)) + ' ' + u[i];
}
function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms), diff = Date.now() - ms, day = 864e5;
  if (diff < 36e5 && diff >= 0) return Math.max(1, Math.round(diff / 6e4)) + ' dk önce';
  if (diff < day && diff >= 0) return Math.round(diff / 36e5) + ' sa önce';
  if (diff < 7 * day && diff >= 0) return Math.round(diff / day) + ' gün önce';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}
const fmtFull = (ms) => (ms ? new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const nf = (n) => (n || 0).toLocaleString('tr-TR');

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const IC = {
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  home: svg('<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"/>'),
  chat: svg('<path d="M20.5 11.5a8 8 0 0 1-11.6 7.1L4 20l1.3-4.4A8 8 0 1 1 20.5 11.5Z"/>'),
  wand: svg('<path d="m5 19 10-10"/><path d="M15.5 4.5v2.5M19.5 8.5H17M18.5 13v2M9.5 5.5v1.5M19.5 4.5l-1 1"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>', 'stroke-width="1.4"'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  down: svg('<path d="M12 4v10.5"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>'),
  desk: svg('<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>'),
  app: svg('<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4 9.5h16M9.5 9.5V20"/>'),
  folder: svg('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>'),
  folders: svg('<path d="M6.5 8a1.5 1.5 0 0 1 1.5-1.5h3l1.6 1.6H19A1.5 1.5 0 0 1 20.5 9.6v6.9A1.5 1.5 0 0 1 19 18H8a1.5 1.5 0 0 1-1.5-1.5Z"/><path d="M3.5 6.5v10a3 3 0 0 0 3 3"/>'),
  file: svg('<path d="M13.5 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-10Z"/><path d="M13.5 3.5v5h5"/>'),
  reveal: svg('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v2"/><path d="M3.5 7.5V17a2 2 0 0 0 2 2H11"/><path d="m15.5 15.5 5 5M20.5 16.5v4h-4"/>'),
  chev: svg('<path d="m9.5 6 6 6-6 6"/>', 'width="14" height="14"'),
  back: svg('<path d="m14.5 6-6 6 6 6"/>'),
  drive: svg('<rect x="3.5" y="13" width="17" height="6.5" rx="2"/><path d="M5.5 13 8 5.5h8l2.5 7.5"/><path d="M7.5 16.3h.01"/>'),
  pie: svg('<path d="M12 3.5A8.5 8.5 0 1 0 20.5 12H12Z"/><path d="M15 3.9a8.5 8.5 0 0 1 5.1 5.1H15Z"/>'),
  trash: svg('<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 .9 12.5h9.2L17.5 7"/><path d="M10 11v5.5M14 11v5.5"/>'),
  send: svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  copy: svg('<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  x: svg('<path d="m7 7 10 10M17 7 7 17"/>'),
  shot: svg('<path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5"/><circle cx="12" cy="12" r="3.2"/>'),
  check: svg('<path d="m5.5 12.5 4.5 4.5 8.5-10"/>'),
};
// Tür renkleri: tek bir sistem paletinden, birbirinden ayırt edilecek kadar uzak.
const KIND_COLOR = { klasor: '#2f95f4', belge: '#5e5ce6', gorsel: '#ff375f', video: '#bf5af2', ses: '#30b0c7', arsiv: '#a2845e', kod: '#8e8e93', '3d': '#ff9f0a', program: '#ff453a', diger: '#aeaeb2' };
const KIND_LABEL = { klasor: 'Klasör', belge: 'Belge', gorsel: 'Görsel', video: 'Video', ses: 'Ses', arsiv: 'Arşiv', kod: 'Kod', '3d': '3B', program: 'Program', diger: 'Diğer' };
const kindIcon = (r, tile) => `<span class="ki ${tile ? 'tile' : ''}" style="--c:${KIND_COLOR[r.kind] || KIND_COLOR.diger}">${r.is_dir ? IC.folder : IC.file}</span>`;

// Kısa süreli bildirim ("Kopyalandı" gibi).
function toast(text) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = text; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1600);
}
// Satırları başka programlara sürüklenebilir yapar (Outlook, WhatsApp, InDesign…).
function bindDrag(root, sel) {
  root.addEventListener('dragstart', (e) => {
    const r = e.target.closest(sel);
    if (!r || !r.dataset.p) return;
    e.preventDefault();
    api.drag([r.dataset.p]);
  });
}

// ---------- dosya kartları ----------
// Asistan metnindeki `C:\...` yolları tıklanabilir dosya kartına dönüşür: küçük resim ya da simge, ad, klasör, boyut ve tarih.
const EXT_KIND = {};
for (const [k, list] of Object.entries({ belge: 'pdf doc docx xls xlsx ppt pptx txt md rtf csv', gorsel: 'jpg jpeg png gif webp svg bmp tif tiff heic psd ai eps indd', video: 'mp4 mov avi mkv webm wmv m4v aep prproj', ses: 'mp3 wav flac m4a aac', arsiv: 'zip rar 7z', '3d': 'blend fbx obj glb stl max c4d', program: 'exe msi lnk' })) for (const e of list.split(' ')) EXT_KIND[e] = k;
const fileInfo = new Map();
function cardHtmlFor(p) {
  const raw = p.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const clean = raw.replace(/\\+$/, ''), i = clean.lastIndexOf('\\');
  const name = i < 0 ? clean : clean.slice(i + 1), parent = i < 0 ? '' : clean.slice(0, i);
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const inf = fileInfo.get(raw);
  const isDir = inf ? inf.is_dir : !ext;
  const kind = isDir ? 'klasor' : EXT_KIND[ext] || 'diger';
  const thumb = inf && inf.thumb ? `<img src="${inf.thumb}" alt="">` : (isDir ? IC.folder : IC.file);
  const meta = !inf ? '' : !inf.exists ? 'Bu konumda bulunamadı' : isDir ? 'Klasör' : [KIND_LABEL[kind], fmtSize(inf.size), fmtDate(inf.mtime)].filter(Boolean).join(' · ');
  return `<div class="fcard ${inf && !inf.exists ? 'gone' : ''} ${inf ? 'ready' : ''}" data-path="${p}" data-p="${p}" draggable="true" title="${p}"><span class="fth ${inf && inf.thumb ? 'img' : ''}" style="--c:${KIND_COLOR[kind]}">${thumb}</span><span class="fi"><b>${esc(name)}</b><small>&lrm;${esc(parent)}</small><em>${esc(meta)}</em></span><span class="fa"><button class="fo" data-act="open">Aç</button><button class="fr" data-act="reveal" title="Klasörde göster">${IC.reveal}</button></span></div>`;
}
function rich(text) {
  return esc(text)
    .replace(/\n*`([^`\n]+)`\n*/g, (m, p) => /^[A-Za-z]:\\|^\\\\/.test(p) ? cardHtmlFor(p) : m.replace('`' + p + '`', `<code>${p}</code>`))
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}
async function hydrateCards(root) {
  const need = [...new Set([...root.querySelectorAll('.fcard:not(.ready)')].map((c) => c.dataset.path))].filter((p) => !fileInfo.has(p)).slice(0, 12);
  if (need.length) { try { const res = await api.invoke('file:info', need); need.forEach((p, i) => fileInfo.set(p, res[i] || { exists: false })); } catch { return; } }
  root.querySelectorAll('.fcard:not(.ready)').forEach((c) => { if (fileInfo.has(c.dataset.path)) c.outerHTML = cardHtmlFor(esc(c.dataset.path)); });
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('.fcard');
  if (!c || c.classList.contains('gone')) return;
  const act = e.target.closest('[data-act]');
  if (!act && !e.ctrlKey) return; // kartın boş yerine tıklamak bir şey açmaz; düğmeler açar
  api.invoke((act && act.dataset.act === 'reveal') || e.ctrlKey ? 'reveal' : 'open', c.dataset.path);
});
document.addEventListener('dblclick', (e) => { const c = e.target.closest('.fcard'); if (c && !c.classList.contains('gone') && !e.target.closest('[data-act]')) api.invoke('open', c.dataset.path); });
bindDrag(document, '.fcard');

// Tarama ve bekleme göstergesi: içinde renk akışı dönen cam küre, içine doğru süzülen yarı saydam dosyalar. Yazı yok.
const orb = (cls = '') => `<span class="orb ${cls}" role="progressbar" aria-label="Çalışıyor">${/mini|calm/.test(cls) ? '' : '<i></i><i></i><i></i><i></i><i></i>'}</span>`;
const loading = () => `<div class="loading">${orb()}</div>`;

const TOOL_LABEL = { search_files: 'Dosyalarda arıyor', recent_files: 'Son dosyalara bakıyor', list_folder: 'Klasöre bakıyor', read_file_text: 'İçeriği okuyor' };
const CHAT_IDEAS = ['Geçen ay hazırladığım fuar sunumu', 'En son indirdiğim PDF', 'Logo dosyalarının olduğu klasör'];

// Sohbet bileşeni: bir kapsayıcıya mesaj listesi + giriş kutusu kurar.
function createChat(root, { placeholder = 'Dosyayı tarif et', onEscape } = {}) {
  root.innerHTML = `<div class="chat-msgs"></div>
    <form class="chat-form"><input class="chat-in" placeholder="${esc(placeholder)}" autocomplete="off"><button class="chat-send" title="Gönder">${IC.send}</button></form>`;
  const msgs = $('.chat-msgs', root), input = $('.chat-in', root);
  let cur = null, buf = '', busy = false, hyd = null;
  const empty = () => { msgs.innerHTML = `<div class="chat-empty">${orb('calm')}<b>Adını hatırlamadığın dosyayı tarif et</b><span>Ne olduğunu, ne zaman ya da kiminle çalıştığını yazman yeterli.</span><div class="ideas">${CHAT_IDEAS.map((t) => `<button type="button" class="idea">${esc(t)}</button>`).join('')}</div></div>`; };
  empty();
  const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; if ($('.chat-empty', msgs)) msgs.innerHTML = ''; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; };
  const think = (label) => `${orb('mini')}<span class="shim">${esc(label)}</span>`;
  function onEvent({ type, data }) {
    if (!cur) return;
    if (type === 'delta') {
      buf += data; $('.body', cur).innerHTML = rich(buf.replace(/\n{3,}/g, '\n\n').trim());
      const t = $('.tool', cur); if (t) t.hidden = true;
      if (!hyd) hyd = setTimeout(() => { hyd = null; hydrateCards(msgs); }, 300);
    }
    if (type === 'tool') { const t = $('.tool', cur); t.hidden = false; t.innerHTML = think((TOOL_LABEL[data.name] || 'Çalışıyor') + (data.input && data.input.query ? ': ' + data.input.query : '')); }
    if (type === 'done' || type === 'error') {
      $('.tool', cur).remove();
      if (type === 'error') { cur.classList.add('err'); $('.body', cur).textContent = data; }
      hydrateCards(msgs);
      cur = null; busy = false; input.disabled = false; input.focus();
    }
    msgs.scrollTop = msgs.scrollHeight;
  }
  const send = (t) => {
    if (!t || busy) return;
    add('user', esc(t));
    input.value = ''; busy = true; buf = '';
    cur = add('bot', `<div class="body"></div><div class="tool">${think('Düşünüyor')}</div>`);
    api.invoke('chat:send', t);
  };
  root.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); send(input.value.trim()); });
  msgs.addEventListener('click', (e) => { const b = e.target.closest('.idea'); if (b) send(b.textContent); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && onEscape) onEscape(); });
  // Yalnızca geliştirme testi: ağa çıkmadan örnek bir cevap gösterir.
  const demo = (q, text, tool) => { add('user', esc(q)); busy = true; buf = ''; cur = add('bot', `<div class="body"></div><div class="tool">${think('Düşünüyor')}</div>`); if (tool) return onEvent({ type: 'tool', data: { name: 'search_files', input: { query: tool } } }); onEvent({ type: 'delta', data: text }); onEvent({ type: 'done' }); };
  return { demo, onEvent, focus: () => input.focus(), ask: (t) => send(t), clear: () => { api.invoke('chat:reset'); empty(); } };
}

// ---------- önizleme ----------
// Seçili dosyanın büyük küçük resmi, bilgileri ve (belgelerde) metninin başı. İki pencere de bunu kullanır.
function previewHtml(o) {
  if (!o) return '<div class="pv-none">Bu öğe için önizleme yok</div>';
  const col = KIND_COLOR[o.kind] || KIND_COLOR.diger;
  const hero = o.thumb ? `<div class="pv-img"><img src="${o.thumb}" alt=""></div>` : `<div class="pv-img ic" style="--c:${col}">${o.is_dir ? IC.folder : IC.file}</div>`;
  const kind = o.is_dir ? 'Klasör' : (KIND_LABEL[o.kind] || 'Dosya') + (o.ext ? ' · ' + o.ext.toUpperCase() : '');
  const sub = o.is_dir ? `${nf(o.count)} öğe` : fmtSize(o.size);
  const rows = [['Konum', `<dd class="path" title="${esc(o.parent)}">&lrm;${esc(o.parent)}</dd>`], ['Değiştirilme', `<dd>${esc(fmtFull(o.mtime))}</dd>`], ['Oluşturulma', `<dd>${esc(fmtFull(o.ctime))}</dd>`]];
  return hero + `<div class="pv-b"><div class="pv-n">${esc(o.name)}</div><div class="pv-k">${esc(kind)} · ${esc(sub)}</div>
    <dl>${rows.map(([k, v]) => `<dt>${k}</dt>${v}`).join('')}</dl>
    ${o.text ? `<div class="pv-t">${esc(o.text.slice(0, 800))}</div>` : ''}${o.items && o.items.length ? `<div class="pv-t">${o.items.map(esc).join('\n')}${o.count > o.items.length ? '\n…' : ''}</div>` : ''}
    <div class="pv-a"><button class="btn pri" data-pv="open">Aç</button><button class="ibtn" data-pv="reveal" title="Klasörde göster">${IC.reveal}</button><button class="ibtn" data-pv="copy:file" title="Dosyayı kopyala (Ctrl+C)">${IC.copy}</button><button class="ibtn" data-pv="copy:path" title="Yolu kopyala (Ctrl+Shift+C)">${IC.link}</button></div></div>`;
}
// Önizleme düğmeleri ve klavye kısayolları için ortak eylemler.
async function fileAction(act, p) {
  if (!p) return;
  if (act === 'copy:file') return toast((await api.invoke('copy:file', [p])) ? 'Dosya kopyalandı' : 'Kopyalanamadı');
  if (act === 'copy:path') { await api.invoke('copy:path', p); return toast('Yol kopyalandı'); }
  return api.invoke(act, p);
}

// Hızlı menüye konabilecek hazır eylemler (ayarlar ve hızlı menü ortak kullanır).
const RADIAL_ITEMS = {
  search: { label: 'Ara', ic: 'search' }, chat: { label: 'Asistan', ic: 'chat' }, recent: { label: 'Son açılanlar', ic: 'clock' },
  folders: { label: 'Klasörlerim', ic: 'folders' }, downloads: { label: 'İndirilenler', ic: 'down' }, desktop: { label: 'Masaüstü', ic: 'desk' },
  documents: { label: 'Belgeler', ic: 'file' }, app: { label: 'Pusula’yı aç', ic: 'app' }, organizer: { label: 'Düzenleyici', ic: 'wand' },
  shot: { label: 'Ekran görüntüsü', ic: 'shot' },
  map: { label: 'Disk haritası', ic: 'pie' }, clean: { label: 'Temizlik', ic: 'trash' },
};
