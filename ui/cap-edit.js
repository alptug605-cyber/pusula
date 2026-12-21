const TOOLS = [
  ['sel', 'Seç ve taşı (V)', svg('<path d="m6 4 12.5 7.5-5.5 1.5-2.5 5.5Z"/>'), 'v'],
  ['arrow', 'Ok (O)', svg('<path d="M5 19 18.5 5.5"/><path d="M10 5h9v9"/>'), 'o'],
  ['line', 'Çizgi (L)', svg('<path d="M5 19 19 5"/>'), 'l'],
  ['box', 'Kutu (K)', svg('<rect x="4.5" y="5.5" width="15" height="13" rx="2"/>'), 'k'],
  ['oval', 'Daire (D)', svg('<ellipse cx="12" cy="12" rx="8" ry="7"/>'), 'd'],
  ['pen', 'Kalem (P)', svg('<path d="M4 16c3-7 5-9 6.5-8s-2 6-.5 7 3.5-4 5-3.5 0 4 1 4.5 2.5-1 4-3"/>'), 'p'],
  ['text', 'Yazı (Y)', svg('<path d="M5.5 7.5V5h13v2.5"/><path d="M12 5v14"/><path d="M9.5 19h5"/>'), 'y'],
  ['blur', 'Bulanıklaştır (B)', svg('<path d="M12 4c3.5 4 5.5 6.8 5.5 9.5a5.5 5.5 0 0 1-11 0C6.5 10.8 8.5 8 12 4Z"/>'), 'b'],
];
const COLORS = ['#ff3b30', '#ff9500', '#34c759', '#007aff', '#1d1d1f', '#ffffff'];
const SIZES = [[2.2, 17, 5], [3.6, 23, 8], [6, 34, 12]]; // çizgi kalınlığı, yazı boyu, düğmedeki nokta
const cv = $('#cv'), g = cv.getContext('2d'), stage = $('#stage');
let base = null, u = 1, tool = 'arrow', color = COLORS[0], size = 1;
let shapes = [], hist = [], picked = null, drag = null, saving = false, input = null;
$('#undo').innerHTML = svg('<path d="M9 7 4.5 11.5 9 16"/><path d="M5 11.5h9.5a4.5 4.5 0 0 1 0 9H12"/>'); $('#del').innerHTML = IC.trash;
$('#as').innerHTML = svg('<path d="M12 4v10.5"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>');

function drawBar() {
  $('#tools').innerHTML = TOOLS.map(([id, l, ic]) => `<button data-t="${id}" class="${tool === id ? 'on' : ''}" title="${l}" aria-label="${l}">${ic}</button>`).join('');
  $('#cols').innerHTML = COLORS.map((c) => `<button data-c="${c}" class="${color === c ? 'on' : ''}" style="--c:${c}" aria-label="Renk"></button>`).join('');
  $('#sizes').innerHTML = SIZES.map((s, i) => `<button data-s="${i}" class="${size === i ? 'on' : ''}" title="${['İnce', 'Orta', 'Kalın'][i]}" aria-label="${['İnce', 'Orta', 'Kalın'][i]}"><i style="width:${s[2]}px;height:${s[2]}px"></i></button>`).join('');
  const blur = tool === 'blur' || (picked && picked.t === 'blur');
  $('#cols').classList.toggle('off', blur); $('#sizes').classList.toggle('off', blur);
  $('#undo').disabled = !hist.length; $('#del').disabled = !picked;
}
function setTool(t) { commitText(); tool = t; if (t !== 'sel') picked = null; drawBar(); draw(); cv.style.cursor = t === 'sel' ? 'default' : t === 'text' ? 'text' : 'crosshair'; }
for (const id of ['#tools', '#cols', '#sizes']) $(id).onmousedown = (e) => e.preventDefault(); // yazı kutusu odağını kaybetmesin
$('#tools').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) setTool(b.dataset.t); };
$('#cols').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; color = b.dataset.c; if (input) input.style.color = color; else if (picked && picked.t !== 'blur') { snap(); picked.c = color; } drawBar(); draw(); };
$('#sizes').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; size = Number(b.dataset.s); if (input) styleInput(); else if (picked && picked.t !== 'blur') { snap(); picked.s = size; } drawBar(); draw(); };

// ---------- geçmiş ----------
const dirty = () => api.invoke('cap:dirty', shapes.length > 0);
function snap() { hist.push(JSON.stringify(shapes)); if (hist.length > 80) hist.shift(); }
function changed() { dirty(); drawBar(); draw(); }
function undo() { if (input) { dropInput(); return; } if (!hist.length) return; shapes = JSON.parse(hist.pop()); picked = null; changed(); }
function remove() { if (!picked) return; snap(); shapes = shapes.filter((s) => s !== picked); picked = null; changed(); }
$('#undo').onclick = undo; $('#del').onclick = remove;

// ---------- çizim ----------
const FONT = '"Segoe UI Variable Text", "Segoe UI", sans-serif';
const rectOf = (s) => ({ x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), w: Math.abs(s.x2 - s.x1), h: Math.abs(s.y2 - s.y1) });
const lw = (s) => SIZES[s.s][0] * u, fs = (s) => SIZES[s.s][1] * u;
const halo = (c) => (c === '#ffffff' ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.88)'); // her zeminde okunsun diye ince karşıt kenar
function bounds(s) {
  if (s.t === 'pen') { const xs = s.p.map((p) => p[0]), ys = s.p.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; }
  if (s.t === 'text') { g.font = `600 ${fs(s)}px ${FONT}`; return { x: s.x1, y: s.y1, w: g.measureText(s.text).width, h: fs(s) * 1.25 }; }
  return rectOf(s);
}
function outline(path, s) { g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = halo(s.c); g.lineWidth = lw(s) + 2.4 * u; g.stroke(path); g.strokeStyle = s.c; g.lineWidth = lw(s); g.stroke(path); }
function paint(s) {
  if (s.t === 'blur') {
    const r = rectOf(s); if (r.w < 2 || r.h < 2) return;
    // Önce iri bloklara indirgenir (yazı geri okunamaz), sonra yumuşatılarak büyütülür.
    const k = 16 * u, w = Math.max(1, Math.round(r.w / k)), h = Math.max(1, Math.round(r.h / k));
    const a = document.createElement('canvas'); a.width = w; a.height = h; const ac = a.getContext('2d'); ac.imageSmoothingQuality = 'high'; ac.drawImage(base, r.x, r.y, r.w, r.h, 0, 0, w, h);
    g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(a, 0, 0, w, h, r.x, r.y, r.w, r.h); g.restore();
    return;
  }
  const path = new Path2D();
  if (s.t === 'box') { const r = rectOf(s); path.roundRect(r.x, r.y, r.w, r.h, Math.min(6 * u, r.w / 2, r.h / 2)); outline(path, s); }
  if (s.t === 'oval') { const r = rectOf(s); path.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2); outline(path, s); }
  if (s.t === 'line') { path.moveTo(s.x1, s.y1); path.lineTo(s.x2, s.y2); outline(path, s); }
  if (s.t === 'pen') { const p = s.p; path.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length - 1; i++) path.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); const z = p[p.length - 1]; path.lineTo(z[0], z[1]); outline(path, s); }
  if (s.t === 'arrow') {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy); if (L < 2) return;
    const q = lw(s) / (3.6 * u), ux = dx / L, uy = dy / L, hd = Math.min(20 * u * q, L * .6), hw = hd * .62, bx = s.x2 - ux * hd, by = s.y2 - uy * hd, t0 = 1.2 * u * q, t1 = Math.min(3.6 * u * q, hw * .5);
    path.moveTo(s.x1 - uy * t0, s.y1 + ux * t0); path.lineTo(bx - uy * t1, by + ux * t1); path.lineTo(bx - uy * hw, by + ux * hw); path.lineTo(s.x2, s.y2); path.lineTo(bx + uy * hw, by - ux * hw); path.lineTo(bx + uy * t1, by - ux * t1); path.lineTo(s.x1 + uy * t0, s.y1 - ux * t0); path.closePath(); // kuyruğu ince, ucu kalın tek parça ok
    g.lineJoin = 'round'; g.strokeStyle = halo(s.c); g.lineWidth = 2.6 * u; g.stroke(path); g.fillStyle = s.c; g.fill(path);
  }
  if (s.t === 'text') { g.font = `600 ${fs(s)}px ${FONT}`; g.textBaseline = 'top'; g.lineJoin = 'round'; g.strokeStyle = halo(s.c); g.lineWidth = Math.max(2.5 * u, fs(s) * .14); g.fillStyle = s.c; g.strokeText(s.text, s.x1, s.y1 + fs(s) * .12); g.fillText(s.text, s.x1, s.y1 + fs(s) * .12); }
}
const zoom = () => cv.width / (cv.getBoundingClientRect().width || cv.width); // görüntü pikseli / ekran pikseli
function handles(s) {
  if (s.t === 'line' || s.t === 'arrow') return [['x1', 'y1'], ['x2', 'y2']];
  if (s.t === 'box' || s.t === 'oval' || s.t === 'blur') return [['x1', 'y1'], ['x2', 'y1'], ['x2', 'y2'], ['x1', 'y2']];
  return [];
}
function draw(clean) {
  if (!base) return;
  g.drawImage(base, 0, 0);
  const all = drag && drag.fresh ? shapes.concat(drag.s) : shapes;
  for (const s of all) if (s.t === 'blur') paint(s); // bulanıklık altta, işaretler üstte
  for (const s of all) if (s.t !== 'blur' && s !== (input && input.edited)) paint(s);
  if (clean === true || !picked) return;
  const z = zoom(), b = bounds(picked), m = 6 * z;
  g.save();
  if (picked.t !== 'line' && picked.t !== 'arrow') { g.setLineDash([4 * z, 3 * z]); g.lineWidth = 1.2 * z; g.strokeStyle = '#007aff'; g.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m); g.setLineDash([]); }
  for (const [x, y] of handles(picked)) { g.beginPath(); g.arc(picked[x], picked[y], 5 * z, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.6 * z; g.strokeStyle = '#007aff'; g.stroke(); }
  g.restore();
}

// ---------- seçme ----------
const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
function hit(s, p, loose) { // loose: şeklin içine tıklamak da seçer (yalnızca Seç aracında)
  const tol = Math.max(8 * zoom(), lw(s)), b = bounds(s);
  if (s.t === 'line' || s.t === 'arrow') return segDist(p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }) <= tol;
  if (s.t === 'pen') return s.p.some((q, i) => i && segDist(p, { x: s.p[i - 1][0], y: s.p[i - 1][1] }, { x: q[0], y: q[1] }) <= tol);
  const inside = p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
  if (!inside || s.t === 'text' || loose) return inside;
  if (s.t === 'blur') return false;
  return p.x <= b.x + tol || p.x >= b.x + b.w - tol || p.y <= b.y + tol || p.y >= b.y + b.h - tol; // kenarına yakın
}
const find = (p, loose) => shapes.filter((s) => s.t !== 'blur').reverse().concat(shapes.filter((s) => s.t === 'blur').reverse()).find((s) => hit(s, p, loose));
const handleAt = (p) => picked && handles(picked).find(([x, y]) => Math.hypot(p.x - picked[x], p.y - picked[y]) <= 10 * zoom());

function fit() { // görüntü pencereye sığdırılır, gerçek boyutundan büyük gösterilmez
  if (!base) return;
  const k = Math.min(1 / u, (stage.clientWidth - 40) / cv.width, (stage.clientHeight - 40) / cv.height);
  cv.style.width = cv.width * k + 'px'; cv.style.height = cv.height * k + 'px'; draw();
}
addEventListener('resize', () => { commitText(); fit(); });
const at = (e) => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return { x: Math.max(0, Math.min(cv.width, (e.clientX - r.left) * k)), y: Math.max(0, Math.min(cv.height, (e.clientY - r.top) * k)) }; };

// ---------- yazı ----------
function styleInput() { const k = 1 / zoom(), f = SIZES[size][1] * u * k; input.style.fontSize = f + 'px'; input.style.color = color; }
function openText(p, src) { // src: düzenlenen mevcut yazı
  if (src) { color = src.c; size = src.s; picked = null; }
  const r = cv.getBoundingClientRect(), st = stage.getBoundingClientRect(), k = 1 / zoom(), y = src ? src.y1 : p.y - SIZES[size][1] * u * .7, x = src ? src.x1 : p.x;
  const i = input = document.createElement('input'); i.id = 'ti'; i.at = { x, y }; i.edited = src || null; i.value = src ? src.text : '';
  i.style.cssText = `left:${r.left - st.left + x * k}px;top:${r.top - st.top + y * k}px;width:${Math.max(80, (cv.width - x) * k - 4)}px`; styleInput();
  i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') commitText(); if (e.key === 'Escape') dropInput(); if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } };
  i.onblur = () => commitText();
  stage.appendChild(i); setTimeout(() => i.focus(), 0); drawBar(); draw();
}
function dropInput() { const i = input; if (!i) return; input = null; i.onblur = null; i.remove(); draw(); }
function commitText() {
  const i = input; if (!i) return; const t = i.value.trim(), src = i.edited; input = null; i.onblur = null; i.remove();
  if (src && t === src.text && src.c === color && src.s === size) return draw();
  if (!t && !src) return draw();
  snap();
  if (src) { if (t) Object.assign(src, { text: t, c: color, s: size }); else shapes = shapes.filter((s) => s !== src); } else { const s = { t: 'text', x1: i.at.x, y1: i.at.y, text: t, c: color, s: size }; shapes.push(s); picked = s; }
  changed();
}

// ---------- fare ----------
cv.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !base) return;
  const p = at(e);
  if (input) { e.preventDefault(); return commitText(); }
  const h = handleAt(p);
  if (h) { snap(); drag = { s: picked, h, moved: false }; }
  else {
    const s = tool === 'sel' ? find(p, true) : picked && hit(picked, p, picked.t === 'text') ? picked : null; // yeni çizilen şekil araç değiştirmeden taşınabilir
    if (s) { picked = s; snap(); drag = { s, from: p, o: JSON.parse(JSON.stringify(s)), moved: false }; if (s.c) color = s.c; if (s.s != null) size = s.s; }
    else if (tool === 'sel') { picked = null; drawBar(); return draw(); }
    else if (tool === 'text') { e.preventDefault(); picked = null; return openText(p); }
    else { picked = null; const n = { t: tool, c: color, s: size }; if (tool === 'pen') n.p = [[p.x, p.y]]; else Object.assign(n, { x1: p.x, y1: p.y, x2: p.x, y2: p.y }); drag = { s: n, fresh: true, h: ['x2', 'y2'] }; }
  }
  cv.setPointerCapture(e.pointerId); drawBar(); draw();
});
cv.addEventListener('pointermove', (e) => {
  const p = at(e);
  if (!drag) { const over = handleAt(p) ? 'pointer' : (tool === 'sel' ? find(p, true) : picked && hit(picked, p, picked.t === 'text')) ? 'move' : tool === 'sel' ? 'default' : tool === 'text' ? 'text' : 'crosshair'; cv.style.cursor = over; return; }
  const s = drag.s; drag.moved = true;
  if (drag.from) { const dx = p.x - drag.from.x, dy = p.y - drag.from.y, o = drag.o; if (o.p) s.p = o.p.map(([x, y]) => [x + dx, y + dy]); else { s.x1 = o.x1 + dx; s.y1 = o.y1 + dy; if (o.x2 != null) { s.x2 = o.x2 + dx; s.y2 = o.y2 + dy; } } return draw(); }
  if (s.t === 'pen') { const l = s.p[s.p.length - 1]; if (Math.hypot(p.x - l[0], p.y - l[1]) > 1.5 * zoom()) s.p.push([p.x, p.y]); return draw(); }
  const [hx, hy] = drag.h; let x = p.x, y = p.y;
  if (e.shiftKey) { // Shift: kare / daire, çizgide 45 derecelik açılar
    const ax = s[hx === 'x1' ? 'x2' : 'x1'], ay = s[hy === 'y1' ? 'y2' : 'y1'], dx = x - ax, dy = y - ay;
    if (s.t === 'line' || s.t === 'arrow') { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(dx, dy); x = ax + Math.cos(a) * L; y = ay + Math.sin(a) * L; } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); x = ax + Math.sign(dx || 1) * m; y = ay + Math.sign(dy || 1) * m; }
  }
  s[hx] = x; s[hy] = y; draw();
});
cv.addEventListener('pointerup', () => {
  const d = drag; if (!d) return; drag = null;
  if (d.fresh) { const b = d.s.t === 'pen' ? bounds(d.s) : rectOf(d.s); if (Math.hypot(b.w, b.h) > 5 * u) { snap(); shapes.push(d.s); picked = d.s.t === 'pen' ? null : d.s; return changed(); } drawBar(); return draw(); }
  if (!d.moved) { hist.pop(); drawBar(); return draw(); } // yalnızca seçildi, değişiklik yok
  changed();
});
cv.addEventListener('dblclick', (e) => { const s = find(at(e), true); if (s && s.t === 'text' && !input) openText(null, s); });

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.ctrlKey) { if (k === 'z') { e.preventDefault(); undo(); } if (k === 's') { e.preventDefault(); e.shiftKey ? saveAs() : save(); } return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return remove(); }
  if (e.key === 'Escape') { if (drag && drag.fresh) drag = null; picked = null; drawBar(); return draw(); }
  if (e.key.startsWith('Arrow') && picked) { e.preventDefault(); snap(); const n = (e.shiftKey ? 10 : 1) * u, dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0; if (picked.p) picked.p = picked.p.map(([x, y]) => [x + dx, y + dy]); else { picked.x1 += dx; picked.y1 += dy; if (picked.x2 != null) { picked.x2 += dx; picked.y2 += dy; } } return changed(); }
  const t = TOOLS.find((x) => x[3] === k); if (t && !e.altKey) setTool(t[0]);
});

// ---------- kaydetme ----------
async function bytes() { commitText(); draw(true); const b = await new Promise((r) => cv.toBlob(r, 'image/png')); draw(); return b && new Uint8Array(await b.arrayBuffer()); }
async function save() {
  if (saving || !base) return; saving = true; $('#save').disabled = true;
  const b = await bytes(), ok = b && await api.invoke('cap:save', b);
  if (!ok) { saving = false; $('#save').disabled = false; toast('Kaydedilemedi'); }
}
async function saveAs() { if (saving || !base) return; saving = true; const b = await bytes(), r = b && await api.invoke('cap:saveAs', b); saving = false; if (r) toast('Kaydedildi: ' + r); else if (r === false) toast('Kaydedilemedi'); }
$('#save').onclick = save; $('#as').onclick = saveAs;
api.on('cap:saveNow', save);
api.on('test', (s) => { if (s === 'save') save(); }); // yalnızca geliştirme testi

(async () => {
  drawBar();
  const d = await api.invoke('cap:editData'); if (!d) return;
  u = d.scale; const im = new Image(); im.src = d.img; await im.decode();
  base = im; cv.width = im.naturalWidth; cv.height = im.naturalHeight; fit();
})();
