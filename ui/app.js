// Ana pencere: gezinme, listeler, klavye, denetçi (önizleme) ve görünümler.
let cfg = null;
let view = { name: 'home' };
const hist = [];
let kindFilter = null, offChips = [], chat = null, searchSeq = 0;
const content = $('#content'), crumbs = $('#crumbs'), chips = $('#chips'), tools = $('#tools'), q = $('#q'), pv = $('#pv');
const baseName = (p) => p.replace(/\\+$/, '').split('\\').pop() || p;
const dirName = (p) => { const c = p.replace(/\\+$/, ''), i = c.lastIndexOf('\\'); return i <= 2 ? c.slice(0, 3) : c.slice(0, i); };
const rootOf = (p) => cfg && cfg.roots.find((r) => r.path.toLowerCase() === p.toLowerCase());
const rootLabel = (p) => (/^[A-Za-z]:\\$/.test(p) ? `${(rootOf(p) || {}).label || 'Yerel Disk'} (${p.slice(0, 2)})` : baseName(p));
const isOff = (p) => (cfg.offline || []).includes(p);
const folderIcon = (cls = '') => `<span class="ki ${cls}" style="--c:${KIND_COLOR.klasor}">${IC.folder}</span>`;
const shortDir = (p) => { const s = p.replace(/\\+$/, '').split('\\'); return s.length <= 2 ? s.join('\\') : '…\\' + s.slice(-2).join('\\'); };

// ---------- kenar çubuğu ----------
$('#sIcon').innerHTML = IC.search; $('#back').innerHTML = IC.back;
const NAV = [['home', 'Ana Sayfa', IC.home], ['map', 'Disk Haritası', IC.pie], ['clean', 'Temizlik', IC.trash], ['assistant', 'Asistan', IC.chat], ['organizer', 'Düzenleyici', IC.wand]];
function drawNav(pending = drawNav.pending || 0) {
  drawNav.pending = pending;
  $('#nav').innerHTML = NAV.map(([id, label, ic]) => `<button class="nv ${view.name === id ? 'on' : ''}" data-v="${id}">${ic}<span>${label}</span>${id === 'organizer' && pending ? `<span class="badge">${pending}</span>` : ''}</button>`).join('');
  $('#navSet').innerHTML = IC.gear + '<span>Ayarlar</span>';
  $('#navSet').classList.toggle('on', view.name === 'settings');
}
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('.nv'); if (b) go({ name: b.dataset.v }); });
$('#navSet').onclick = () => go({ name: 'settings' });

function treeNode(p, label, icon, off) {
  const d = document.createElement('div');
  d.innerHTML = `<div class="tn ${off ? 'off' : ''}" data-p="${esc(p)}" title="${esc(p)}"><span class="tw">${IC.chev}</span>${icon || folderIcon()}<span class="nm">${esc(label)}</span></div><div class="tkids" hidden></div>`;
  return d;
}
function drawTree() {
  const mine = $('#mine'), t = $('#tree'), k = cfg.known;
  mine.innerHTML = ''; t.innerHTML = '';
  $('#mineH').hidden = !cfg.folders.length;
  for (const f of cfg.folders) mine.appendChild(treeNode(f.path, f.name));
  for (const [p, l] of [[k.desktop, 'Masaüstü'], [k.downloads, 'İndirilenler'], [k.documents, 'Belgeler'], [k.pictures, 'Resimler']]) t.appendChild(treeNode(p, l));
  for (const r of cfg.roots) t.appendChild(treeNode(r.path, rootLabel(r.path) + (r.network ? ' · ağ' : isOff(r.path) ? ' · takılı değil' : ''), `<span class="ki" style="--c:#8e8e93">${IC.drive}</span>`, !r.enabled || isOff(r.path)));
}
document.querySelector('.scroll').addEventListener('click', async (e) => {
  const n = e.target.closest('.tn'); if (!n || !n.dataset.p) return;
  const p = n.dataset.p, kids = n.nextElementSibling;
  if (e.target.closest('.tw') || (view.name === 'folder' && view.path === p)) {
    const open = n.classList.toggle('open'); kids.hidden = !open;
    if (open && !kids.dataset.loaded) {
      kids.dataset.loaded = 1;
      const rows = await api.invoke('listDir', p, true);
      for (const r of rows.slice(0, 400)) kids.appendChild(treeNode(r.path, r.name));
      if (!rows.length) kids.innerHTML = '<div class="none">Alt klasör yok</div>';
    }
  }
  if (!e.target.closest('.tw')) go({ name: 'folder', path: p });
});

function drawStatus(s) {
  const n = nf(s.count);
  $('#status').innerHTML = s.scanning ? `${orb('mini')}<span title="${esc(s.current || '')}">${n} öğe</span>`
    : s.content ? `${orb('mini')}<span>${n} öğe · ${nf(s.docs)} belge içeriği</span>`
    : `<span class="dot"></span><span>${n} öğe · ${nf(s.docs)} belge içeriği</span>`;
}

// ---------- liste ----------
// loc: konum sütunu göster. date: tarih sütununun başlığı.
function rowsList(rows, { loc = true, date = 'Değiştirilme' } = {}) {
  const head = loc ? `<div class="lh"><div>Ad</div><div>Konum</div><div>${date}</div><div class="r">Boyut</div></div>`
    : `<div class="lh"><div>Ad</div><div>${date}</div><div class="r">Boyut</div><div>Tür</div></div>`;
  return `<div class="list ${loc ? '' : 'nop'}">${head}` + rows.map((r) => `<div class="tr" data-p="${esc(r.path)}" data-d="${r.is_dir}" draggable="true" title="${esc(r.path)}">
      <div class="n">${kindIcon(r)}<span>${esc(r.name)}</span>${r.snippet ? `<i class="snip" title="${esc(r.snippet)}">${esc(r.snippet)}</i>` : ''}</div>
      ${loc ? `<div class="p">&lrm;${esc(r.parent)}</div>` : ''}
      <div class="d">${fmtDate(r.opened || r.mtime)}</div><div class="s">${r.is_dir ? '' : fmtSize(r.size)}</div>
      ${loc ? '' : `<div class="k">${r.is_dir ? 'Klasör' : KIND_LABEL[r.kind] || ''}</div>`}</div>`).join('') + '</div>';
}
const rowEls = () => [...content.querySelectorAll('.tr[data-p], .dr[data-p]')];
function select(el, preview) {
  document.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel'));
  if (!el) return;
  el.classList.add('sel');
  if (preview || !pv.hidden) showPreview(el.dataset.p);
}
// Satırı çalıştır: klasörse içine gir, dosyaysa aç.
function activate(el) {
  const p = el.dataset.p;
  if (el.dataset.d === '1') return go({ name: view.name === 'map' ? 'map' : 'folder', path: p });
  api.invoke('open', p);
}
content.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]'); if (g) return go({ name: 'folder', path: g.dataset.go });
  const m = e.target.closest('[data-map]'); if (m) return go({ name: 'map', path: m.dataset.map });
  const v = e.target.closest('[data-view]'); if (v) return go({ name: v.dataset.view });
  const tr = e.target.closest('.tr[data-p]'); if (tr) select(tr, true);
});
content.addEventListener('dblclick', (e) => { const tr = e.target.closest('.tr[data-p]'); if (tr) activate(tr); });
bindDrag(content, '.tr[data-p], .dr[data-p]');

// ---------- denetçi (önizleme) ----------
let pvPath = null, pvSeq = 0;
function hidePreview() { pv.hidden = true; pvPath = null; }
async function showPreview(p) {
  if (!pv.hidden && pvPath === p) return;
  pvPath = p; const s = ++pvSeq;
  const x = `<button class="ibtn pv-x" title="Kapat (Boşluk)">${IC.x}</button>`;
  if (pv.hidden) { pv.hidden = false; pv.innerHTML = x + `<div class="pv-in">${loading()}</div>`; }
  const o = await api.invoke('file:preview', p);
  if (s !== pvSeq || pvPath !== p) return;
  pv.innerHTML = x + `<div class="pv-in">${previewHtml(o)}</div>`;
}
pv.addEventListener('click', (e) => { if (e.target.closest('.pv-x')) return hidePreview(); const b = e.target.closest('[data-pv]'); if (b && pvPath) fileAction(b.dataset.pv, pvPath); });

// ---------- gezinme ----------
function setCrumbs(parts) { crumbs.innerHTML = parts.map((p, i) => (i ? IC.chev : '') + `<a ${p.path ? `data-go="${esc(p.path)}"` : ''}>${esc(p.label)}</a>`).join(''); }
crumbs.addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (a) go({ name: view.name === 'map' ? 'map' : 'folder', path: a.dataset.go }); });
const pathCrumbs = (p) => { const parts = p.replace(/\\+$/, '').split('\\'); return parts.map((seg, i) => ({ label: i === 0 ? seg + '\\' : seg, path: i === 0 ? seg + '\\' : parts.slice(0, i + 1).join('\\') })); };

function go(v, push = true) {
  if (push && !(view.name === 'search' && v.name === 'search')) { hist.push(view); if (hist.length > 60) hist.shift(); }
  hidePreview();
  view = v;
  if (v.name !== 'search') { q.value = ''; kindFilter = null; offChips = []; }
  $('#back').disabled = !hist.length;
  render();
}
function goBack() { if (hist.length) go(hist.pop(), false); }
$('#back').onclick = goBack;

async function render() {
  drawNav();
  tools.innerHTML = ''; chips.hidden = true;
  content.className = 'content';
  document.querySelectorAll('.tn.on').forEach((n) => n.classList.remove('on'));
  if (view.name === 'home') return home();
  if (view.name === 'folder') return folder();
  if (view.name === 'map') return mapView();
  if (view.name === 'clean') return cleanView();
  if (view.name === 'search') return doSearch();
  if (view.name === 'assistant') return assistant();
  if (view.name === 'organizer') return organizerView();
  if (view.name === 'settings') return settings();
}

// ---------- klavye ----------
// Ok tuşları seçimi gezdirir, Enter açar, Boşluk önizler, Ctrl+C dosyayı kopyalar, Alt+Sol ya da Backspace geri gider.
document.addEventListener('keydown', (e) => {
  const inField = !!(e.target.matches && e.target.matches('input, select, textarea'));
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); return; }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return goBack(); }
  if (inField && e.target !== q) return;
  const cur = content.querySelector('.sel');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const els = rowEls(); if (!els.length) return;
    e.preventDefault();
    let i = els.indexOf(cur);
    i = i < 0 ? 0 : e.key === 'ArrowDown' ? Math.min(els.length - 1, i + 1) : Math.max(0, i - 1);
    select(els[i]); els[i].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (e.key === 'Enter' && cur) { e.preventDefault(); return e.ctrlKey ? api.invoke('reveal', cur.dataset.p) : activate(cur); }
  if (e.key === 'Escape') {
    if (!pv.hidden) return hidePreview();
    if (e.target === q) { q.blur(); if (view.name === 'search') goBack(); }
    return;
  }
  if (inField) return;
  if (e.key === ' ' && cur) { e.preventDefault(); return pv.hidden ? showPreview(cur.dataset.p) : hidePreview(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'c' && cur && !String(window.getSelection())) { e.preventDefault(); return fileAction(e.shiftKey ? 'copy:path' : 'copy:file', cur.dataset.p); }
  if (e.key === 'Backspace') { e.preventDefault(); if ((view.name === 'folder' || view.name === 'map') && view.path && !/^[A-Za-z]:\\?$/.test(view.path)) go({ name: view.name, path: dirName(view.path) }); else goBack(); }
});

// ---------- ana sayfa ----------
async function home() {
  setCrumbs([{ label: 'Ana Sayfa' }]);
  if (!content.querySelector('.home')) content.innerHTML = loading();
  const [h, rec] = await Promise.all([api.invoke('home:get'), api.invoke('recent', { limit: 14 })]);
  if (view.name !== 'home') return;
  drawNav(h.pending);
  const k = cfg.known;
  const fl = h.folders.length ? h.folders : [{ name: 'Masaüstü', path: k.desktop }, { name: 'İndirilenler', path: k.downloads }, { name: 'Belgeler', path: k.documents }, { name: 'Resimler', path: k.pictures }];
  const disk = (d) => {
    const used = d.total - d.free, f = d.total ? used / d.total : 0;
    return `<button class="disk" data-map="${esc(d.path)}"><div class="h"><b>${esc(rootLabel(d.path))}</b><span>${fmtSize(d.free)} boş</span></div>
      <div class="meter"><i class="${f > 0.95 ? 'full' : f > 0.85 ? 'warn' : ''}" style="width:${(f * 100).toFixed(1)}%"></i></div>
      <div class="h"><span>${fmtSize(used)} / ${fmtSize(d.total)} dolu</span></div></button>`;
  };
  content.innerHTML = `<div class="home">
    ${h.pending ? `<div class="callout"><span class="ki tile">${IC.wand}</span><div class="t"><b>${nf(h.pending)} öğe için yer önerisi hazır</b><span>Yanlış yerde duran dosyalar için düzenleyicinin önerdiği klasörleri incele.</span></div><button class="btn pri" data-view="organizer">İncele</button></div>` : ''}
    <h3>${h.folders.length ? 'Klasörlerim' : 'Hızlı erişim'}</h3>
    <div class="tiles">${fl.map((f) => `<button class="tile" data-go="${esc(f.path)}" title="${esc(f.path)}">${folderIcon('tile')}<span class="nm">${esc(f.name)}</span></button>`).join('')}</div>
    <h3>Depolama</h3>
    <div class="disks">${h.disks.map(disk).join('')}</div>
    <h3>Son açılanlar</h3>
    ${rec.length ? rowsList(rec, { loc: true, date: 'Son açılma' }) : '<div class="empty">İlk tarama bitince son açtığın dosyalar burada görünecek.</div>'}
  </div>`;
}

// ---------- klasör ----------
async function folder() {
  const p = view.path;
  setCrumbs(pathCrumbs(p));
  tools.innerHTML = `<button class="btn" id="toMap">${IC.pie}Alan haritası</button>`;
  $('#toMap').onclick = () => go({ name: 'map', path: p });
  const tn = [...document.querySelectorAll('.tn')].find((n) => n.dataset.p === p); if (tn) tn.classList.add('on');
  const rows = await api.invoke('listDir', p, false);
  if (view.name !== 'folder' || view.path !== p) return;
  content.innerHTML = rows.length ? rowsList(rows, { loc: false }) : '<div class="empty"><b>Bu klasör boş</b>Ya da içeriğine erişilemiyor.</div>';
}

// ---------- arama ----------
const KPILLS = ['belge', 'gorsel', 'video', 'klasor', 'arsiv', '3d'];
async function doSearch() {
  const term = view.q, seq = ++searchSeq;
  setCrumbs([{ label: 'Arama' }, { label: `“${term}”` }]);
  const res = await api.invoke('find', term, { limit: 150, kind: kindFilter || undefined, off: offChips });
  if (seq !== searchSeq || view.name !== 'search') return;
  chips.hidden = false;
  chips.innerHTML = res.chips.map((c) => `<button class="tok" data-off="${esc(c.id)}" title="Bu süzgeci kaldır">${esc(c.label)}<i>×</i></button>`).join('') + (res.chips.length ? '<span class="gap"></span>' : '')
    + KPILLS.map((k) => `<button class="pill ${kindFilter === k ? 'on' : ''}" data-k="${k}">${KIND_LABEL[k]}</button>`).join('');
  content.innerHTML = res.rows.length ? rowsList(res.rows, { loc: true })
    : `<div class="empty"><b>Sonuç yok</b>“${esc(term)}” ile eşleşen bir şey bulunamadı. Adını hatırlamıyorsan <a class="plink" id="askAi">asistana tarif et</a>.</div>`;
  const a = $('#askAi'); if (a) a.onclick = () => go({ name: 'assistant', ask: term });
}
chips.addEventListener('click', (e) => {
  const t = e.target.closest('[data-off]'); if (t) { offChips.push(t.dataset.off); return doSearch(); }
  const k = e.target.closest('[data-k]'); if (k) { kindFilter = kindFilter === k.dataset.k ? null : k.dataset.k; doSearch(); }
});
let qTimer;
q.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { const t = q.value.trim(); offChips = []; if (t) go({ name: 'search', q: t }); else if (view.name === 'search') goBack(); }, 90);
});

// ---------- asistan ----------
function assistant() {
  setCrumbs([{ label: 'Asistan' }]);
  tools.innerHTML = '<button class="btn" id="chatNew">Yeni sohbet</button>';
  content.className = 'content flush';
  content.innerHTML = '';
  chat = createChat(content);
  $('#chatNew').onclick = () => chat.clear();
  if (!cfg.hasKey) $('.chat-empty', content).insertAdjacentHTML('beforeend', '<span style="margin-top:12px">Önce <a class="plink" id="toSet">Ayarlar</a>’dan Anthropic API anahtarını gir.</span>');
  const s = $('#toSet'); if (s) s.onclick = () => go({ name: 'settings' });
  chat.focus();
  if (view.ask) { const t = view.ask; view.ask = null; chat.ask(t); }
}
api.on('chat:event', (ev) => chat && chat.onEvent(ev));

// ---------- düzenleyici ----------
async function organizerView(msg) {
  setCrumbs([{ label: 'Düzenleyici' }]);
  const list = await api.invoke('org:list');
  if (view.name !== 'organizer') return;
  const pend = list.filter((m) => m.status === 'pending'), past = list.filter((m) => m.status !== 'pending');
  drawNav(pend.length);
  const folders = cfg.folders;
  tools.innerHTML = `<span class="note" id="orgMsg">${esc(msg || '')}</span>${pend.length ? '<button class="btn" id="orgRej">Reddet</button><button class="btn pri" id="orgApp"></button>' : ''}<button class="btn ${pend.length ? '' : 'pri'}" id="orgRun">Şimdi tara</button>`;
  // Öneriler hedefin üst klasörüne göre gruplanır.
  const where = (dst) => { const d = dirName(dst).toLocaleLowerCase('tr'); const f = folders.find((x) => d === x.path.toLocaleLowerCase('tr') || d.startsWith(x.path.toLocaleLowerCase('tr') + '\\')); return f ? { top: f.name, rel: dirName(dst).slice(f.path.length + 1) } : { top: 'Diğer', rel: dirName(dst) }; };
  const groups = new Map();
  for (const m of pend) { const w = where(m.dst); m.w = w; if (!groups.has(w.top)) groups.set(w.top, []); groups.get(w.top).push(m); }
  const item = (m) => `<label class="mv"><input type="checkbox" class="cb" checked data-id="${m.id}">${kindIcon({ is_dir: m.is_dir, kind: m.is_dir ? 'klasor' : EXT_KIND[m.src.split('.').pop().toLowerCase()] || 'diger' }, true)}
    <div style="min-width:0"><div class="nm" title="${esc(m.src)}">${esc(baseName(m.src))}</div><div class="to">${esc(shortDir(dirName(m.src)))} → <b>${esc(m.w.rel || m.w.top)}</b></div><div class="why">${esc(m.reason || '')}</div></div>
    <button class="btn quiet" data-dest="${m.id}" title="Başka bir klasör seç">Değiştir</button></label>`;
  const old = (m) => `<div class="mv"><span></span>${kindIcon({ is_dir: m.is_dir, kind: m.is_dir ? 'klasor' : EXT_KIND[m.src.split('.').pop().toLowerCase()] || 'diger' }, true)}
    <div style="min-width:0"><div class="nm">${esc(baseName(m.src))}</div><div class="to">${esc(shortDir(dirName(m.src)))} → ${esc(shortDir(dirName(m.dst)))}</div></div>
    ${m.status === 'applied' ? `<button class="btn" data-undo="${m.id}">Geri al</button>` : `<span class="tag ${m.status === 'failed' ? 'bad' : ''}">${{ undone: 'geri alındı', failed: 'taşınamadı' }[m.status] || m.status}</span>`}</div>`;
  const o = cfg.organizer;
  content.innerHTML = `<div class="set" style="max-width:760px">
    <p class="sub" style="margin-top:0">Yanlış yerde duran dosya ve klasörler için Masaüstündeki klasörlerinden birini önerir. Masaüstündeki dağınık dosyalara, “Ayıklanacak” klasörüne, İndirilenler’e, Belgeler’e ve Resimler’e bakar. Hiçbir şeyi silmez; sen onaylamadan taşımaz, taşıdığını geri alabilirsin. ${o.enabled ? `Her gün ${o.hour}:00’dan sonra kendiliğinden ${o.auto ? 'düzenler' : 'öneri hazırlar'}.` : ''}</p>
    ${!folders.length ? '<div class="empty"><b>Masaüstünde klasör yok</b>Düzenleyici, Masaüstünde duran klasörleri ve klasör kısayollarını hedef olarak kullanır.</div>'
      : pend.length ? [...groups].sort((a, b) => a[0].localeCompare(b[0], 'tr', { numeric: true })).map(([top, ms]) => `<div class="mvg">${esc(top)}<small>${ms.length} öğe</small></div><div class="grp">${ms.map(item).join('')}</div>`).join('')
      : `<div class="empty"><b>Bekleyen öneri yok</b>${cfg.hasKey ? '“Şimdi tara” ile yanlış yerde duran dosyaları aratabilirsin.' : 'Düzenleyici için Ayarlar’dan Anthropic API anahtarını girmen gerekiyor.'}</div>`}
    ${past.length ? `<div class="gt">Geçmiş</div><div class="grp">${past.slice(0, 60).map(old).join('')}</div>` : ''}</div>`;
  const sel = () => [...content.querySelectorAll('input[data-id]:checked')].map((c) => Number(c.dataset.id));
  const count = () => { const b = $('#orgApp'); if (b) { const n = sel().length; b.textContent = `Taşı (${n})`; b.disabled = !n; } };
  content.querySelectorAll('input[data-id]').forEach((c) => c.onchange = count); count();
  $('#orgRun').onclick = async () => {
    $('#orgRun').disabled = true; $('#orgMsg').innerHTML = orb('mini') + '<span class="shim">Dosyalar inceleniyor</span>';
    const r = await api.invoke('org:run');
    if (r.error) return organizerView(r.error);
    organizerView(r.proposed ? `${r.proposed} öneri hazır` + (r.skipped ? `, ${r.skipped} öğe sonraki taramaya kaldı` : '') : r.noFolders ? '' : r.scanned ? 'İncelenen öğelerin yeri uygun görünüyor' : 'Yeri sorgulanacak öğe bulunamadı');
  };
  if (pend.length) {
    $('#orgApp').onclick = async () => { const r = await api.invoke('org:apply', sel()); cfg = await api.invoke('cfg:get'); organizerView(`${r.ok} öğe taşındı` + (r.failed.length ? `, ${r.failed.length} taşınamadı` : '')); };
    $('#orgRej').onclick = async () => { await api.invoke('org:reject', sel()); organizerView(); };
  }
  content.querySelectorAll('[data-dest]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    const m = pend.find((x) => x.id === Number(b.dataset.dest));
    const dir = await api.invoke('dialog:folder', dirName(m.dst));
    if (dir && await api.invoke('org:setDest', m.id, dir)) organizerView();
  });
  content.querySelectorAll('[data-undo]').forEach((b) => b.onclick = async () => { const r = await api.invoke('org:undo', Number(b.dataset.undo)); organizerView(r.ok ? 'Geri alındı' : 'Geri alınamadı: ' + r.error); });
}

// ---------- temizlik ----------
let cleanData = null, cleanScan = null;
async function cleanView(msg) {
  setCrumbs([{ label: 'Temizlik' }]);
  const intro = '<p class="sub" style="margin-top:0">Yalnızca kendiliğinden yeniden oluşan önbellek ve geçici dosyalar. Önce taranır; sen seçmeden hiçbir şey silinmez. Programlara, belgelere, İndirilenler’e ve kayıt defterine dokunulmaz.</p>';
  if (!cleanData) {
    content.innerHTML = `<div class="set">${intro}${loading()}</div>`;
    if (!cleanScan) cleanScan = api.invoke('clean:scan').finally(() => { cleanScan = null; }); // aynı anda tek tarama
    cleanData = await cleanScan;
    if (view.name !== 'clean') return;
  }
  const total = cleanData.reduce((s, c) => s + c.size, 0);
  tools.innerHTML = `<span class="note" id="clMsg">${esc(msg || '')}</span><button class="btn" id="clScan">Yeniden tara</button><button class="btn pri" id="clRun">Temizle</button>`;
  content.innerHTML = `<div class="set">${intro}
    <div class="grp">${cleanData.map((c) => `<label class="row" title="${esc(c.where.join('\n'))}"><input type="checkbox" class="cb" data-id="${c.id}" ${c.on ? 'checked' : ''} ${c.locked || !c.size ? 'disabled' : ''}>
      <div class="l">${esc(c.label)}<small>${esc(c.desc)}${c.locked ? ` <span style="color:var(--orange)">${esc(c.locked)}</span>` : ''}</small></div>
      <b style="${c.size ? '' : 'color:var(--label3);font-weight:400'}">${c.size ? fmtSize(c.size) : 'Boş'}</b></label>`).join('')}</div>
    <p class="sub" style="margin-top:12px">Bulunan toplam <b style="color:var(--label)">${fmtSize(total) || '0 B'}</b>. Silinenler geri dönüşüm kutusuna gitmez ve geri alınamaz; önbelleği silinen program ilk açılışta biraz yavaş olabilir.</p></div>`;
  const sel = () => [...content.querySelectorAll('input[data-id]:checked')].map((c) => c.dataset.id);
  const upd2 = () => { const ids = sel(); const sum = cleanData.filter((c) => ids.includes(c.id)).reduce((s, c) => s + c.size, 0); $('#clRun').textContent = ids.length ? `Temizle (${fmtSize(sum)})` : 'Temizle'; $('#clRun').disabled = !ids.length; };
  content.querySelectorAll('input[data-id]').forEach((i) => i.onchange = upd2); upd2();
  $('#clScan').onclick = () => { cleanData = null; cleanView(); };
  $('#clRun').onclick = async () => {
    const ids = sel(); if (!ids.length) return;
    const names = cleanData.filter((c) => ids.includes(c.id)).map((c) => '• ' + c.label + ' (' + fmtSize(c.size) + ')').join('\n');
    if (!confirm('Şunlar kalıcı olarak silinecek:\n\n' + names + '\n\nBu işlem geri alınamaz. Devam edilsin mi?')) return;
    $('#clRun').disabled = true; $('#clScan').disabled = true; $('#clMsg').innerHTML = orb('mini');
    const r = await api.invoke('clean:run', ids);
    cleanData = null;
    cleanView(r.error ? r.error : `${fmtSize(r.freed) || '0 B'} yer açıldı` + (r.skipped ? `, ${nf(r.skipped)} dosya kullanımda olduğu için atlandı` : ''));
  };
}

// ---------- ayarlar ----------
const SLOT_NAMES = ['Üst', 'Sağ üst', 'Sağ', 'Sağ alt', 'Alt', 'Sol alt', 'Sol', 'Sol üst'];
function settings() {
  setCrumbs([{ label: 'Ayarlar' }]);
  const o = cfg.organizer;
  const sw = (id, on) => `<input type="checkbox" class="sw" id="${id}" ${on ? 'checked' : ''}>`;
  const slotVal = (s) => (typeof s === 'string' ? s : 'folder:' + s.path);
  const slotOpts = (s) => {
    const cur = slotVal(s);
    const own = typeof s === 'object' && !cfg.folders.some((f) => f.path === s.path) ? `<option value="${esc(cur)}" selected>${esc(s.label || baseName(s.path))}</option>` : '';
    return Object.entries(RADIAL_ITEMS).map(([id, it]) => `<option value="${id}" ${cur === id ? 'selected' : ''}>${it.label}</option>`).join('')
      + (cfg.folders.length ? `<optgroup label="Klasörlerim">${cfg.folders.map((f) => `<option value="folder:${esc(f.path)}" ${cur === 'folder:' + f.path ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</optgroup>` : '')
      + own + '<option value="pick">Başka klasör…</option>';
  };
  content.innerHTML = `<div class="set">
    <div class="gt">Hızlı menü</div><div class="grp">
      <div class="row"><div class="l">Kısayol<small>Kutuya tıklayıp yeni tuş birleşimine bas. Hangi ekranda olursan ol menü ortada açılır.</small></div><input type="text" id="hot" value="${esc(cfg.hotkey.replace('Control', 'Ctrl').replace(/\+/g, ' + '))}" readonly style="width:150px;text-align:center"></div>
      <div class="row"><div class="l">Windows açılışında başlat<small>Kısayolun her zaman hazır olması için arka planda, sistem tepsisinde çalışır.</small></div>${sw('auto', cfg.autostart)}</div>
      <div class="row" style="padding-bottom:0"><div class="l">Menüdeki sekiz öğe<small>Her yöne bir eylem ya da kendi klasörlerinden birini koyabilirsin.</small></div></div>
      <div class="slots">${cfg.radial.map((s, i) => `<label>${SLOT_NAMES[i]}<select data-slot="${i}">${slotOpts(s)}</select></label>`).join('')}</div>
    </div>
    <div class="gt">Ekran görüntüsü</div><div class="grp">
      <div class="row"><div class="l">Kayıt klasörü<small title="${esc(cfg.shotDir || cfg.shotAuto)}">${esc(cfg.shotDir || cfg.shotAuto)}<br>Her ay için ayrı bir klasör açılır. Görüntü aynı anda panoya da kopyalanır.</small></div>${cfg.shotDir ? '<button class="btn quiet" id="shotReset">Varsayılan</button>' : ''}<button class="btn" id="shotPick">Değiştir</button></div>
    </div>
    <div class="gt">Güncelleme</div><div class="grp" id="updGrp"></div>
    <div class="gt">İndekslenen konumlar</div><div class="grp">
      ${cfg.roots.map((r, i) => `<div class="row"><div class="l">${esc(rootLabel(r.path))}${r.network ? '<small>Ağ sürücüsü: ilk tarama uzun sürebilir, günde bir kez yenilenir. Düzenleyici buraya dokunmaz.</small>' : isOff(r.path) ? '<small>Şu an takılı değil. Takınca kendiliğinden taranır.</small>' : r.usb ? '<small>Harici disk: takılınca ve Pusula’yı açtığında taranır.</small>' : ''}</div>${sw('root' + i, r.enabled)}</div>`).join('')}
      <div class="row"><div class="l">İndeksi yenile<small>Normalde gerekmez; değişiklikler anında, tam tarama günde bir kez kendiliğinden yapılır.</small></div><button class="btn" id="rescan">Şimdi tara</button></div>
    </div>
    <div class="gt">Yapay zekâ</div><div class="grp">
      <div class="row"><div class="l">Anthropic API anahtarı<small>${cfg.hasKey ? 'Kayıtlı. Windows ile şifrelenmiş olarak saklanıyor.' : 'Asistan ve düzenleyici için gerekli. console.anthropic.com üzerinden alınır; claude.ai aboneliğinden ayrıdır.'}</small></div>
        <input type="password" id="key" placeholder="${cfg.hasKey ? 'Değiştirmek için yaz' : 'sk-ant-…'}" style="width:190px"><button class="btn" id="keySave">Kaydet</button></div>
      <div class="row"><div class="l">Model<small>Sonnet hız ve zekâ dengesi için önerilir; Haiku çok daha ucuzdur.</small></div>
        <select id="model">${[['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-opus-5-5', 'Claude Opus 5.5']].map(([v, l]) => `<option value="${v}" ${cfg.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    <div class="gt">Düzenleyici</div><div class="grp">
      <div class="row"><div class="l">Günde bir kez tara<small>Yanlış yerde duran dosyalar için öneri hazırlar. Yalnızca dosya adı, tarih, boyut ve bulunduğu yer gönderilir; dosya içeriği gönderilmez.</small></div>${sw('oEn', o.enabled)}</div>
      <div class="row"><div class="l">Saat</div><input type="number" id="oHour" min="0" max="23" value="${o.hour}" style="width:64px"></div>
      <div class="row"><div class="l">Onay beklemeden taşı<small>Kapalıyken yalnızca öneri hazırlar, sen onaylarsın. Önce birkaç gün önerileri görmeni öneririm.</small></div>${sw('oAuto', o.auto)}</div>
    </div>
    <p class="sub" style="margin:16px 2px 0">Pusula ${esc(cfg.version || '')}</p></div>`;
  drawUpdate();
  const save = async (patch) => { const r = await api.invoke('cfg:set', patch); cfg = r; return r; };
  $('#auto').onchange = (e) => save({ autostart: e.target.checked });
  cfg.roots.forEach((r, i) => $('#root' + i).onchange = async (e) => { const roots = cfg.roots.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)); await save({ roots }); drawTree(); });
  $('#rescan').onclick = () => { api.invoke('rescan'); toast('Tarama başladı'); };
  $('#keySave').onclick = async () => { const v = $('#key').value.trim(); if (!v) return; cfg.hasKey = await api.invoke('key:set', v); settings(); toast('Anahtar kaydedildi'); };
  $('#model').onchange = (e) => save({ model: e.target.value });
  $('#oEn').onchange = (e) => save({ organizer: { enabled: e.target.checked } });
  $('#oAuto').onchange = (e) => save({ organizer: { auto: e.target.checked } });
  $('#oHour').onchange = (e) => save({ organizer: { hour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) } });
  content.querySelectorAll('[data-slot]').forEach((s) => s.onchange = async () => {
    const i = Number(s.dataset.slot); let v = s.value;
    if (v === 'pick') { const dir = await api.invoke('dialog:folder'); if (!dir) return settings(); v = 'folder:' + dir; }
    const radial = cfg.radial.slice();
    radial[i] = v.startsWith('folder:') ? { id: 'folder', path: v.slice(7), label: (cfg.folders.find((f) => f.path === v.slice(7)) || {}).name || baseName(v.slice(7)) } : v;
    await save({ radial }); settings();
  });
  $('#shotPick').onclick = async () => { const dir = await api.invoke('dialog:folder', cfg.shotDir || undefined); if (dir) { await save({ shotDir: dir }); settings(); } };
  if ($('#shotReset')) $('#shotReset').onclick = async () => { await save({ shotDir: '' }); settings(); };
  $('#hot').onkeydown = async (e) => {
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    if (!mods.length) return;
    const key = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const r = await save({ hotkey: [...mods, key].join('+') });
    e.target.value = r.hotkey.replace('Control', 'Ctrl').replace(/\+/g, ' + ');
    if (!r.hotkeyOk) toast('Bu kısayol başka bir uygulamada kullanılıyor');
  };
}

// ---------- güncelleme ----------
let upd = null;
function drawUpdate() {
  const b = $('#upd');
  b.hidden = !(upd && upd.available);
  if (upd && upd.available) b.title = `Pusula ${upd.available.version} hazır`;
  const g = $('#updGrp'); if (!g || !upd) return;
  const a = upd.available;
  const msg = upd.error ? `<span style="color:var(--red)">${esc(upd.error)}</span>`
    : !upd.configured ? 'Güncelleme kaynağı ayarlanmadı.'
    : upd.checking ? 'Denetleniyor'
    : a ? `<span style="color:var(--accent)">Pusula ${esc(a.version)} hazır.</span>` : upd.checkedAt ? `Pusula güncel. Son denetim ${fmtDate(upd.checkedAt)}.` : '';
  g.innerHTML = `<div class="row"><div class="l">Sürüm ${esc(upd.current)}<small>${msg}</small></div><button class="btn" id="updChk" ${upd.checking || upd.applying || !upd.configured ? 'disabled' : ''}>Güncellemeleri denetle</button></div>` +
    (a ? `<div class="row"><div class="l">Yeni sürüm ${esc(a.version)}<small>${esc(a.notes || 'Sürüm notu yok.')}${a.full || !upd.canApply ? '<br>Bu sürüm kurulum dosyasıyla yüklenir: indirme sayfası açılır.' : '<br>Güncelleme inince Pusula kendini yeniden başlatır.'}</small></div><button class="btn pri" id="updGo" ${upd.applying ? 'disabled' : ''}>${upd.applying ? 'Güncelleniyor' : a.full || !upd.canApply ? 'İndirme sayfası' : 'Şimdi güncelle'}</button></div>` : '');
  $('#updChk').onclick = async () => { upd = await api.invoke('upd:check'); drawUpdate(); };
  const go2 = $('#updGo'); if (go2) go2.onclick = async () => { upd = await api.invoke('upd:apply'); drawUpdate(); };
}
$('#upd').onclick = () => go({ name: 'settings' });
api.on('update:status', (st) => { upd = st; drawUpdate(); });

// ---------- başlangıç ----------
api.on('index:status', drawStatus);
api.on('drives:changed', async () => { cfg = await api.invoke('cfg:get'); drawTree(); if (view.name === 'home') home(); if (view.name === 'settings') settings(); });
api.on('organizer:changed', () => { if (view.name === 'organizer') organizerView(); });
api.on('nav', (v) => go({ name: v }));
// Yalnızca geliştirme testi: ekran görüntüsü aracının gönderdiği adımlar.
api.on('test', (s) => {
  const [a, b] = s.split(':');
  if (a === 'search') { q.value = b; go({ name: 'search', q: b }); }
  else if (a === 'chatdemo' || a === 'chatthink') { go({ name: 'assistant' }); api.invoke('recent', { limit: 40 }).then((r) => { const pdf = r.find((x) => /pdf$/i.test(x.name)) || r[0], img = r.find((x) => /(png|jpe?g)$/i.test(x.name)) || r[1]; if (a === 'chatthink') return chat.demo('fuar için gelen faturayı bulamıyorum', '', 'fuar fatura'); chat.demo('fuar için gelen faturayı bulamıyorum', 'Büyük olasılıkla şu dosya:\n\n`' + pdf.path + '`\n\nAynı gün kaydedilmiş bir görsel de var:\n\n`' + img.path + '`\n\nBulunduğu klasör:\n\n`' + pdf.parent + '`'); }); }
  else if (a === 'preview') { const els = rowEls(); const el = els.find((x) => new RegExp(b || '.', 'i').test(x.dataset.p)) || els[0]; if (el) select(el, true); }
  else if (a === 'keys') b.split('+').forEach((k) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k === 'Space' ? ' ' : k, bubbles: true })));
  else if (a === 'orgrun') { const r = $('#orgRun'); if (r) r.click(); }
  else if (a === 'orgapply') { const r = $('#orgApp'); if (r) r.click(); }
  else if (a === 'orgundo') { const r = content.querySelector('[data-undo]'); if (r) r.click(); }
  else if (a === 'updApply') api.invoke('upd:apply');
  else if (a === 'map' && b) go({ name: 'map', path: b + ':\\' });
  else if (a === 'folder') go({ name: 'folder', path: cfg.known[b || 'documents'] });
  else go({ name: a });
});
(async () => {
  cfg = await api.invoke('cfg:get');
  upd = await api.invoke('upd:get');
  drawTree(); drawStatus(await api.invoke('status')); render(); drawUpdate();
})();
