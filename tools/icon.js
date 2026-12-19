// Uygulama simgesini ve kurulum görsellerini üretir:
//   build/icon.ico (16–256 px, çok boyutlu), build/icon.png, src/icon.js (pencere ve tepsi için gömülü PNG),
//   build/installerSidebar.bmp (164x314), build/installerHeader.bmp (150x57)
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const root = path.join(__dirname, '..'), out = path.join(root, 'build');

// Simge: koyu yuvarlak köşeli kare, üstü beyaz altı mavi pusula iğnesi. RGBA döner.
function draw(N, SS = 4) {
  const px = Buffer.alloc(N * N * 4), r = N * 0.2266, c = N / 2;
  const inRR = (x, y) => { const cx = Math.min(Math.max(x, r), N - r), cy = Math.min(Math.max(y, r), N - r); return (x - cx) ** 2 + (y - cy) ** 2 <= r * r; };
  const inDia = (x, y) => Math.abs(x - c) / (N * 0.172) + Math.abs(y - c) / (N * 0.328) <= 1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
      const sx = x + (i + 0.5) / SS, sy = y + (j + 0.5) / SS;
      if (!inRR(sx, sy)) continue;
      A++;
      if (inDia(sx, sy)) { if (sy < c) { R += 255; G += 255; B += 255; } else { R += 10; G += 132; B += 255; } }
      else { R += 28; G += 28; B += 30; }
    }
    const o = (y * N + x) * 4, n = A || 1;
    px[o] = R / n; px[o + 1] = G / n; px[o + 2] = B / n; px[o + 3] = (A / (SS * SS)) * 255;
  }
  return px;
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(N, rgba) {
  const raw = Buffer.alloc(N * (N * 4 + 1));
  for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; rgba.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// ICO içindeki küçük boyutlar için klasik 32 bit bitmap (eski yükleyiciler PNG girişini okuyamaz).
function dib(N, rgba) {
  const head = Buffer.alloc(40); head.writeUInt32LE(40, 0); head.writeInt32LE(N, 4); head.writeInt32LE(N * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(N * N * 4, 20);
  const pix = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const s = ((N - 1 - y) * N + x) * 4, d = (y * N + x) * 4; pix[d] = rgba[s + 2]; pix[d + 1] = rgba[s + 1]; pix[d + 2] = rgba[s]; pix[d + 3] = rgba[s + 3]; }
  return Buffer.concat([head, pix, Buffer.alloc(Math.ceil(N / 32) * 4 * N)]);
}
function ico(sizes) {
  const imgs = sizes.map((N) => ({ N, data: N >= 256 ? png(N, draw(N)) : dib(N, draw(N)) }));
  const head = Buffer.alloc(6 + 16 * imgs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);
  let off = head.length;
  imgs.forEach((im, i) => { const e = 6 + i * 16; head[e] = im.N >= 256 ? 0 : im.N; head[e + 1] = im.N >= 256 ? 0 : im.N; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(im.data.length, e + 8); head.writeUInt32LE(off, e + 12); off += im.data.length; });
  return Buffer.concat([head, ...imgs.map((i) => i.data)]);
}
// Kurulum sihirbazı görselleri: 24 bit BMP. Açık zemin üzerinde simge.
function bmp(W, H, paint) {
  const row = Math.ceil(W * 3 / 4) * 4, data = Buffer.alloc(row * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = paint(x, y); const o = (H - 1 - y) * row + x * 3; data[o] = b; data[o + 1] = g; data[o + 2] = r; }
  const head = Buffer.alloc(54); head.write('BM'); head.writeUInt32LE(54 + data.length, 2); head.writeUInt32LE(54, 10); head.writeUInt32LE(40, 14); head.writeInt32LE(W, 18); head.writeInt32LE(H, 22); head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28); head.writeUInt32LE(data.length, 34);
  return Buffer.concat([head, data]);
}
function withIcon(W, H, size, ox, oy, bg) {
  const im = draw(size);
  return bmp(W, H, (x, y) => {
    const base = bg(x, y), ix = x - ox, iy = y - oy;
    if (ix < 0 || iy < 0 || ix >= size || iy >= size) return base;
    const o = (iy * size + ix) * 4, a = im[o + 3] / 255;
    return [0, 1, 2].map((k) => Math.round(im[o + k] * a + base[k] * (1 - a)));
  });
}

fs.mkdirSync(out, { recursive: true });
const p256 = png(256, draw(256));
fs.writeFileSync(path.join(out, 'icon.png'), p256);
fs.writeFileSync(path.join(out, 'icon.ico'), ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
fs.writeFileSync(path.join(root, 'src', 'icon.js'), `// tools/icon.js tarafından üretilir: pencere ve tepsi simgesi (256 px PNG).\nmodule.exports = 'data:image/png;base64,${p256.toString('base64')}';\n`);
// Kenar görseli: yukarıdan aşağı çok hafif koyulaşan açık gri zemin, üstte simge.
fs.writeFileSync(path.join(out, 'installerSidebar.bmp'), withIcon(164, 314, 84, 40, 54, (x, y) => { const v = Math.round(250 - (y / 314) * 10); return [v, v, v + 2 > 255 ? 255 : v + 2]; }));
fs.writeFileSync(path.join(out, 'installerHeader.bmp'), withIcon(150, 57, 36, 104, 10, () => [255, 255, 255]));
console.log('simge ve kurulum görselleri üretildi');
