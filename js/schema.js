// Kutu tanımı şeması. LLM'in ürettiği JSON buradan geçmeden ekrana çizilmez.
// Bilinmeyen alanlar atılır, tipler ve sınırlar kontrol edilir (XSS yüzeyi yok: HTML kabul edilmez).

export const TYPES = ['note', 'todo', 'countdown', 'link', 'clock', 'weather', 'chart'];
export const MAX_W = 4;
export const MAX_H = 3;
export const DEFAULT_SIZE = {
  note: [2, 1],
  todo: [2, 2],
  countdown: [2, 1],
  link: [2, 1],
  clock: [1, 1],
  weather: [2, 1],
  chart: [2, 2],
};

const isStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isDate = (s) => typeof s === 'string' && s.length <= 40 && !Number.isNaN(Date.parse(s));

function isTimeZone(tz) {
  if (typeof tz !== 'string' || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isHttpUrl(u) {
  if (typeof u !== 'string' || u.length > 500) return false;
  try {
    const p = new URL(u);
    return p.protocol === 'http:' || p.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Tek bir kutu tanımını doğrular. {ok, errors, box} döner; box yalnızca temizlenmiş alanları içerir. */
export function validateBox(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Kutu bir nesne olmalı'], box: null };
  }
  const { type } = input;
  if (!TYPES.includes(type)) {
    return { ok: false, errors: [`Bilinmeyen kutu türü: ${String(type).slice(0, 30)}`], box: null };
  }

  const title = isStr(input.title, 60) ? input.title.trim() : null;
  if (!title) errors.push('title gerekli (en çok 60 karakter)');

  const [dw, dh] = DEFAULT_SIZE[type];
  const w = input.w ?? dw;
  const h = input.h ?? dh;
  if (!Number.isInteger(w) || w < 1 || w > MAX_W) errors.push(`w 1-${MAX_W} arası tam sayı olmalı`);
  if (!Number.isInteger(h) || h < 1 || h > MAX_H) errors.push(`h 1-${MAX_H} arası tam sayı olmalı`);

  const box = { type, title, w, h };

  switch (type) {
    case 'note':
      if (!isStr(input.text, 1000)) errors.push('note.text gerekli (en çok 1000 karakter)');
      else box.text = input.text;
      break;

    case 'todo': {
      const raw = Array.isArray(input.items) ? input.items : null;
      if (!raw || raw.length > 20) {
        errors.push('todo.items en çok 20 elemanlı bir dizi olmalı');
        break;
      }
      const items = [];
      for (const it of raw) {
        const text = typeof it === 'string' ? it : it?.text;
        if (!isStr(text, 120)) {
          errors.push('todo öğesi 1-120 karakterlik metin olmalı');
          break;
        }
        items.push({ text: text.trim(), done: typeof it === 'object' && it.done === true });
      }
      box.items = items;
      break;
    }

    case 'countdown':
      if (!isDate(input.target)) errors.push('countdown.target geçerli bir tarih olmalı (YYYY-MM-DDTHH:mm)');
      else box.target = input.target;
      if (input.progress !== undefined) {
        if (typeof input.progress !== 'boolean') errors.push('countdown.progress true/false olmalı');
        else box.progress = input.progress;
      }
      if (input.start !== undefined && input.start !== null) {
        if (!isDate(input.start)) errors.push('countdown.start geçerli bir tarih olmalı');
        else box.start = input.start;
      }
      break;

    case 'link':
      if (!isHttpUrl(input.url)) errors.push('link.url http(s) adresi olmalı');
      else box.url = input.url;
      if (input.label !== undefined && input.label !== null) {
        if (!isStr(input.label, 60)) errors.push('link.label en çok 60 karakter olmalı');
        else box.label = input.label.trim();
      }
      break;

    case 'clock':
      if (!isTimeZone(input.timezone)) errors.push('clock.timezone geçerli bir IANA saat dilimi olmalı');
      else box.timezone = input.timezone;
      break;

    case 'weather':
      if (!isStr(input.city, 60)) errors.push('weather.city gerekli');
      else box.city = input.city.trim();
      break;

    case 'chart': {
      const kind = input.kind ?? 'bar';
      if (kind !== 'bar' && kind !== 'line') errors.push("chart.kind 'bar' ya da 'line' olmalı");
      const { labels, values } = input;
      if (
        !Array.isArray(labels) || !Array.isArray(values) ||
        labels.length < 1 || labels.length > 12 || labels.length !== values.length
      ) {
        errors.push('chart.labels ve chart.values aynı uzunlukta (1-12) diziler olmalı');
      } else if (!labels.every((l) => typeof l === 'string' && l.length <= 20) ||
                 !values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        errors.push('chart.labels metin, chart.values sayı olmalı');
      } else {
        box.kind = kind;
        box.labels = labels.slice();
        box.values = values.slice();
      }
      break;
    }
  }

  return errors.length ? { ok: false, errors, box: null } : { ok: true, errors: [], box };
}

/** LLM yanıtının tamamı: { action: 'create' | 'update', box: {...} } */
export function validateIntent(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['Yanıt bir nesne olmalı'] };
  }
  if (obj.action !== 'create' && obj.action !== 'update') {
    return { ok: false, errors: ["action 'create' ya da 'update' olmalı"] };
  }
  const v = validateBox(obj.box);
  if (!v.ok) return { ok: false, errors: v.errors };
  return { ok: true, errors: [], action: obj.action, box: v.box };
}

/** Model bazen ```json çiti ile döner; çiti soyup JSON.parse eder. Hata olursa null. */
export function parseModelJson(text) {
  if (typeof text !== 'string') return null;
  let t = text.trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1];
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}
