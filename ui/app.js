let cfg = null;
let view = { name: 'home' };
let kindFilter = null;
let chat = null;
let searchSeq = 0;
const content = $('#content'), crumbs = $('#crumbs'), chips = $('#chips'), q = $('#q');
const FOLD_COLORS = ['#f5b63a', '#60a5fa', '#a78bfa', '#34d399', '#fb7185', '#fbbf24', '#38bdf8', '#94a3b8'];
const colorOf = (s) => FOLD_COLORS[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % FOLD_COLORS.length];
const baseName = (p) => p.replace(/\\+$/, '').split('\\').pop() || p;
const rootLabel = (p) => (/^[A-Za-z]:\\$/.test(p) ? `Yerel Disk (${p.slice(0, 2)})` : baseName(p));

// ---------- kenar çubuğu ----------
$('#sIcon').innerHTML = IC.search;
const NAV = [['home', 'Ana Sayfa', IC.home], ['map', 'Disk haritası', IC.pie], ['clean', 'Temizlik', IC.broom], ['assistant', 'Asistan', IC.chat], ['organizer', 'Düzenleyici', IC.wand], ['settings', 'Ayarlar', IC.gear]];
function drawNav(pending = drawNav.pending || 0) {
  drawNav.pending = pending;
  $('#nav').innerHTML = NAV.map(([id, label, ic]) => `<button class="nv ${view.name === id ? 'on' : ''}" data-v="${id}">${ic}<span>${label}</span>${id === 'organizer' && pending ? `<span class="badge">${pending}</span>` : ''}</button>`).join('');
}
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('.nv'); if (b) go({ name: b.dataset.v }); });

function treeNode(p, label, icon, off) {
  const d = document.createElement('div');
  d.innerHTML = `<div class="tn ${off ? 'off' : ''}" data-p="${esc(p)}"><span class="tw">${IC.chev}</span><span class="ki" style="color:${icon ? '#71717a' : colorOf(p)}">${icon || IC.folder}</span><span class="nm">${esc(label)}</span></div><div class="tkids" hidden></div>`;
  return d;
}
function drawTree() {
  const t = $('#tree'); t.innerHTML = '';
  const k = cfg.known;
  for (const [p, l] of [[k.desktop, 'Masaüstü'], [k.downloads, 'İndirilenler'], [k.documents, 'Belgeler'], [k.pictures, 'Resimler']]) t.appendChild(treeNode(p, l));
  for (const r of cfg.roots) t.appendChild(treeNode(r.path, rootLabel(r.path) + (r.network ? ' · ağ' : ''), IC.drive, !r.enabled));
}
$('#tree').addEventListener('click', async (e) => {
  const n = e.target.closest('.tn'); if (!n) return;
  const p = n.dataset.p, kids = n.nextElementSibling;
  if (e.target.closest('.tw') || view.path === p) {
    const open = n.classList.toggle('open'); kids.hidden = !open;
    if (open && !kids.dataset.loaded) {
      kids.dataset.loaded = 1;
      const rows = await api.invoke('listDir', p, true);
      for (const r of rows.slice(0, 400)) kids.appendChild(treeNode(r.path, r.name));
      if (!rows.length) kids.innerHTML = '<div class="tn off" style="cursor:default">alt klasör yok</div>';
    }
  }
  if (!e.target.closest('.tw')) go({ name: 'folder', path: p });
});

function drawStatus(s) {
  const n = (s.count || 0).toLocaleString('tr-TR');
  $('#status').innerHTML = s.scanning
    ? `${orb('mini')}<span title="${esc(s.current || '')}">${n} öğe</span>`
    : s.content ? `${orb('mini')}<span>${n} öğe · ${(s.docs || 0).toLocaleString('tr-TR')} belge içeriği</span>`
    : `<span class="dot"></span><span>${n} öğe · ${(s.docs || 0).toLocaleString('tr-TR')} belge içeriği</span>`;
}

// ---------- satırlar ----------
function rowsTable(rows, withPath) {
  if (!rows.length) return '<div class="empty">Burada gösterilecek bir şey yok.</div>';
  return `<div class="tbl"><div class="tr th ${withPath ? '' : 'nop'}"><div>Ad</div>${withPath ? '<div>Konum</div>' : ''}<div>Değiştirilme</div><div class="s">Boyut</div><div></div></div>` +
    rows.map((r) => `<div class="tr ${withPath ? '' : 'nop'}" data-p="${esc(r.path)}" data-d="${r.is_dir}" title="${esc(r.path)}">
      <div class="n">${kindIcon(r)}<span>${esc(r.name)}</span>${r.snippet ? `<i class="snip" title="${esc(r.snippet)}">içerikte: ${esc(r.snippet)}</i>` : ''}</div>
      ${withPath ? `<div class="p" data-go="${esc(r.parent)}">${esc(r.parent)}</div>` : ''}
      <div class="d">${fmtDate(r.mtime)}</div><div class="s">${r.is_dir ? '' : fmtSize(r.size)}</div>
      <button class="ib" data-rev title="Klasörde göster">${IC.reveal}</button></div>`).join('') + '</div>';
}
content.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]'); if (g) return go({ name: 'folder', path: g.dataset.go });
  const c = e.target.closest('.card'); if (c) return go({ name: 'folder', path: c.dataset.p });
  const tr = e.target.closest('.tr[data-p]'); if (!tr) return;
  if (e.target.closest('[data-rev]')) return api.invoke('reveal', tr.dataset.p);
  if (tr.dataset.d === '1') go({ name: 'folder', path: tr.dataset.p });
});
content.addEventListener('dblclick', (e) => {
  const tr = e.target.closest('.tr[data-p]');
  if (tr && tr.dataset.d !== '1' && !e.target.closest('.p,.ib')) api.invoke('open', tr.dataset.p);
});
const cardHtml = (p, label, meta, color) => `<div class="card" data-p="${esc(p)}" title="${esc(p)}"><div class="fold" style="--c:${color || colorOf(p)}"><i></i></div><div class="nm">${esc(label)}</div><div class="mt">${esc(meta || '')}</div></div>`;

// ---------- görünümler ----------
const KCHIPS = ['belge', 'gorsel', 'video', 'klasor', 'arsiv', '3d'];
function drawChips() {
  chips.innerHTML = view.name === 'search' ? KCHIPS.map((k) => `<button class="chip ${kindFilter === k ? 'on' : ''}" data-k="${k}">${KIND_LABEL[k]}</button>`).join('') : '';
}
chips.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (!c) return; kindFilter = kindFilter === c.dataset.k ? null : c.dataset.k; render(); });

function setCrumbs(parts) { crumbs.innerHTML = parts.map((p, i) => (i ? IC.chev : '') + `<a ${p.path ? `data-go="${esc(p.path)}"` : ''}>${esc(p.label)}</a>`).join(''); }
crumbs.addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (a) go({ name: view.name === 'map' ? 'map' : 'folder', path: a.dataset.go }); });

function go(v) { view = v; if (v.name !== 'search') { q.value = ''; kindFilter = null; } render(); }

async function render() {
  drawNav(); drawChips();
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

async function home() {
  setCrumbs([{ label: 'Ana Sayfa' }]);
  const k = cfg.known;
  const quick = [[k.desktop, 'Masaüstü', '#60a5fa'], [k.downloads, 'İndirilenler', '#34d399'], [k.documents, 'Belgeler', '#f5b63a'], [k.pictures, 'Resimler', '#fb7185']]
    .map(([p, l, c]) => cardHtml(p, l, '', c)).join('');
  const drives = cfg.roots.filter((r) => r.enabled).map((r) => cardHtml(r.path, rootLabel(r.path), r.network ? 'ağ sürücüsü' : 'sürücü', '#94a3b8')).join('');
  content.innerHTML = `<h2>Hızlı erişim</h2><div class="cards">${quick}${drives}</div><h2>Son dosyalar</h2><div id="rec">${loading()}</div>`;
  const rows = await api.invoke('recent', { limit: 30 });
  if (view.name === 'home') $('#rec').innerHTML = rows.length ? rowsTable(rows, true) : '<div class="empty">İndeks hazırlanıyor; ilk tarama bitince son dosyaların burada görünecek.</div>';
}

async function folder() {
  const p = view.path;
  const parts = p.replace(/\\+$/, '').split('\\');
  setCrumbs(parts.map((seg, i) => ({ label: i === 0 ? seg + '\\' : seg, path: i === 0 ? seg + '\\' : parts.slice(0, i + 1).join('\\') })));
  const tn = [...document.querySelectorAll('.tn')].find((n) => n.dataset.p === p); if (tn) tn.classList.add('on');
  content.innerHTML = loading();
  const rows = await api.invoke('listDir', p, false);
  if (view.name !== 'folder' || view.path !== p) return;
  const dirs = rows.filter((r) => r.is_dir), files = rows.filter((r) => !r.is_dir);
  let h = '<div class="bar" style="float:right;margin:0"><button class="btn" id="toMap">Alan haritasında göster</button></div>';
  if (dirs.length) h += `<h2>Klasörler</h2>` + (dirs.length <= 24 ? `<div class="cards">${dirs.map((d) => cardHtml(d.path, d.name, fmtDate(d.mtime))).join('')}</div>` : rowsTable(dirs, false));
  if (files.length) h += `<h2>Dosyalar</h2>` + rowsTable(files, false);
  content.innerHTML = (dirs.length || files.length) ? h : '<div class="empty">Bu klasör boş (ya da erişilemiyor).</div>';
  const tm = $('#toMap'); if (tm) tm.onclick = () => go({ name: 'map', path: p });
}

async function doSearch() {
  const term = view.q, seq = ++searchSeq;
  setCrumbs([{ label: 'Arama' }, { label: `“${term}”` }]);
  const rows = await api.invoke('search', term, { limit: 150, kind: kindFilter || undefined });
  if (seq !== searchSeq || view.name !== 'search') return;
  content.innerHTML = rows.length ? rowsTable(rows, true)
    : `<div class="empty">“${esc(term)}” için sonuç yok.<br>Adını hatırlamıyorsan <a class="plink" id="askAi">asistana tarif et</a></div>`;
  const a = $('#askAi'); if (a) a.onclick = (e) => { e.stopPropagation(); go({ name: 'assistant', ask: term }); };
}
let qTimer;
q.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { const t = q.value.trim(); if (t) { view = { name: 'search', q: t }; render(); } else go({ name: 'home' }); }, 90);
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); }
  if (e.key === 'Escape' && document.activeElement === q) { q.blur(); go({ name: 'home' }); }
});

function assistant() {
  setCrumbs([{ label: 'Asistan' }]);
  content.className = 'content flush';
  content.innerHTML = '';
  chat = createChat(content);
  if (!cfg.hasKey) $('.chat-empty', content).insertAdjacentHTML('beforeend', '<span style="margin-top:8px">Önce <a class="plink" id="toSet">Ayarlar</a>’dan Anthropic API anahtarını gir.</span>');
  const s = $('#toSet'); if (s) s.onclick = (e) => { e.stopPropagation(); go({ name: 'settings' }); };
  chat.focus();
  if (view.ask) { const t = view.ask; view.ask = null; chat.ask(t); }
}
api.on('chat:event', (ev) => chat && chat.onEvent(ev));

async function organizerView() {
  setCrumbs([{ label: 'Düzenleyici' }]);
  const list = await api.invoke('org:list');
  if (view.name !== 'organizer') return;
  const pend = list.filter((m) => m.status === 'pending'), hist = list.filter((m) => m.status !== 'pending');
  drawNav(pend.length);
  const o = cfg.organizer;
  const mv = (m, pending) => `<div class="mv">${pending ? `<input type="checkbox" checked data-id="${m.id}">` : '<span></span>'}
    <div style="min-width:0"><b>${esc(baseName(m.src))}</b><div class="to">${esc(m.src.slice(0, m.src.lastIndexOf('\\')))} → ${esc(m.dst.slice(0, m.dst.lastIndexOf('\\')))}</div><div class="why">${esc(m.reason || '')}</div></div>
    ${pending ? '' : m.status === 'applied' ? `<button class="btn" data-undo="${m.id}">Geri al</button>` : `<span class="tag ${m.status === 'failed' ? 'bad' : ''}">${{ undone: 'geri alındı', failed: 'başarısız' }[m.status] || m.status}</span>`}</div>`;
  content.innerHTML = `<h2>Düzenleyici</h2>
    <p class="sub">${o.zones.map(baseName).join(' ve ')} içindeki dağınık dosyalar için <b>${esc(o.target)}</b> altında yer önerir. Hiçbir şeyi silmez, klasörlere dokunmaz, her taşıma geri alınabilir.
    ${o.enabled ? `Her gün ${o.hour}:00’dan sonra otomatik ${o.auto ? 'düzenler' : 'öneri hazırlar'}.` : 'Günlük çalışma şu an kapalı (Ayarlar’dan açılır).'}</p>
    <div class="bar"><button class="btn pri" id="orgRun">Şimdi tara</button><span class="note" id="orgMsg"></span><span class="grow"></span>
      ${pend.length ? `<button class="btn" id="orgRej">Seçilenleri reddet</button><button class="btn pri" id="orgApp">Seçilenleri taşı (${pend.length})</button>` : ''}</div>
    ${pend.length ? `<div class="tbl">${pend.map((m) => mv(m, true)).join('')}</div>` : '<div class="empty">Bekleyen öneri yok.</div>'}
    ${hist.length ? `<h2>Geçmiş</h2><div class="tbl">${hist.map((m) => mv(m, false)).join('')}</div>` : ''}`;
  const sel = () => [...content.querySelectorAll('input[data-id]:checked')].map((c) => Number(c.dataset.id));
  $('#orgRun').onclick = async () => {
    $('#orgRun').disabled = true; $('#orgMsg').innerHTML = orb('mini') + ' <span class="shim">Dosyalar inceleniyor</span>';
    const r = await api.invoke('org:run');
    if (r.error) { $('#orgRun').disabled = false; $('#orgMsg').textContent = r.error; return; }
    await organizerView();
    $('#orgMsg').textContent = r.proposed ? `${r.proposed} öneri hazır.` + (r.skipped ? ` ${r.skipped} dosya sonraki taramaya kaldı.` : '') : 'Düzenlenecek dosya bulunamadı.';
  };
  if (pend.length) {
    $('#orgApp').onclick = async () => { const r = await api.invoke('org:apply', sel()); await organizerView(); $('#orgMsg').textContent = `${r.ok} dosya taşındı` + (r.failed.length ? `, ${r.failed.length} başarısız.` : '.'); };
    $('#orgRej').onclick = async () => { await api.invoke('org:reject', sel()); organizerView(); };
  }
  content.querySelectorAll('[data-undo]').forEach((b) => b.onclick = async () => { const r = await api.invoke('org:undo', Number(b.dataset.undo)); await organizerView(); if (!r.ok) $('#orgMsg').textContent = 'Geri alınamadı: ' + r.error; });
}

function settings() {
  setCrumbs([{ label: 'Ayarlar' }]);
  const o = cfg.organizer;
  const sw = (id, on) => `<input type="checkbox" class="sw" id="${id}" ${on ? 'checked' : ''}>`;
  content.innerHTML = `<div class="set"><h2>Ayarlar</h2>
    <div class="gt">Hızlı menü</div><div class="grp">
      <div class="row"><div class="l">Kısayol<small>Kutuya tıklayıp yeni tuş birleşimine bas. Hangi ekranda olursan ol menü ortada açılır.</small></div><input type="text" id="hot" value="${esc(cfg.hotkey)}" readonly style="width:190px;text-align:center"></div>
      <div class="row"><div class="l">Windows açılışında başlat<small>Kısayolun her zaman hazır olması için arka planda (sistem tepsisinde) çalışır.</small></div>${sw('auto', cfg.autostart)}</div>
    </div>
    <div class="gt">Güncelleme</div><div class="grp" id="updGrp"></div>
    <div class="gt">İndekslenen konumlar</div><div class="grp">
      ${cfg.roots.map((r, i) => `<div class="row"><div class="l">${esc(rootLabel(r.path))}${r.network ? '<small>Ağ sürücüsü: ilk tarama uzun sürebilir, günde bir kez yenilenir. Düzenleyici buraya asla dokunmaz.</small>' : ''}</div>${sw('root' + i, r.enabled)}</div>`).join('')}
      <div class="row"><div class="l">İndeksi yenile<small>Normalde gerekmez; değişiklikler anında, tam tarama günde bir kez kendiliğinden yapılır.</small></div><button class="btn" id="rescan">Şimdi tara</button></div>
    </div>
    <div class="gt">Yapay zekâ</div><div class="grp">
      <div class="row"><div class="l">Anthropic API anahtarı<small>${cfg.hasKey ? 'Kayıtlı (Windows ile şifrelenmiş olarak saklanıyor).' : 'Asistan ve düzenleyici için gerekli. console.anthropic.com üzerinden alınır; claude.ai aboneliğinden ayrıdır.'}</small></div>
        <input type="password" id="key" placeholder="${cfg.hasKey ? '•••••••• (değiştir)' : 'sk-ant-…'}" style="width:210px"><button class="btn" id="keySave">Kaydet</button></div>
      <div class="row"><div class="l">Model<small>Sonnet hız/zekâ dengesi için önerilir; Haiku çok daha ucuzdur.</small></div>
        <select id="model">${[['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-opus-5-5', 'Claude Opus 5.5']].map(([v, l]) => `<option value="${v}" ${cfg.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    <div class="gt">Düzenleyici ajan</div><div class="grp">
      <div class="row"><div class="l">Günde bir kez çalıştır<small>${o.zones.map(baseName).join(', ')} içindeki dağınık dosyalar için öneri hazırlar. Yalnızca dosya adı, tarih ve boyut gönderilir; içerik gönderilmez.</small></div>${sw('oEn', o.enabled)}</div>
      <div class="row"><div class="l">Saat</div><input type="number" id="oHour" min="0" max="23" value="${o.hour}" style="width:70px"></div>
      <div class="row"><div class="l">Onay beklemeden taşı<small>Kapalıyken yalnızca öneri hazırlar, sen onaylarsın. Önce birkaç gün önerileri görmeni tavsiye ederim.</small></div>${sw('oAuto', o.auto)}</div>
      <div class="row"><div class="l">Hedef klasör<small>${esc(o.target)}</small></div></div>
    </div></div>`;
  const save = async (patch) => { const r = await api.invoke('cfg:set', patch); cfg = r; return r; };
  drawUpdate();
  $('#auto').onchange = (e) => save({ autostart: e.target.checked });
  cfg.roots.forEach((r, i) => $('#root' + i).onchange = async (e) => { const roots = cfg.roots.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)); await save({ roots }); drawTree(); });
  $('#rescan').onclick = () => api.invoke('rescan');
  $('#keySave').onclick = async () => { const v = $('#key').value.trim(); if (!v) return; cfg.hasKey = await api.invoke('key:set', v); settings(); };
  $('#model').onchange = (e) => save({ model: e.target.value });
  $('#oEn').onchange = (e) => save({ organizer: { enabled: e.target.checked } });
  $('#oAuto').onchange = (e) => save({ organizer: { auto: e.target.checked } });
  $('#oHour').onchange = (e) => save({ organizer: { hour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) } });
  $('#hot').onkeydown = async (e) => {
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    if (!mods.length) return;
    const key = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const r = await save({ hotkey: [...mods, key].join('+') });
    e.target.value = r.hotkey;
    if (!r.hotkeyOk) alert('Bu kısayol başka bir uygulamada kullanılıyor; eskisi korundu.');
  };
}

// ---------- temizlik ----------
let cleanData = null, cleanScan = null;
async function cleanView(msg) {
  setCrumbs([{ label: 'Temizlik' }]);
  const head = `<div class="set"><h2>Temizlik</h2>
    <p class="sub">Yalnızca kendiliğinden yeniden oluşan önbellek ve geçici dosyalar. Önce taranır; sen seçmeden hiçbir şey silinmez. Programlara, belgelere, İndirilenler’e ve kayıt defterine dokunulmaz.</p>`;
  if (!cleanData) {
    content.innerHTML = head + loading() + '</div>';
    if (!cleanScan) cleanScan = api.invoke('clean:scan').finally(() => { cleanScan = null; }); // aynı anda tek tarama
    const d = await cleanScan;
    cleanData = d;
    if (view.name !== 'clean') return;
  }
  const total = cleanData.reduce((s, c) => s + c.size, 0);
  content.innerHTML = head + `<div class="bar"><button class="btn" id="clScan">Yeniden tara</button><span class="note" id="clMsg">${esc(msg || '')}</span><span class="grow"></span><button class="btn pri" id="clRun">Seçilenleri temizle</button></div>
    <div class="grp">${cleanData.map((c) => `<label class="row" title="${esc(c.where.join('\n'))}"><input type="checkbox" data-id="${c.id}" ${c.on ? 'checked' : ''} ${c.locked || !c.size ? 'disabled' : ''}>
      <div class="l">${esc(c.label)}<small>${esc(c.desc)}${c.locked ? ` <b style="color:#b45309">${esc(c.locked)}</b>` : ''}</small></div>
      <b style="white-space:nowrap">${c.size ? fmtSize(c.size) : 'boş'}</b></label>`).join('')}</div>
    <p class="sub" style="margin-top:12px">Bulunan toplam: <b>${fmtSize(total) || '0 B'}</b>. Silinenler geri dönüşüm kutusuna gitmez, geri alınamaz. Önbelleği silinen program ilk açılışta biraz yavaş olabilir.</p></div>`;
  const sel = () => [...content.querySelectorAll('input[data-id]:checked')].map((c) => c.dataset.id);
  const upd2 = () => { const ids = sel(); const sum = cleanData.filter((c) => ids.includes(c.id)).reduce((s, c) => s + c.size, 0); $('#clRun').textContent = ids.length ? `Seçilenleri temizle (${fmtSize(sum)})` : 'Seçilenleri temizle'; $('#clRun').disabled = !ids.length; };
  content.querySelectorAll('input[data-id]').forEach((i) => i.onchange = upd2); upd2();
  $('#clScan').onclick = () => { cleanData = null; cleanView(); };
  $('#clRun').onclick = async () => {
    const ids = sel(); if (!ids.length) return;
    const names = cleanData.filter((c) => ids.includes(c.id)).map((c) => '• ' + c.label + ' (' + fmtSize(c.size) + ')').join('\n');
    if (!confirm('Şunlar kalıcı olarak silinecek:\n\n' + names + '\n\nBu işlem geri alınamaz. Devam edilsin mi?')) return;
    $('#clRun').disabled = true; $('#clScan').disabled = true; $('#clMsg').innerHTML = orb('mini');
    const r = await api.invoke('clean:run', ids);
    cleanData = null;
    cleanView(r.error ? r.error : `${fmtSize(r.freed) || '0 B'} yer açıldı, ${r.deleted.toLocaleString('tr-TR')} dosya silindi` + (r.skipped ? `, ${r.skipped.toLocaleString('tr-TR')} dosya kullanımda olduğu için atlandı.` : '.'));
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
  const when = upd.checkedAt ? `Son denetim: ${fmtDate(upd.checkedAt)}.` : '';
  const msg = upd.error ? `<span style="color:#b91c1c">${esc(upd.error)}</span>`
    : !upd.configured ? 'Güncelleme kaynağı henüz ayarlanmadı.'
    : upd.checking ? 'Denetleniyor…'
    : a ? `<b style="color:var(--accent)">Pusula ${esc(a.version)} hazır.</b>` : (upd.checkedAt ? 'Pusula güncel. ' : '') + when;
  g.innerHTML = `<div class="row"><div class="l">Sürüm ${esc(upd.current)}<small>${msg}</small></div><button class="btn" id="updChk" ${upd.checking || upd.applying || !upd.configured ? 'disabled' : ''}>Güncellemeleri denetle</button></div>` +
    (a ? `<div class="row"><div class="l">Yeni sürüm: ${esc(a.version)}${a.date ? ' · ' + esc(a.date) : ''}<small>${esc(a.notes || 'Sürüm notu yok.')}${a.full || !upd.canApply ? '<br>Bu sürüm tam paketle kurulur: indirme sayfası açılır, yeni zip’i eskisinin yerine çıkarırsın.' : '<br>Güncelleme inince Pusula kendini yeniden başlatır.'}</small></div><button class="btn pri" id="updGo" ${upd.applying ? 'disabled' : ''}>${upd.applying ? 'Güncelleniyor…' : a.full || !upd.canApply ? 'İndirme sayfasını aç' : 'Şimdi güncelle'}</button></div>` : '');
  $('#updChk').onclick = async () => { upd = await api.invoke('upd:check'); drawUpdate(); };
  const go2 = $('#updGo'); if (go2) go2.onclick = async () => { upd = await api.invoke('upd:apply'); drawUpdate(); };
}
$('#upd').onclick = () => go({ name: 'settings' });
api.on('update:status', (st) => { upd = st; drawUpdate(); });

// ---------- başlangıç ----------
api.on('index:status', drawStatus);
api.on('organizer:changed', () => { if (view.name === 'organizer') organizerView(); });
api.on('nav', (v) => go({ name: v }));
api.on('test', (s) => {
  const [a, b] = s.split(':');
  if (a === 'search') { q.value = b; view = { name: 'search', q: b }; render(); }
  else if (a === 'chatdemo' || a === 'chatthink') { go({ name: 'assistant' }); api.invoke('recent', { limit: 40 }).then((r) => { const pdf = r.find((x) => /pdf$/i.test(x.name)) || r[0], img = r.find((x) => /(png|jpe?g)$/i.test(x.name)) || r[1]; if (a === 'chatthink') return chat.demo('fuar için gelen faturayı bulamıyorum', '', 'fuar fatura'); chat.demo('fuar için gelen faturayı bulamıyorum', 'Büyük olasılıkla şu dosya:\n\n`' + pdf.path + '`\n\nAynı gün kaydedilmiş bir görsel de var:\n\n`' + img.path + '`\n\nBulunduğu klasör:\n\n`' + pdf.parent + '`\n\nKalıcı bir klasöre taşımak isteyebilirsin. Eski yeri artık yok:\n\n`C:\\Eski\\Yer\\silinmis-dosya.pdf`'); }); }
  else if (a === 'updApply') api.invoke('upd:apply');
  else if (a === 'map' && b) go({ name: 'map', path: b + ':\\' });
  else if (a === 'folder') go({ name: 'folder', path: cfg.known[b || 'documents'] });
  else go({ name: a });
});
(async () => {
  cfg = await api.invoke('cfg:get');
  $('#brandSub').textContent = cfg.hotkey.replace('Control', 'Ctrl').replace(/\+/g, ' + ');
  upd = await api.invoke('upd:get');
  drawTree(); drawStatus(await api.invoke('status')); render(); drawUpdate();
  const list = await api.invoke('org:list'); drawNav(list.filter((m) => m.status === 'pending').length);
})();
