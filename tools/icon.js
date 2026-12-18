// Uygulama simgesini üretir: build/icon.ico (256 px, PNG gömülü) ve build/icon.png
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const N = 256, SS = 4;
const inRR = (x, y, r) => { const cx = Math.min(Math.max(x, r), N - r), cy = Math.min(Math.max(y, r), N - r); return (x - cx) ** 2 + (y - cy) ** 2 <= r * r; };
const inDia = (x, y) => Math.abs(x - 128) / 44 + Math.abs(y - 128) / 84 <= 1;
const px = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) {
  px[y * (N * 4 + 1)] = 0;
  for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
      const sx = x + (i + 0.5) / SS, sy = y + (j + 0.5) / SS;
      if (!inRR(sx, sy, 58)) continue;
      a++;
      if (inDia(sx, sy)) { if (sy < 128) { r += 255; g += 255; b += 255; } else { r += 59; g += 130; b += 246; } }
      else { r += 17; g += 17; b += 19; }
    }
    const o = y * (N * 4 + 1) + 1 + x * 4, n = a || 1;
    px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n; px[o + 3] = (a / (SS * SS)) * 255;
  }
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(px, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
const head = Buffer.alloc(22); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[9] = 0; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
const out = path.join(__dirname, '..', 'build');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.png'), png);
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([head, png]));
console.log('icon', png.length, 'bayt');
