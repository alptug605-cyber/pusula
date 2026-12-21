// Dosyadan düz metin önizlemesi çıkarır (txt/md/csv/kod + docx/pptx/xlsx). Bağımlılıksız mini zip okuyucu.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const TEXT = new Set(['txt', 'md', 'csv', 'json', 'log', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'py', 'ini', 'yml', 'yaml', 'rtf', 'srt', 'sql', 'bat', 'ps1', 'tsv']);
const MAX_FILE = 30 * 1024 * 1024;
const MAX_UNZIP = 64 * 1024 * 1024; // küçük görünüp belleği dolduracak kadar büyük açılan belgelere karşı toplam sınır

function zipEntries(buf) {
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('zip değil');
  const count = buf.readUInt16LE(i + 10);
  let p = buf.readUInt32LE(i + 16);
  const out = [];
  for (let n = 0; n < count && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    out.push({ name: buf.toString('utf8', p + 46, p + 46 + nl), method, csize, off });
    p += 46 + nl + el + cl;
  }
  return out;
}
function zipRead(buf, e, max) {
  const nl = buf.readUInt16LE(e.off + 26), el = buf.readUInt16LE(e.off + 28);
  const start = e.off + 30 + nl + el;
  const data = buf.subarray(start, start + e.csize);
  return e.method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: max });
}
function xmlText(xml) {
  return xml.replace(/<\/(w:p|a:p|si|row)>/g, '\n').replace(/<[^<>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

function extractText(file, maxChars = 6000) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('dosya değil');
  if (st.size > MAX_FILE) throw new Error('dosya çok büyük (30 MB üstü), içerik okunmadı');
  const ext = path.extname(file).slice(1).toLowerCase();
  let text;
  if (TEXT.has(ext)) {
    text = fs.readFileSync(file, 'utf8');
  } else if (['docx', 'pptx', 'xlsx'].includes(ext)) {
    const buf = fs.readFileSync(file);
    const ents = zipEntries(buf);
    const want = ext === 'docx' ? (n) => n === 'word/document.xml'
      : ext === 'pptx' ? (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)
      : (n) => n === 'xl/sharedStrings.xml';
    let left = MAX_UNZIP;
    text = ents.filter((e) => want(e.name)).map((e) => { const raw = zipRead(buf, e, left); left = Math.max(1, left - raw.length); return xmlText(raw.toString('utf8')); }).join('\n---\n');
  } else {
    throw new Error(`.${ext} içeriği henüz okunamıyor (yalnızca ad ve konumdan değerlendir)`);
  }
  const total = text.length;
  if (total > maxChars) return text.slice(0, maxChars) + `\n\n[KESİLDİ: toplam ${total} karakterin ilk ${maxChars} karakteri gösterildi]`;
  return text || '[boş]';
}

let pdfjs = null;
async function pdfText(file, maxPages = 15) {
  if (!pdfjs) {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // Electron süreçlerinde pdf.js Node ortamını tanımıyor; işçi modülünün yolunu elle veriyoruz (aynı iş parçacığında çalışır).
    pdfjs.GlobalWorkerOptions.workerSrc = require('node:url').pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  }
  const data = new Uint8Array(fs.readFileSync(file));
  const task = pdfjs.getDocument({ data, useSystemFonts: true, disableFontFace: true, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  try {
    const parts = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      parts.push(tc.items.map((it) => it.str).join(' '));
      page.cleanup();
    }
    return parts.join('\n').replace(/[ \t]+/g, ' ').trim();
  } finally { try { await task.destroy(); } catch {} }
}

const CONTENT_EXT = ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'];

// PDF dahil tüm desteklenen türler. PDF'lerde ilk 15 sayfa okunur.
async function extractAny(file, maxChars = 6000) {
  if (path.extname(file).slice(1).toLowerCase() !== 'pdf') return extractText(file, maxChars);
  const st = fs.statSync(file);
  if (st.size > MAX_FILE) throw new Error('dosya çok büyük (30 MB üstü), içerik okunmadı');
  const text = await Promise.race([pdfText(file), new Promise((_, rej) => setTimeout(() => rej(new Error('PDF okuma zaman aşımı')), 30000))]);
  if (!text) return '[metin yok: taranmış/görsel PDF olabilir]';
  if (text.length > maxChars) return text.slice(0, maxChars) + `\n\n[KESİLDİ: ilk 15 sayfadaki ${text.length} karakterin ilk ${maxChars} karakteri gösterildi]`;
  return text;
}

module.exports = { extractText, extractAny, CONTENT_EXT, MAX_FILE };
