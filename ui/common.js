// İki pencerenin ortak yardımcıları.
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtSize(n) {
  if (n == null) return '';
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < 3);
  return (n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i];
}
function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms), diff = Date.now() - ms, day = 864e5;
  if (diff < 36e5 && diff >= 0) return Math.max(1, Math.round(diff / 6e4)) + ' dk önce';
  if (diff < day && diff >= 0) return Math.round(diff / 36e5) + ' sa önce';
  if (diff < 7 * day && diff >= 0) return Math.round(diff / day) + ' gün önce';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const IC = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  home: svg('<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/>'),
  chat: svg('<path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z"/>'),
  wand: svg('<path d="m4 20 11-11"/><path d="M15 4v3M19 8h-3M18 13v2M9 5v2M20 5l-1 1"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.9 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1A2 2 0 1 1 2.2 17l.1-.1a1.7 1.7 0 0 0-1.2-2.8H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 1 1 5 4.2l.1.1a1.7 1.7 0 0 0 1.9.3H7a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1A2 2 0 1 1 17.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H19a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" transform="translate(1.5 0) scale(.92)"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  down: svg('<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>'),
  desk: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  app: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>'),
  reveal: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2"/><path d="M3 7v10a2 2 0 0 0 2 2h6"/><path d="m15 15 6 6M21 16v5h-5"/>'),
  chev: svg('<path d="m9 6 6 6-6 6"/>', 'width="14" height="14"'),
  drive: svg('<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13 7.5 5h9L19 13"/><path d="M7 16.5h.01"/>'),
  pie: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.4 6.4"/>'),
  broom: svg('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
  send: svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
};
const KIND_COLOR = { klasor: '#f5b63a', belge: '#3b82f6', gorsel: '#ec4899', video: '#8b5cf6', ses: '#14b8a6', arsiv: '#a16207', kod: '#64748b', '3d': '#f97316', program: '#ef4444', diger: '#9ca3af' };
const KIND_LABEL = { klasor: 'Klasör', belge: 'Belge', gorsel: 'Görsel', video: 'Video', ses: 'Ses', arsiv: 'Arşiv', kod: 'Kod', '3d': '3B', program: 'Program', diger: 'Diğer' };
const kindIcon = (r) => `<span class="ki" style="color:${KIND_COLOR[r.kind] || KIND_COLOR.diger}">${r.is_dir ? IC.folder : IC.file}</span>`;

// ---------- dosya kartları ----------
// Asistan metnindeki `C:\...` yolları tıklanabilir dosya kartına dönüşür: simge ya da küçük resim, ad, klasör, boyut ve tarih.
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
  return `<div class="fcard ${inf && !inf.exists ? 'gone' : ''} ${inf ? 'ready' : ''}" data-path="${p}" title="${p}"><span class="fth ${inf && inf.thumb ? 'img' : ''}" style="--c:${KIND_COLOR[kind]}">${thumb}</span><span class="fi"><b>${esc(name)}</b><small>${esc(parent)}</small><em>${esc(meta)}</em></span><span class="fa"><button class="fo" data-act="open">Aç</button><button class="fr" data-act="reveal" title="Klasörde göster">${IC.reveal}</button></span></div>`;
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
  const c = e.target.closest('.fcard,.plink');
  if (!c || c.classList.contains('gone')) return;
  const act = e.target.closest('[data-act]');
  api.invoke((act && act.dataset.act === 'reveal') || e.ctrlKey ? 'reveal' : 'open', c.dataset.path);
});

// Tarama ve bekleme göstergesi: içinde renk akışı dönen cam küre, içine doğru süzülen yarı saydam dosyalar. Yazı yok.
const orb = (cls = '') => `<span class="orb ${cls}" role="progressbar" aria-label="Çalışıyor">${cls.includes('mini') ? '' : '<i></i><i></i><i></i><i></i><i></i>'}</span>`;
const loading = () => `<div class="loading">${orb()}</div>`;

const TOOL_LABEL = { search_files: 'Dosyalarda arıyor', recent_files: 'Son dosyalara bakıyor', list_folder: 'Klasöre bakıyor', read_file_text: 'İçeriği okuyor' };
const CHAT_IDEAS = ['Geçen ay hazırladığım fuar sunumu', 'En son indirdiğim PDF', 'Logo dosyalarının olduğu klasör'];

// Sohbet bileşeni: bir kapsayıcıya mesaj listesi + giriş kutusu kurar.
function createChat(root, { placeholder = 'Dosyayı tarif et…', onEscape } = {}) {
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
  const demo = (q, text, tool) => { add('user', esc(q)); busy = true; buf = ''; cur = add('bot', `<div class="body"></div><div class="tool">${think('Düşünüyor')}</div>`); if (tool) return onEvent({ type: 'tool', data: { name: 'search_files', input: { query: tool } } }); onEvent({ type: 'delta', data: text }); onEvent({ type: 'done' }); };
  return { demo, onEvent, focus: () => input.focus(), ask: (t) => send(t), clear: () => { api.invoke('chat:reset'); empty(); } };
}
