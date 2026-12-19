// Yalnızca geliştirme testi: pencerelerin ekran görüntüsünü dosyaya yazar (PUSULA_SHOT=klasör).
const fs = require('node:fs');
const path = require('node:path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ dir, getMain, getRadial, toggleRadial, quit }) => {
  fs.mkdirSync(dir, { recursive: true });
  const snap = async (win, name) => fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  const steps = (process.env.PUSULA_STEPS || 'home').split(',');
  await wait(Number(process.env.PUSULA_WAIT || 4000));
  for (const s of steps) {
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
