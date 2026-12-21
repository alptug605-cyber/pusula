const R_IT = 114;
const wheel = $('#wheel'), halo = $('#halo'), hub = $('#hub'), radial = $('#radial'), panel = $('#panel'), ptr = $('#ptr');
const pq = $('#pq'), list = $('#list'), side = $('#side'), toks = $('#toks'), chatBox = $('#chatBox');
let known = {}, folders = [], items = [], itemsKey = '';
let sel = 0, mode = 'radial', rows = [], rsel = 0, seq = 0, chat = null, shown = false;
let listTitle = '', loader = null, stack = [], off = [], keepStill = false;

// ---------- disk ----------
// Ayarlardaki sekiz öğeyi (hazır eylem ya da klasör) simge ve etiketle çözer.
function resolve(s) {
  if (typeof s === 'object' && s && s.path) return { id: 'folder', path: s.path, label: s.label || s.path.split('\\').pop(), ic: IC.folder };
  const it = RADIAL_ITEMS[s] || RADIAL_ITEMS.search;
  return { id: RADIAL_ITEMS[s] ? s : 'search', label: it.label, ic: IC[it.ic] };
}
function build(radialCfg) {
  const key = JSON.stringify(radialCfg);
  if (key === itemsKey) return;
  itemsKey = key; items = radialCfg.map(resolve);
  wheel.querySelectorAll('.it').forEach((n) => n.remove());
  items.forEach((it, i) => {
    const a = (i * 45 - 90) * Math.PI / 180;
    const b = document.createElement('div'); b.className = 'it'; b.dataset.i = i; b.style.setProperty('--d', i);
    b.style.left = Math.cos(a) * R_IT + 'px'; b.style.top = Math.sin(a) * R_IT + 'px';
    b.innerHTML = `<div class="ic">${it.ic}</div><span>${esc(it.label)}</span>`;
    wheel.insertBefore(b, ptr);
  });
}
function setSel(i, show = true) {
  sel = ((i % 8) + 8) % 8;
  wheel.querySelectorAll('.it').forEach((n) => n.classList.toggle('on', show && Number(n.dataset.i) === sel));
  const a = (sel * 45 - 90) * Math.PI / 180;
  halo.classList.toggle('on', show);
  halo.style.transform = show ? `translate(${Math.cos(a) * R_IT}px, ${Math.sin(a) * R_IT}px)` : 'scale(.7)';
  hub.classList.toggle('home', !show);
  const key = show ? sel : -1;
  if (hub.dataset.k !== String(key)) { hub.dataset.k = key; hub.innerHTML = show && items[sel] ? items[sel].ic : IC.search; hub.classList.remove('sw'); void hub.offsetWidth; hub.classList.add('sw'); }
}

// İmleç gizlidir. Fareyi hangi yöne itersen o yöndeki öğe seçilir; ortada kalırsan arama seçilidir.
let vx = 0, vy = 0, skipMove = true;
const far = () => Math.hypot(vx, vy) >= 30;
function resetPtr() { vx = vy = 0; skipMove = true; ptr.style.transform = ''; setSel(0, false); }
function lockPointer() { try { const p = radial.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }
radial.addEventListener('mousemove', (e) => {
  if (mode !== 'radial') return;
  if (skipMove) { skipMove = false; return; } // gösterim anındaki sıçramayı yok say
  vx += e.movementX; vy += e.movementY;
  const d = Math.hypot(vx, vy), MAX = 96;
  if (d > MAX) { vx *= MAX / d; vy *= MAX / d; }
  ptr.style.transform = `translate(${vx}px, ${vy}px)`;
  if (!far()) return setSel(0, false);
  setSel(Math.round((Math.atan2(vx, -vy) * 180 / Math.PI) / 45));
});
radial.addEventListener('click', () => activate(far() ? items[sel] : { id: 'search' }));
radial.addEventListener('contextmenu', (e) => { e.preventDefault(); api.invoke('radial:hide'); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mode === 'radial' && shown && document.hasFocus()) api.invoke('radial:hide'); }); // Esc kilidi bırakır = kapat
radial.addEventListener('wheel', (e) => { setSel(sel + (e.deltaY > 0 ? 1 : -1)); const a = (sel * 45 - 90) * Math.PI / 180; vx = Math.cos(a) * 72; vy = Math.sin(a) * 72; ptr.style.transform = `translate(${vx}px, ${vy}px)`; });

// ---------- panel ----------
function showMode(m) {
  mode = m;
  radial.hidden = m !== 'radial'; panel.hidden = m === 'radial';
  if (m === 'radial') { resetPtr(); lockPointer(); return; }
  if (document.pointerLockElement) document.exitPointerLock();
  const isChat = m === 'chat';
  $('#cols').hidden = isChat; chatBox.hidden = !isChat; pq.hidden = isChat; if (isChat) toks.hidden = true;
  $('#pIcon').innerHTML = isChat ? IC.chat : IC.search;
  if (isChat && !$('#pTitle')) pq.insertAdjacentHTML('afterend', '<b id="pTitle" style="flex:1;font:600 15px var(--font-d);color:var(--label)">Asistan</b>');
  const pt = $('#pTitle'); if (pt) pt.hidden = !isChat;
  panel.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.m === (isChat ? 'chat' : 'search')));
  $('#foot').innerHTML = isChat ? '<span><kbd>Enter</kbd>Gönder</span><span><kbd>Tab</kbd>Aramaya geç</span><span><kbd>Esc</kbd>Geri</span>'
    : '<span><kbd>↑↓</kbd>Seç</span><span><kbd>Enter</kbd>Aç</span><span><kbd>Ctrl Enter</kbd>Klasörde göster</span><span><kbd>Tab</kbd>Asistan</span><span><kbd>Esc</kbd>Geri</span>';
  if (isChat) { if (!chat) chat = createChat(chatBox, { onEscape: () => showMode('radial') }); chat.focus(); }
  else pq.focus();
}
panel.querySelector('.seg').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) { if (t.dataset.m === 'search') startSearch(pq.value); else showMode('chat'); } });

// Seçili sonucun önizlemesi panelin sağ sütununda gösterilir.
let pvT = null, pvSeq = 0, pvPath = null;
function queuePreview() {
  clearTimeout(pvT);
  const r = mode === 'search' ? rows[rsel] : null;
  if (!r) { pvSeq++; pvPath = null; side.innerHTML = '<div class="hint">Bir sonuç seçince<br>önizlemesi burada görünür</div>'; return; }
  if (r.path === pvPath) return;
  pvT = setTimeout(async () => { const s = ++pvSeq; const o = await api.invoke('file:preview', r.path); if (s !== pvSeq || mode !== 'search' || !rows[rsel] || rows[rsel].path !== r.path) return; pvPath = r.path; side.innerHTML = previewHtml(o); }, 120);
}
function drawRows() {
  queuePreview();
  list.classList.toggle('still', keepStill); keepStill = false;
  if (!rows.length) { list.innerHTML = pq.value.trim() ? '<div class="none"><b>Sonuç yok</b><kbd>Tab</kbd> ile asistana tarif edebilirsin.</div>' : listTitle ? '<div class="none">Burada bir şey yok.</div>' : ''; return; }
  list.innerHTML = (listTitle ? `<div class="lh">${esc(listTitle)}</div>` : '') + rows.map((r, i) => `<div class="r ${i === rsel ? 'on' : ''}" data-i="${i}">${kindIcon(r, true)}<div class="t"><b>${esc(r.name)}</b><small ${r.snippet ? 'class="snip"' : ''}>${r.snippet ? esc(r.snippet) : '&lrm;' + esc(r.parent)}</small></div><span class="m">${fmtDate(r.opened || r.mtime)}</span></div>`).join('');
  // scrollIntoView tüm pencereyi de kaydırıp paneli ortadan oynatır; yalnızca liste kaydırılır.
  const on = list.querySelector('.r.on');
  if (on) { const t = on.offsetTop, b = t + on.offsetHeight; if (t < list.scrollTop + 30) list.scrollTop = Math.max(0, t - 36); else if (b > list.scrollTop + list.clientHeight) list.scrollTop = b - list.clientHeight + 6; }
}
function drawToks(chips) {
  toks.hidden = !chips.length;
  toks.innerHTML = chips.map((c) => `<button class="tok" data-off="${esc(c.id)}" title="Bu süzgeci kaldır">${esc(c.label)}<i>×</i></button>`).join('');
}
toks.addEventListener('click', (e) => { const t = e.target.closest('[data-off]'); if (t) { off.push(t.dataset.off); runQuery(); pq.focus(); } });

async function runQuery() {
  const t = pq.value.trim(), s = ++seq;
  if (!t) { drawToks([]); return loader ? reload() : showRecent(); }
  let res;
  if (loader && stack.length) { // bir klasörün içindeyken yazılan metin o listeyi süzer
    const all = await loader(); if (s !== seq) return;
    const n = t.toLocaleLowerCase('tr'); res = { rows: all.filter((r) => r.name.toLocaleLowerCase('tr').includes(n)), chips: [] };
  } else { res = await api.invoke('find', t, { limit: 40, off }); if (s !== seq) return; listTitle = ''; loader = null; }
  drawToks(res.chips); rows = res.rows; rsel = 0; drawRows();
}
// Arama boşken beklemek yerine son açılanlar gösterilir: çoğu zaman aranan şey zaten oradadır.
async function showRecent() { const s = ++seq; const res = await api.invoke('recent', { limit: 9 }); if (s !== seq || pq.value.trim() || mode !== 'search') return; listTitle = 'Son açılanlar'; rows = res; rsel = 0; drawRows(); }
function startSearch(text = '') { loader = null; stack = []; off = []; listTitle = ''; pq.placeholder = 'Dosya ya da klasör ara'; pq.value = text; rows = []; showMode('search'); drawRows(); if (text) runQuery(); else showRecent(); }
async function reload() { const s = ++seq; const res = await loader(); if (s !== seq) return; rows = res; rsel = 0; drawRows(); }
function startList(title, fn, push = true) {
  if (push && loader) stack.push({ title: listTitle, fn: loader }); else if (push) stack = [{ root: true }];
  listTitle = title; loader = fn; off = []; pq.value = ''; pq.placeholder = title + ' içinde süz'; rows = []; drawToks([]);
  showMode('search'); list.innerHTML = `<div class="none">${orb('calm')}</div>`; reload();
}
function goUp() { const p = stack.pop(); if (!p || p.root) return showMode('radial'); startList(p.title, p.fn, false); }
const byRecent = (dir) => async () => (await api.invoke('listDir', dir, false)).sort((a, b) => b.is_dir - a.is_dir || (b.mtime || 0) - (a.mtime || 0)).slice(0, 80);

function activate(it) {
  if (!it || it.id === 'search') return startSearch();
  if (it.id === 'chat') return showMode('chat');
  if (it.id === 'recent') return startList('Son açılanlar', () => api.invoke('recent', { limit: 40 }));
  if (it.id === 'folders') return startList('Klasörlerim', async () => folders.map((f) => ({ path: f.path, name: f.name, parent: f.via === 'shortcut' ? 'Masaüstü kısayolu' : 'Masaüstü', is_dir: 1, kind: 'klasor' })));
  if (it.id === 'folder') return startList(it.label, byRecent(it.path));
  if (it.id === 'downloads' || it.id === 'documents' || it.id === 'desktop') return startList(it.label, byRecent(known[it.id]));
  if (it.id === 'app') return api.invoke('main:show');
  if (it.id === 'shot') return api.invoke('cap:start');
  return api.invoke('main:show', it.id); // düzenleyici, disk haritası, temizlik
}
// Enter: dosyayı aç ya da klasörün içine gir. Ctrl+Enter: klasörde göster.
function openRow(i, reveal) {
  const r = rows[i]; if (!r) return;
  if (r.is_dir && !reveal) return startList(r.name, byRecent(r.path));
  api.invoke(reveal ? 'reveal' : 'open', r.path); api.invoke('radial:hide');
}

let t;
pq.addEventListener('input', () => { off = []; clearTimeout(t); t = setTimeout(runQuery, 70); });
list.addEventListener('click', (e) => { const r = e.target.closest('.r'); if (r) openRow(Number(r.dataset.i), e.ctrlKey); });
list.addEventListener('mousemove', (e) => { const r = e.target.closest('.r'); if (r && Number(r.dataset.i) !== rsel) { rsel = Number(r.dataset.i); list.querySelectorAll('.r').forEach((n) => n.classList.toggle('on', n === r)); queuePreview(); } });
$('#stage').addEventListener('mousedown', (e) => { if (mode !== 'radial' && !e.target.closest('#panel')) api.invoke('radial:hide'); });

document.addEventListener('keydown', (e) => {
  if (mode === 'radial') {
    if (e.key === 'Escape') return api.invoke('radial:hide');
    if (e.key === 'Enter') return activate(far() ? items[sel] : { id: 'search' });
    if (e.key.startsWith('Arrow')) { // ok tuşlarıyla da dönülür
      setSel(halo.classList.contains('on') ? sel + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) : 0);
      const a = (sel * 45 - 90) * Math.PI / 180; vx = Math.cos(a) * 72; vy = Math.sin(a) * 72; ptr.style.transform = `translate(${vx}px, ${vy}px)`;
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && e.key !== ' ') { e.preventDefault(); return startSearch(e.key); } // doğrudan yazmaya başla
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); if (mode === 'chat') startSearch(''); else { const q = pq.value.trim(); showMode('chat'); if (q && !rows.length) chat.ask(q); } return; }
  if (mode === 'search') {
    if (e.key === 'Escape') return goUp();
    if (e.key === 'Backspace' && !pq.value && stack.length) { e.preventDefault(); return goUp(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); rsel = Math.min(rows.length - 1, rsel + 1); keepStill = true; drawRows(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); rsel = Math.max(0, rsel - 1); keepStill = true; drawRows(); }
    if (e.key === 'Enter') openRow(rsel, e.ctrlKey);
  }
});

api.on('chat:event', (ev) => chat && chat.onEvent(ev));
api.on('radial:show', (d) => { if (d) { known = d.known || known; folders = d.folders || []; build(d.radial); } shown = true; radial.classList.remove('open'); void radial.offsetWidth; showMode('radial'); radial.classList.add('open'); });
api.on('radial:hidden', () => { shown = false; radial.classList.remove('open'); if (document.pointerLockElement) document.exitPointerLock(); });
// Yalnızca geliştirme testi.
api.on('test', (s) => { const [a, b] = s.split(':'); if (a === 'radial-search') startSearch(b || ''); if (a === 'radial-chat') showMode('chat'); if (a === 'radial-list') activate({ id: b || 'recent' }); if (a === 'radial') { vx = 64; vy = 0; ptr.style.transform = 'translate(64px,0)'; setSel(2); } });
(async () => { const cfg = await api.invoke('cfg:get'); known = cfg.known; folders = cfg.folders; build(cfg.radial); resetPtr(); })();
