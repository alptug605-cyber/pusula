const hl = $('#hl'), dim = $('#dim'), tag = $('#tag'), bar = $('#bar');
$('#full').innerHTML = IC.desk + 'Tam ekran'; $('#x').innerHTML = IC.x;
let wins = [], scale = 1, start = null, sel = null, last = null, sent = false;
const W = () => innerWidth, H = () => innerHeight;

function show(s) { // s: { kind, x, y, w, h, label, hwnd, max }
  const was = sel; sel = s;
  hl.classList.toggle('on', !!s); dim.style.opacity = s ? 0 : 1; tag.hidden = !s;
  if (!s) return;
  hl.classList.toggle('glide', !!was && s.kind !== 'area' && was.kind !== 'area');
  hl.classList.toggle('area', s.kind === 'area');
  hl.style.borderRadius = s.kind === 'full' || s.max ? '0' : '';
  hl.style.left = s.x + 'px'; hl.style.top = s.y + 'px'; hl.style.width = s.w + 'px'; hl.style.height = s.h + 'px';
  tag.textContent = s.kind === 'area' ? `${Math.round(s.w * scale)} × ${Math.round(s.h * scale)}` : s.label;
  // Etiket: pencerede sol üst köşenin içinde, alanda köşenin hemen dışında (yer yoksa içinde).
  const inY = s.kind !== 'area' || s.y < 32;
  tag.style.left = Math.min(W() - tag.offsetWidth - 8, Math.max(8, s.x + (inY ? 10 : 0))) + 'px';
  tag.style.top = (inY ? Math.max(8, s.y + 10) : s.y - 30) + 'px';
}
const fullSel = () => ({ kind: 'full', x: 0, y: 0, w: W(), h: H(), label: 'Tam ekran' });
function hover(x, y) {
  const w = wins.find((o) => x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h); // en üstteki ilk sırada
  if (w && sel && sel.kind === 'window' && sel.hwnd === w.hwnd) return;
  show(w ? { kind: 'window', ...w } : fullSel());
}
function take(s) { if (sent || !s) return; sent = true; api.invoke('cap:pick', { kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h, W: W(), H: H(), hwnd: s.hwnd }); }
const cancel = () => { if (!sent) { sent = true; api.invoke('cap:cancel'); } };

document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('#bar')) return;
  start = { x: e.clientX, y: e.clientY, area: false }; document.body.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', (e) => {
  last = { x: e.clientX, y: e.clientY };
  if (!start) { if (e.target.closest('#bar')) return e.target.closest('#full') ? show(fullSel()) : undefined; return hover(e.clientX, e.clientY); }
  const x = Math.min(W(), Math.max(0, e.clientX)), y = Math.min(H(), Math.max(0, e.clientY));
  if (!start.area && Math.hypot(x - start.x, y - start.y) < 6) return;
  start.area = true; bar.classList.add('off'); // çubuk sürüklemenin altında kalmasın
  show({ kind: 'area', x: Math.min(x, start.x), y: Math.min(y, start.y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) });
});
document.addEventListener('pointerup', (e) => {
  if (!start || e.button !== 0) return;
  const s = start; start = null; bar.classList.remove('off');
  if (!s.area) { hover(e.clientX, e.clientY); return take(sel); }
  if (sel && sel.w >= 8 && sel.h >= 8) take(sel); else hover(e.clientX, e.clientY); // yanlışlıkla çizilen minik alanı yok say
});
document.addEventListener('pointerleave', () => { if (!start) { last = null; show(null); } });
document.addEventListener('contextmenu', (e) => { e.preventDefault(); if (start) { start = null; bar.classList.remove('off'); last && hover(last.x, last.y); } else cancel(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); if (e.key === 'Enter') { e.preventDefault(); take(fullSel()); } });
$('#full').onclick = () => take(fullSel());
$('#x').onclick = cancel;

api.on('cap:init', async (d) => {
  scale = d.scale; const bg = $('#bg'); bg.src = d.img;
  try { await bg.decode(); } catch {}
  if (d.cursor) { last = d.cursor; }
  api.invoke('cap:ready');
});
api.on('cap:windows', (list) => { wins = list; if (last && !start) { sel = null; hover(last.x, last.y); } });
// Yalnızca geliştirme testi.
api.on('test', (s) => { const [a, b] = s.split(':'); if (a === 'hover') { const [x, y] = b.split('x').map(Number); hover(x, y); } if (a === 'area') { const [x, y, w, h] = b.split('x').map(Number); show({ kind: 'area', x, y, w, h }); } if (a === 'take') take(sel); });
