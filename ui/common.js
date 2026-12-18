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

// Asistan metni: `C:\...` biçimindeki yolları tıklanabilir yapar, **kalın** destekler.
function rich(text) {
  return esc(text)
    .replace(/`([^`\n]+)`/g, (m, p) => /^[A-Za-z]:\\|^\\\\/.test(p)
      ? `<a class="plink" data-path="${p}" title="Aç · Ctrl+tık: klasörde göster">${p}</a>` : `<code>${p}</code>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('.plink');
  if (!a) return;
  const p = a.dataset.path;
  api.invoke(e.ctrlKey ? 'reveal' : 'open', p);
});

const TOOL_LABEL = { search_files: 'aranıyor', recent_files: 'son dosyalara bakılıyor', list_folder: 'klasöre bakılıyor', read_file_text: 'içerik okunuyor' };

// Sohbet bileşeni: bir kapsayıcıya mesaj listesi + giriş kutusu kurar.
function createChat(root, { placeholder = 'Dosyayı tarif et…', onEscape } = {}) {
  root.innerHTML = `<div class="chat-msgs"></div>
    <form class="chat-form"><input class="chat-in" placeholder="${esc(placeholder)}" autocomplete="off"><button class="chat-send" title="Gönder">${IC.send}</button></form>`;
  const msgs = $('.chat-msgs', root), input = $('.chat-in', root);
  let cur = null, buf = '', busy = false;
  const empty = () => { msgs.innerHTML = `<div class="chat-empty"><b>Adını hatırlamadığın dosyayı tarif et</b><span>“Geçen ay hazırladığım fuar sunumu”, “kira sözleşmesinin PDF’i”, “logo dosyalarının olduğu klasör”…</span></div>`; };
  empty();
  const add = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; if ($('.chat-empty', msgs)) msgs.innerHTML = ''; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; };
  function onEvent({ type, data }) {
    if (!cur) return;
    if (type === 'delta') { buf += data; $('.body', cur).innerHTML = rich(buf.replace(/\n{3,}/g, '\n\n').trim()); }
    if (type === 'tool') { $('.tool', cur).textContent = (TOOL_LABEL[data.name] || data.name) + (data.input && (data.input.query || data.input.path) ? ': ' + (data.input.query || data.input.path) : '') + '…'; }
    if (type === 'done' || type === 'error') {
      $('.tool', cur).remove();
      if (type === 'error') { cur.classList.add('err'); $('.body', cur).textContent = data; }
      cur = null; busy = false; input.disabled = false; input.focus();
    }
    msgs.scrollTop = msgs.scrollHeight;
  }
  root.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!t || busy) return;
    add('user', esc(t));
    input.value = ''; busy = true; buf = '';
    cur = add('bot', '<div class="body"></div><div class="tool">düşünüyor…</div>');
    api.invoke('chat:send', t);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && onEscape) onEscape(); });
  return { onEvent, focus: () => input.focus(), ask: (t) => { input.value = t; root.querySelector('form').requestSubmit(); }, clear: () => { api.invoke('chat:reset'); empty(); } };
}
