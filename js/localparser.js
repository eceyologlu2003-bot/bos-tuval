// Çevrimdışı niyet çözücü: API anahtarı yokken (ve testlerde) kural tabanlı, deterministik çalışır.
// Türkçe + İngilizce temel kalıpları tanır. Gerçek anlama gücü LLM modunda (llm.js) gelir.
import { AppError } from './errors.js';
import { DEFAULT_SIZE, MAX_W, MAX_H, validateBox } from './schema.js';

const lc = (s) => s.toLocaleLowerCase('tr');
const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase('tr') + s.slice(1) : s);
const pad = (n) => String(n).padStart(2, '0');

export function toLocalIso(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const MONTHS = {
  ocak: 0, şubat: 1, mart: 2, nisan: 3, mayıs: 4, haziran: 5,
  temmuz: 6, ağustos: 7, eylül: 8, ekim: 9, kasım: 10, aralık: 11,
};

/** Metindeki ilk tarihi bulur. {date, matched} ya da null döner. */
export function parseDate(text, now = new Date()) {
  const t = lc(text);
  const time = t.match(/(\d{1,2}):(\d{2})/);
  const hh = time ? Number(time[1]) : 9;
  const mm = time ? Number(time[2]) : 0;
  const mk = (y, mo, d) => new Date(y, mo, d, hh, mm, 0);
  let m;

  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})/))) {
    return { date: mk(+m[1], +m[2] - 1, +m[3]), matched: m[0] };
  }
  if ((m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/))) {
    return { date: mk(+m[3], +m[2] - 1, +m[1]), matched: m[0] };
  }
  const monthRe = new RegExp(`(\\d{1,2})\\s+(${Object.keys(MONTHS).join('|')})(?:\\s+(\\d{4}))?`);
  if ((m = t.match(monthRe))) {
    let y = m[3] ? +m[3] : now.getFullYear();
    let d = mk(y, MONTHS[m[2]], +m[1]);
    if (!m[3] && d <= now) d = mk(y + 1, MONTHS[m[2]], +m[1]);
    return { date: d, matched: m[0] };
  }
  if ((m = t.match(/(\d+)\s*gün\s*sonra/))) {
    const d = new Date(now);
    d.setDate(d.getDate() + Number(m[1]));
    d.setHours(hh, mm, 0, 0);
    return { date: d, matched: m[0] };
  }
  if (/yarın/.test(t)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    d.setHours(hh, mm, 0, 0);
    return { date: d, matched: 'yarın' };
  }
  return null;
}

const TIMEZONES = [
  [/istanbul|i̇stanbul|ankara|türkiye|turkey/, 'Europe/Istanbul'],
  [/londra|london/, 'Europe/London'],
  [/new york|nyc|newyork/, 'America/New_York'],
  [/tokyo|tokyo/, 'Asia/Tokyo'],
  [/berlin/, 'Europe/Berlin'],
  [/paris/, 'Europe/Paris'],
  [/dubai|dubay/, 'Asia/Dubai'],
  [/los angeles|san francisco/, 'America/Los_Angeles'],
];

function findTimezone(t) {
  for (const [re, tz] of TIMEZONES) if (re.test(t)) return tz;
  return null;
}

function stripWords(t, words) {
  return t.replace(new RegExp(`(?:${words})`, 'g'), ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function extractCity(t) {
  const c = stripWords(t, 'hava durumu|hava|weather|forecast|sıcaklık|için|nasıl|bugün|koy|ekle|göster|olsun|kutusu|the|in|of');
  return cap(c.split(' ').slice(0, 2).join(' ')) || null;
}

function splitList(s) {
  return s.split(/\n|,|;|\sve\s/).map((x) => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
}

function afterColon(text) {
  const i = text.indexOf(':');
  return i >= 0 ? text.slice(i + 1).trim() : null;
}

function withSize(type, box) {
  const [w, h] = DEFAULT_SIZE[type];
  return { type, w, h, ...box };
}

/** Yeni kutu üretir. */
function createFromText(text, now) {
  const t = lc(text);
  const url = text.match(/https?:\/\/[^\s,]+/i);

  if (url) {
    const label = stripWords(lc(text.replace(url[0], '')), 'bağlantısı|bağlantı|linki|link|ekle|koy|kısayol|olsun');
    return withSize('link', { title: cap(label) || 'Bağlantı', url: url[0], label: new URL(url[0]).hostname });
  }

  if (/geri\s*say|countdown|kaç gün|kala\b/.test(t)) {
    const d = parseDate(text, now);
    if (!d) throw new AppError('Geri sayım için bir tarih gerekiyor. Örn: "Final sınavına geri sayım, 15 Ocak 2027".');
    let rest = lc(text).replace(d.matched, ' ').replace(/\d{1,2}:\d{2}/, ' ').replace(/\bsaat\b/, ' ');
    rest = stripWords(rest, 'geri\\s*say\\p{L}*|countdown|koy|ekle|yap|olsun|kutusu');
    return withSize('countdown', { title: cap(rest) || 'Geri sayım', target: toLocalIso(d.date) });
  }

  if (/yapılacak|todo|to-do|görev|alışveriş listesi/.test(t)) {
    const body = afterColon(text) ?? text.replace(/.*?(yapılacak\p{L}*|todo|to-do)/iu, '');
    return withSize('todo', {
      title: /alışveriş/.test(t) ? 'Alışveriş listesi' : 'Yapılacaklar',
      items: splitList(body).slice(0, 20).map((x) => ({ text: x, done: false })),
    });
  }

  if (/hava|weather|sıcaklık/.test(t)) {
    const city = extractCity(t) || 'İstanbul';
    return withSize('weather', { title: `${city} hava durumu`, city });
  }

  if (/grafi[kğ]|chart|çizelge/.test(t)) {
    const body = afterColon(text) ?? text;
    const nums = (body.match(/-?\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.'))).slice(0, 12);
    if (!nums.length) throw new AppError('Grafik için sayılar gerekiyor. Örn: "Haftalık çalışma grafiği: 2, 3, 5, 4".');
    const head = lc(text.split(':')[0]);
    return withSize('chart', {
      title: cap(stripWords(head, 'grafiği|grafik|chart|ekle|koy|çiz')) || 'Grafik',
      kind: /çizgi|line/.test(t) ? 'line' : 'bar',
      labels: nums.map((_, i) => String(i + 1)),
      values: nums,
    });
  }

  if (/saat\b|saati|clock|\btime\b/.test(t)) {
    const tz = findTimezone(t) || 'Europe/Istanbul';
    const city = cap(stripWords(t, 'saati|saat|clock|time|koy|ekle|göster|olsun')) ;
    return withSize('clock', { title: city ? `${city} saati` : 'Saat', timezone: tz });
  }

  const body = afterColon(text) ?? text;
  const trimmed = body.trim();
  if (!trimmed) throw new AppError('Ne istediğini anlayamadım. Biraz daha ayrıntı verir misin?');
  return withSize('note', { title: 'Not', text: trimmed.slice(0, 1000) });
}

/** Var olan kutuyu metne göre iyileştirir. */
function refine(current, text, now) {
  const t = lc(text);
  const before = JSON.stringify(current);
  const b = { ...current };

  if (/büyüt|genişlet/.test(t)) {
    b.w = Math.min(MAX_W, b.w + 1);
    b.h = Math.min(MAX_H, b.h + 1);
  }
  if (/küçült|daralt/.test(t)) {
    b.w = Math.max(1, b.w - 1);
    b.h = Math.max(1, b.h - 1);
  }
  const ti = text.match(/başlığ[ıi]?\s+(.+?)\s+(?:olsun|yap)/i);
  if (ti) b.title = ti[1].slice(0, 60);

  switch (b.type) {
    case 'countdown': {
      if (/ilerleme|progress/.test(t)) {
        b.progress = true;
        b.start = b.start || toLocalIso(now);
      }
      const d = parseDate(text, now);
      if (d) b.target = toLocalIso(d.date);
      break;
    }
    case 'todo':
      if (/ekle/.test(t)) {
        const body = afterColon(text) ?? text.replace(/\bekle\p{L}*/iu, '').replace(/listeye|todo/gi, '');
        const add = splitList(body).map((x) => ({ text: x, done: false }));
        b.items = [...b.items, ...add].slice(0, 20);
      }
      break;
    case 'note':
      if (/ekle|not/.test(t) || (!ti && !/büyüt|küçült|genişlet|daralt/.test(t))) {
        const body = afterColon(text) ?? text.replace(/\bekle\p{L}*/iu, '').trim();
        if (body) b.text = `${b.text}\n${body}`.slice(0, 1000);
      }
      break;
    case 'chart': {
      const nums = (text.match(/-?\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.')));
      if (nums.length && /ekle|ekle:|değer/.test(t)) {
        b.values = [...b.values, ...nums].slice(0, 12);
        b.labels = b.values.map((_, i) => String(i + 1));
      }
      if (/çizgi|line/.test(t)) b.kind = 'line';
      if (/çubuk|bar/.test(t)) b.kind = 'bar';
      break;
    }
    case 'weather': {
      const city = /hava|weather/.test(t) ? extractCity(t) : null;
      if (city && city !== b.city) {
        b.city = city;
        b.title = `${city} hava durumu`;
      }
      break;
    }
    case 'clock': {
      const tz = findTimezone(t);
      if (tz) b.timezone = tz;
      break;
    }
    case 'link': {
      const url = text.match(/https?:\/\/[^\s,]+/i);
      if (url) b.url = url[0];
      break;
    }
  }

  if (JSON.stringify(b) === before) {
    throw new AppError('Bu değişikliği çevrimdışı modda anlayamadım. Ayarlar\'dan Gemini anahtarı eklersen daha serbest konuşabilirsin.');
  }
  return b;
}

/**
 * @returns {{action:'create'|'update', box:object}}
 * Çıktı her zaman validateBox'tan geçer; geçmezse AppError atar.
 */
export function parseLocal(text, current = null, now = new Date()) {
  const action = current ? 'update' : 'create';
  const raw = current ? refine(current, text, now) : createFromText(text, now);
  const v = validateBox(raw);
  if (!v.ok) throw new AppError('Bu isteği kutuya çeviremedim, daha açık yazar mısın?', { details: v.errors });
  return { action, box: v.box };
}
