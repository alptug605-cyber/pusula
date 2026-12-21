// Yalnızca geliştirme testi: pencerelerin ekran görüntüsünü dosyaya yazar (PUSULA_SHOT=klasör).
const fs = require('node:fs');
const path = require('node:path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ dir, getMain, getRadial, capture, toggleRadial, quit }) => {
  fs.mkdirSync(dir, { recursive: true });
  const snap = async (win, name) => fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  const steps = (process.env.PUSULA_STEPS || 'home').split(',');
  await wait(Number(process.env.PUSULA_WAIT || 4000));
  for (const s of steps) {
    if (s.startsWith('cap-')) { // ekran görüntüsü modülü: cap-start, cap-send:<mesaj>, cap-overlay, cap-card, cap-edit, cap-win:<başlık>, cap-info
      const [a, ...r] = s.split(':'), b = r.join(':'), d = () => capture.debug(), name = s.replace(/[^a-z0-9]/gi, '_');
      const view = () => d().session && d().session.views[0].win, ed = () => [...d().editors.values()][0];
      if (a === 'cap-start') { const t = Date.now(); await capture.start(); console.log('[cap] kaplama hazır', Date.now() - t, 'ms'); await wait(1500); }
      if (a === 'cap-time') { const t = Date.now(); capture.start(); let shown = 0, listed = 0; for (let i = 0; i < 400 && !(shown && listed); i++) { await wait(10); const S = d().session; if (S && !shown && S.views[0] && S.views[0].win.isVisible()) shown = Date.now() - t; if (S && !listed && S.wins.length) listed = Date.now() - t; } console.log('[cap] görünme', shown, 'ms, pencereler', listed, 'ms'); capture.cancel(); await wait(400); }
      if (a === 'cap-send') { view().webContents.send('test', b); await wait(900); }
      if (a === 'cap-overlay') await snap(view(), name);
      if (a === 'cap-info') { const S = d().session; console.log('[cap]', JSON.stringify(S.views.map((v) => ({ bounds: v.d.bounds, img: v.img.getSize(), scale: v.scale }))), 'pencere sayısı', S.wins.length, 'Pusula:', JSON.stringify(S.wins.filter((w) => /pusula/i.test(w.title) || w.title === 'Pusula').map((w) => ({ i: S.wins.indexOf(w), ...w })))); }
      if (a === 'cap-win') { const S = d().session, w = S.wins.find((x) => x.title === b); if (w) { view().webContents.send('test', 'hover:' + Math.round((w.x + w.width / 2) / S.views[0].scale) + 'x' + Math.round((w.y + 12) / S.views[0].scale)); await wait(500); view().webContents.send('test', 'take'); await wait(2500); } else console.log('[cap] pencere yok:', b); }
      if (a === 'cap-size') console.log('[cap] kaplama', JSON.stringify(view().getBounds()), await view().webContents.executeJavaScript('innerWidth+"x"+innerHeight+" hl="+document.querySelector("#hl").style.cssText+" dim="+getComputedStyle(document.querySelector("#dim")).opacity'));
      // Gerçek girdi olayları: cap-drag:<ov|ed>:x1xy1xx2xy2, cap-click:<ov|ed>:xxy, cap-key:<ov|ed>:Tuş, cap-type:metin
      const inp = (w, e) => w.webContents.sendInputEvent(e), tgt = (k) => (k === 'ed' ? ed().win : view());
      if (a === 'cap-drag' || a === 'cap-click') {
        const [k, n] = r, [x1, y1, x2 = x1, y2 = y1] = n.split('x').map(Number), w = tgt(k);
        inp(w, { type: 'mouseMove', x: x1, y: y1 }); await wait(60); inp(w, { type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 }); await wait(40);
        if (a === 'cap-drag') { for (let i = 1; i <= 8; i++) { inp(w, { type: 'mouseMove', x: Math.round(x1 + (x2 - x1) * i / 8), y: Math.round(y1 + (y2 - y1) * i / 8), button: 'left', modifiers: ['leftButtonDown'] }); await wait(25); } if (k === 'ov') console.log('[cap] sürüklerken:', await w.webContents.executeJavaScript('document.querySelector("#tag").textContent+" | çubuk "+getComputedStyle(document.querySelector("#bar")).opacity')); }
        inp(w, { type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 }); await wait(900);
        console.log('[cap]', s, '=> seçim açık:', !!d().session, 'çekim sayısı:', d().shots.size, 'kart:', !!d().card);
      }
      if (a === 'cap-key') { const w = tgt(r[0]); inp(w, { type: 'keyDown', keyCode: r[1] }); inp(w, { type: 'keyUp', keyCode: r[1] }); await wait(500); console.log('[cap]', s, '=> seçim açık:', !!d().session, 'çekim sayısı:', d().shots.size); }
      if (a === 'cap-type') { const w = ed().win; await w.webContents.insertText(b); await wait(150); }
      if (a === 'cap-tool') { await ed().win.webContents.executeJavaScript(`document.querySelector('[data-t="${b}"]').click()`); await wait(80); }
      if (a === 'cap-open') { const c = d().card; inp(c, { type: 'mouseMove', x: 130, y: 90 }); await wait(250); inp(c, { type: 'mouseDown', x: 130, y: 90, button: 'left', clickCount: 1 }); inp(c, { type: 'mouseUp', x: 130, y: 90, button: 'left', clickCount: 1 }); await wait(1600); console.log('[cap] küçük resme tıklayınca düzenleyici açıldı:', !!ed()); }
      if (a === 'cap-moveto') { const sh = [...d().shots.values()].pop(), old = sh.file; d().moveTo(sh, b); console.log('[cap] klasör değişti:', path.dirname(sh.file) === path.resolve(b), 'eski yerde kaldı mı:', fs.existsSync(old), 'yeni yerde:', fs.existsSync(sh.file)); }
      if (a === 'cap-dbl') { const [x, y] = b.split('x').map(Number), w = ed().win; for (const c of [1, 2]) { inp(w, { type: 'mouseDown', x, y, button: 'left', clickCount: c }); inp(w, { type: 'mouseUp', x, y, button: 'left', clickCount: c }); } await wait(400); }
      if (a === 'cap-shapes') console.log('[cap] şekiller:', await ed().win.webContents.executeJavaScript('JSON.stringify(shapes.map((s)=>s.t+(s.text?":"+s.text:"")+(s.x1!=null?"@"+Math.round(s.x1)+","+Math.round(s.y1):"")))+" secili="+(picked&&picked.t)'));
      if (a === 'cap-ed') await snap(ed().win, name);
      if (a === 'cap-undo') { await ed().win.webContents.executeJavaScript("document.querySelector('#undo').click()"); await wait(120); }
      if (a === 'cap-pick') { await ed().win.webContents.executeJavaScript(`document.querySelector('${b}').click()`); await wait(120); }
      if (a === 'cap-print') { const ws = await d().listWindows(), i = ws.findIndex((x) => x.title === b), t = Date.now(), im = i >= 0 && await d().printWindow(ws[i].hwnd); console.log('[cap] pencerenin kendisi: sıra', i, im ? JSON.stringify(im.getSize()) : 'alınamadı', Date.now() - t, 'ms', i >= 0 ? JSON.stringify([ws[i].width, ws[i].height]) : ''); if (im) fs.writeFileSync(path.join(dir, name + '.png'), im.toPNG()); }
      if (a === 'cap-card') { await wait(600); await snap(d().card, name); }
      if (a === 'cap-edit') { await d().card.webContents.executeJavaScript("document.querySelector('#ed').click()"); await wait(1500); ed().win.webContents.send('test', 'marks'); await wait(600); await snap(ed().win, name); }
      if (a === 'cap-save') { ed().win.webContents.send('test', 'save'); await wait(2000); console.log('[cap] kaydettikten sonra açık düzenleyici:', d().editors.size, 'kart:', !!d().card); }
      if (a === 'cap-files') for (const x of d().shots.values()) console.log('[cap] dosya', x.file.split('\\').slice(-2).join('\\'), fs.statSync(x.file).size);
      continue;
    }
    if (s.startsWith('radial')) {
      if (!getRadial().isVisible()) toggleRadial();
      await wait(600);
      getRadial().webContents.send('test', s);
      await wait(1200);
      await snap(getRadial(), s.replace(/[^a-z0-9]/gi, '_'));
      console.log('[shot]', s, 'pointerLock=', await getRadial().webContents.executeJavaScript('!!document.pointerLockElement'), 'bounds=', JSON.stringify(getRadial().getBounds()));
    } else {
      getMain().webContents.send('test', s);
      await wait(1500);
      await snap(getMain(), s.replace(/[^a-z0-9]/gi, '_'));
      if (process.env.PUSULA_EVAL) console.log('[eval]', s, await getMain().webContents.executeJavaScript(process.env.PUSULA_EVAL).catch((e) => 'HATA ' + e));
    }
  }
  quit();
};
