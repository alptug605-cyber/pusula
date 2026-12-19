// Disk haritası görünümü: solda boyuta göre liste, sağda iki seviyeli alan haritası (treemap).
// app.js'teki view, content, go, setCrumbs, cfg, baseName, rootLabel değişkenlerini kullanır.
const MAP_COL = { ...KIND_COLOR, klasor: '#94a3b8', kucuk: '#cbd5e1', sistem: '#78716c' };
const MAP_LABEL = { ...KIND_LABEL, kucuk: 'Küçük öğeler (gruplu)', sistem: 'Sistem ve uygulama verisi' };
let mapSort = 'size';
let mapRO = null;
let mapSeq = 0;
const nf = (n) => (n || 0).toLocaleString('tr-TR');
const pct = (a, b) => (b ? '%' + (a / b * 100).toFixed(a / b < 0.1 ? 1 : 0).replace('.', ',') : '');

// Kareye en yakın dikdörtgenler üreten standart yerleşim. items boyuta göre azalan sıralı olmalı.
function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, i) => s + i.size, 0);
  if (!total || w <= 0 || h <= 0) return out;
  const k = (w * h) / total;
  let rest = items.map((it) => ({ it, a: it.size * k })).filter((r) => r.a > 0);
  const worst = (row, s, short) => { let m = 0; for (const r of row) m = Math.max(m, (short * short * r.a) / (s * s), (s * s) / (short * short * r.a)); return m; };
  while (rest.length) {
    const short = Math.min(w, h);
    const row = [rest[0]]; let s = rest[0].a; let cur = worst(row, s, short); let n = 1;
    while (n < rest.length) {
      const cand = row.concat(rest[n]); const ns = s + rest[n].a; const nw = worst(cand, ns, short);
      if (nw > cur) break;
      row.push(rest[n]); s = ns; cur = nw; n++;
    }
    if (w >= h) { const cw = s / h; let cy = y; for (const r of row) { const ch = r.a / cw; out.push({ it: r.it, x, y: cy, w: cw, h: ch }); cy += ch; } x += cw; w -= cw; }
    else { const rh = s / w; let cx = x; for (const r of row) { const cw = r.a / rh; out.push({ it: r.it, x: cx, y, w: cw, h: rh }); cx += cw; } y += rh; h -= rh; }
    rest = rest.slice(n);
  }
  return out;
}

function drawTreemap(el, data) {
  const W = el.clientWidth, H = el.clientHeight;
  if (W < 40 || H < 40) return;
  let items = data.children.filter((c) => c.size > 0);
  const min = data.size * 0.004;
  const big = items.filter((c, i) => c.size >= min && i < 60);
  const smallSize = items.slice(big.length).reduce((s, c) => s + c.size, 0);
  items = big;
  if (smallSize > 0) items.push({ name: `${nf(data.children.length - big.length)} küçük öğe`, path: '', is_dir: 0, size: smallSize, kind: 'kucuk', kids: [] });
  items.sort((a, b) => b.size - a.size);
  const box = (r, it, cls, inner) => {
    const w = r.w - 2, h = r.h - 2;
    if (w < 2 || h < 2) return '';
    const col = MAP_COL[it.kind] || MAP_COL.diger;
    const lbl = w > 52 && h > 20 ? `<b>${esc(it.name)}</b>` + (h > 38 ? `<i>${fmtSize(it.size)}</i>` : '') : '';
    return `<div class="tb ${cls} ${it.kind === 'kucuk' ? 'hatch' : ''}" style="--i:${Math.min(tbN++, 36)};left:${r.x + 1}px;top:${r.y + 1}px;width:${w}px;height:${h}px;--c:${col}" data-p="${esc(it.path)}" data-d="${it.is_dir}" title="${esc(it.name)} · ${fmtSize(it.size)} · ${pct(it.size, data.size)}">${inner != null ? inner : lbl}</div>`;
  };
  let html = '', tbN = 0;
  for (const r of squarify(items, 0, 0, W, H)) {
    const it = r.it;
    if (it.is_dir && it.kids && it.kids.length && r.w > 70 && r.h > 54) {
      const head = `<div class="th"><b>${esc(it.name)}</b><i>${fmtSize(it.size)}</i></div>`;
      const kids = squarify(it.kids, 3, 24, r.w - 8, r.h - 29).map((k) => box(k, k.it, 'kid')).join('');
      html += box(r, it, 'grp', head + kids);
    } else html += box(r, it, 'leaf');
  }
  el.innerHTML = html;
}

async function mapView() {
  const roots = cfg.roots.filter((r) => r.enabled);
  const p = view.path || (roots[0] && roots[0].path) || cfg.home;
  view.path = p;
  const seq = ++mapSeq;
  const parts = p.replace(/\\+$/, '').split('\\');
  setCrumbs([{ label: 'Disk haritası' }].concat(parts.map((seg, i) => ({ label: i === 0 ? seg + '\\' : seg, path: i === 0 ? seg + '\\' : parts.slice(0, i + 1).join('\\') }))));
  content.className = 'content flush';
  if (!content.querySelector('.dm')) content.innerHTML = loading();
  const data = await api.invoke('map:get', p);
  if (seq !== mapSeq || view.name !== 'map') return;
  if (mapRO) { mapRO.disconnect(); mapRO = null; }
  // Tek bir alt klasör neredeyse her şeyi kaplıyorsa harita onun içini gösterir (ör. C:\\Users\\ad).
  let tmData = data;
  for (let i = 0; i < 5; i++) {
    const c = tmData.children[0];
    if (!c || !c.is_dir || c.size < tmData.size * 0.9) break;
    tmData = await api.invoke('map:get', c.path);
  }
  if (seq !== mapSeq || view.name !== 'map') return;
  // Bir kutunun neredeyse tamamı tek alt klasörse (ör. Users\\ad) kutu onun içini gösterir.
  const tmView = { ...tmData, children: tmData.children.map((c) => ({ ...c })) };
  for (const c of tmView.children.slice(0, 6)) {
    for (let i = 0; i < 3; i++) {
      const k = c.kids && c.kids[0];
      if (!c.is_dir || !k || !k.is_dir || k.kind === 'kucuk' || k.path === c.path || k.size < c.size * 0.85) break;
      const sub = await api.invoke('map:get', k.path);
      c.name += '\\' + k.name; c.path = k.path; c.kids = sub.children.filter((x) => x.size > 0).slice(0, 14).map((x) => ({ name: x.name, path: x.path, is_dir: x.is_dir, size: x.size, kind: x.kind }));
    }
  }
  if (seq !== mapSeq || view.name !== 'map') return;
  const tmNote = tmData === data ? '' : ` · ${esc(tmData.path.slice(p.replace(/\\+$/, '').length + 1))} içi`;

  const isRoot = parts.length === 1;
  const parent = isRoot ? null : parts.length === 2 ? parts[0] + '\\' : parts.slice(0, -1).join('\\');
  const cats = Object.entries(data.cats).sort((a, b) => b[1] - a[1]);
  const kids = data.children.filter((c) => c.size > 0 || c.files > 0);
  if (mapSort === 'name') kids.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  if (mapSort === 'date') kids.sort((a, b) => b.mtime - a.mtime);
  const max = data.children.length ? data.children[0].size : 0;
  let diskLine = '';
  if (data.disk) {
    const used = data.disk.total - data.disk.free, rest = Math.max(0, used - data.size);
    diskLine = `<div class="dm-disk" title="Sistem ve uygulama verisi (Windows, programlar, AppData) yalnızca ölçülür, aramaya girmez. Ölçülemeyen kısım: sayfalama ve hazırda bekletme dosyaları, geri yükleme noktaları, erişim izni olmayan klasörler.">Diskte <b>${fmtSize(used)}</b> dolu, ${fmtSize(data.disk.free)} boş.` +
      (data.measured ? ` <b>${fmtSize(data.measured)}</b> sistem ve uygulama verisi.` : '') +
      (rest > used * 0.02 ? ` <b>${fmtSize(rest)}</b> ölçülemedi (korumalı sistem dosyaları).` : '') + '</div>';
  }
  const row = (c) => `<div class="dr" data-p="${esc(c.path)}" data-d="${c.is_dir}" title="${esc(c.path)}">
      <span class="di" style="--c:${MAP_COL[c.kind] || MAP_COL.diger}">${c.is_dir ? IC.folder : IC.file}</span>
      <div class="dx"><div class="d1"><b>${esc(c.name)}</b><span>${fmtSize(c.size)}</span></div>
      <div class="db"><i style="width:${max ? Math.max(0.5, c.size / max * 100) : 0}%;background:${MAP_COL[c.kind] || MAP_COL.diger}"></i></div>
      <div class="d2"><span>${c.is_dir ? `${nf(c.files)} dosya · ${nf(c.dirs)} klasör · ` : (MAP_LABEL[c.kind] || '') + ' · '}${fmtDate(c.mtime)}</span><span>${pct(c.size, data.size)}</span></div></div>
      <button class="ib" data-rev title="Klasörde göster">${IC.reveal}</button></div>`;

  content.innerHTML = `<div class="dm">
    <div class="dm-l">
      <div class="dm-head">
        <div class="dm-drives">${roots.map((r) => `<button class="chip ${p.toLowerCase().startsWith(r.path.toLowerCase()) ? 'on' : ''}" data-root="${esc(r.path)}">${esc(rootLabel(r.path))}</button>`).join('')}</div>
        <div class="dm-title"><button class="ib up" id="dmUp" ${parent ? '' : 'disabled'} title="Üst klasör">${IC.chev}</button><b>${esc(isRoot ? rootLabel(p) : baseName(p))}</b><span>${fmtSize(data.size) || '0 B'}</span></div>
        <div class="dm-sub">${nf(data.files)} dosya · ${nf(data.dirs)} klasör${data.mtime ? ' · son değişiklik ' + fmtDate(data.mtime) : ''}</div>
        <div class="dm-stack">${cats.map(([k, v]) => `<i style="flex:${v};background:${MAP_COL[k]}" title="${MAP_LABEL[k]} · ${fmtSize(v)}"></i>`).join('')}</div>
        <div class="dm-leg">${cats.filter(([, v]) => v > data.size * 0.01).slice(0, 5).map(([k, v]) => `<span><i style="background:${MAP_COL[k]}"></i>${MAP_LABEL[k]} ${pct(v, data.size)}</span>`).join('')}</div>
        ${diskLine}
        <div class="dm-tools"><div class="seg">${[['size', 'Boyut'], ['name', 'Ad'], ['date', 'Tarih']].map(([k, l]) => `<button class="${mapSort === k ? 'on' : ''}" data-sort="${k}">${l}</button>`).join('')}</div><span>${nf(data.children.length + data.more)} öğe</span></div>
      </div>
      <div class="dm-list">${kids.length ? kids.map(row).join('') : '<div class="empty">Bu klasörün içi için ayrıntı tutulmuyor.</div>'}${data.more ? `<div class="empty" style="padding:14px 0">ve ${nf(data.more)} küçük öğe daha</div>` : ''}</div>
    </div>
    <div class="dm-r">
      <div class="dm-rt"><b>Alan haritası${tmNote}</b><small>Kutunun büyüklüğü kapladığı alanla orantılı · rengi içeriğin türü · tıklayınca içine girer</small></div>
      <div class="dm-tm" id="tm"></div>
      <div class="dm-leg">${cats.map(([k]) => `<span><i style="background:${MAP_COL[k]}"></i>${MAP_LABEL[k]}</span>`).join('')}<span><i class="hatch" style="--c:${MAP_COL.kucuk}"></i>${MAP_LABEL.kucuk}</span></div>
    </div></div>`;

  const dm = content.querySelector('.dm'), tm = $('#tm');
  dm.querySelector('.dm-list').scrollTop = 0;
  drawTreemap(tm, tmView);
  let t; mapRO = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => drawTreemap(tm, tmView), 80); }); mapRO.observe(tm);
  if (parent) $('#dmUp').onclick = () => go({ name: 'map', path: parent });
  dm.addEventListener('click', (e) => {
    const rt = e.target.closest('[data-root]'); if (rt) return go({ name: 'map', path: rt.dataset.root });
    const so = e.target.closest('[data-sort]'); if (so) { mapSort = so.dataset.sort; return mapView(); }
    const n = e.target.closest('.dr,.tb'); if (!n || !n.dataset.p) return;
    if (e.target.closest('[data-rev]')) return api.invoke('reveal', n.dataset.p);
    if (n.dataset.d === '1' && n.dataset.p !== p) go({ name: 'map', path: n.dataset.p });
  });
  dm.addEventListener('dblclick', (e) => { const n = e.target.closest('.dr,.tb'); if (n && n.dataset.p && n.dataset.d !== '1') api.invoke('open', n.dataset.p); });
}
