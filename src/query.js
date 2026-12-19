// Arama metnindeki süzgeç sözcüklerini ayıklar: "pdf geçen hafta", "500mb üstü video", "bu ay sunum".
// Asistana gitmez, internet kullanmaz. Her ayıklanan sözcük bir "çip" olarak döner; kullanıcı çipi kapatırsa
// o sözcük düz metin sayılır (ör. adı gerçekten "sunum" olan klasörü aramak için).
const { norm } = require('./db');

const DAY = 864e5;
const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function weekStart(ts) { const d = new Date(ts); const wd = (d.getDay() + 6) % 7; return startOfDay(d) - wd * DAY; } // pazartesi

// [kalıp, etiket, süzgeci üreten işlev]
const TIME = [
  [/\bbugun\b/, 'Bugün', () => ({ after: startOfDay() })],
  [/\bdun\b/, 'Dün', () => ({ after: startOfDay() - DAY, before: startOfDay() })],
  [/\bbu hafta\b/, 'Bu hafta', () => ({ after: weekStart(Date.now()) })],
  [/\bgecen hafta\b/, 'Geçen hafta', () => ({ after: weekStart(Date.now()) - 7 * DAY, before: weekStart(Date.now()) })],
  [/\bbu ay\b/, 'Bu ay', () => { const d = new Date(); return { after: new Date(d.getFullYear(), d.getMonth(), 1).getTime() }; }],
  [/\bgecen ay\b/, 'Geçen ay', () => { const d = new Date(); return { after: new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), before: new Date(d.getFullYear(), d.getMonth(), 1).getTime() }; }],
  [/\bbu yil\b/, 'Bu yıl', () => ({ after: new Date(new Date().getFullYear(), 0, 1).getTime() })],
  [/\bgecen yil\b/, 'Geçen yıl', () => { const y = new Date().getFullYear(); return { after: new Date(y - 1, 0, 1).getTime(), before: new Date(y, 0, 1).getTime() }; }],
  [/\bson (\d{1,3}) gun\b/, (m) => `Son ${m[1]} gün`, (m) => ({ after: Date.now() - Number(m[1]) * DAY })],
];
const UNIT = { kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
const SIZE = [
  [/(?:^|\s)>\s?(\d+(?:[.,]\d+)?)\s?(kb|mb|gb)\b/, (m) => `${m[1]} ${m[2].toUpperCase()} üstü`, (m) => ({ minSize: parseFloat(m[1].replace(',', '.')) * UNIT[m[2]] })],
  [/(?:^|\s)<\s?(\d+(?:[.,]\d+)?)\s?(kb|mb|gb)\b/, (m) => `${m[1]} ${m[2].toUpperCase()} altı`, (m) => ({ maxSize: parseFloat(m[1].replace(',', '.')) * UNIT[m[2]] })],
  [/\b(\d+(?:[.,]\d+)?)\s?(kb|mb|gb) (?:ustu|uzeri|ve uzeri|dan buyuk|den buyuk)\b/, (m) => `${m[1]} ${m[2].toUpperCase()} üstü`, (m) => ({ minSize: parseFloat(m[1].replace(',', '.')) * UNIT[m[2]] })],
  [/\b(\d+(?:[.,]\d+)?)\s?(kb|mb|gb) (?:alti|dan kucuk|den kucuk)\b/, (m) => `${m[1]} ${m[2].toUpperCase()} altı`, (m) => ({ maxSize: parseFloat(m[1].replace(',', '.')) * UNIT[m[2]] })],
];
// Tür sözcükleri: tek başına geçen tam sözcükler.
const TYPE = {
  pdf: ['PDF', { exts: ['pdf'] }], word: ['Word', { exts: ['doc', 'docx'] }], docx: ['Word', { exts: ['doc', 'docx'] }],
  excel: ['Excel', { exts: ['xls', 'xlsx', 'csv'] }], xlsx: ['Excel', { exts: ['xls', 'xlsx', 'csv'] }], tablo: ['Excel', { exts: ['xls', 'xlsx', 'csv'] }],
  sunum: ['Sunum', { exts: ['ppt', 'pptx', 'key'] }], sunumlar: ['Sunum', { exts: ['ppt', 'pptx', 'key'] }], pptx: ['Sunum', { exts: ['ppt', 'pptx', 'key'] }], powerpoint: ['Sunum', { exts: ['ppt', 'pptx', 'key'] }],
  psd: ['Photoshop', { exts: ['psd', 'psb'] }], photoshop: ['Photoshop', { exts: ['psd', 'psb'] }], illustrator: ['Illustrator', { exts: ['ai', 'eps'] }],
  indesign: ['InDesign', { exts: ['indd', 'idml'] }], indd: ['InDesign', { exts: ['indd', 'idml'] }],
  gorsel: ['Görsel', { kind: 'gorsel' }], gorseller: ['Görsel', { kind: 'gorsel' }], resim: ['Görsel', { kind: 'gorsel' }], resimler: ['Görsel', { kind: 'gorsel' }],
  foto: ['Görsel', { kind: 'gorsel' }], fotograf: ['Görsel', { kind: 'gorsel' }], fotograflar: ['Görsel', { kind: 'gorsel' }],
  png: ['PNG', { exts: ['png'] }], jpg: ['JPG', { exts: ['jpg', 'jpeg'] }], jpeg: ['JPG', { exts: ['jpg', 'jpeg'] }], svg: ['SVG', { exts: ['svg'] }],
  video: ['Video', { kind: 'video' }], videolar: ['Video', { kind: 'video' }], mp4: ['MP4', { exts: ['mp4'] }], mov: ['MOV', { exts: ['mov'] }],
  ses: ['Ses', { kind: 'ses' }], muzik: ['Ses', { kind: 'ses' }], zip: ['Arşiv', { kind: 'arsiv' }], arsiv: ['Arşiv', { kind: 'arsiv' }],
  klasor: ['Klasör', { dirs: true }], klasorler: ['Klasör', { dirs: true }],
};

// q: kullanıcının yazdığı metin. off: kapatılan çip kimlikleri.
// Dönen: { text (süzgeç sözcükleri çıkarılmış metin), filters, chips: [{ id, label }], soft: tür sözcüklerinden gelenler }
function parseQuery(q, off = []) {
  let s = ' ' + norm(q || '').replace(/\s+/g, ' ').trim() + ' ';
  const filters = {}, chips = [], skip = new Set(off);
  const take = (list, group) => {
    for (const [re, label, make] of list) {
      const m = s.match(re);
      if (!m) continue;
      const id = group + ':' + m[0].trim();
      if (skip.has(id)) continue;
      Object.assign(filters, make(m));
      chips.push({ id, label: typeof label === 'function' ? label(m) : label });
      s = s.replace(m[0], ' ');
      return; // her gruptan en fazla bir süzgeç
    }
  };
  take(TIME, 't'); take(SIZE, 's');
  // Tür sözcüğü "yumuşak" süzgeçtir: düz metin araması da ayrıca yapılır, çünkü dosya adında geçiyor olabilir.
  const soft = {};
  const words = s.trim().split(' ').filter(Boolean);
  const hit = words.find((w) => TYPE[w] && !skip.has('k:' + w));
  if (hit) { Object.assign(soft, TYPE[hit][1]); chips.push({ id: 'k:' + hit, label: TYPE[hit][0], soft: true }); }
  const text = s.replace(/\s+/g, ' ').trim();
  const textNoType = hit ? words.filter((w) => w !== hit).join(' ') : text;
  return { text, textNoType, filters, soft, chips };
}

module.exports = { parseQuery };
