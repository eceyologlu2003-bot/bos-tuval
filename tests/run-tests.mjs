// Çalıştır:  node tests/run-tests.mjs
// Canlı LLM ile de dene:  LIVE=1 GEMINI_API_KEY=... node tests/run-tests.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateBox, validateIntent, parseModelJson, TYPES } from '../js/schema.js';
import { parseLocal } from '../js/localparser.js';
import { intentToBox } from '../js/llm.js';
import { AppError } from '../js/errors.js';
import { isFree, findFree, overlaps, COLS } from '../js/layout.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(readFileSync(path.join(here, 'golden.json'), 'utf8'));
const NOW = new Date(golden.now);

let pass = 0;
let fail = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    fail++;
    failures.push(name);
    console.log(`  ✗ ${name}\n      ${e.message}`);
  }
}
function eq(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: beklenen ${JSON.stringify(expected)}, gelen ${JSON.stringify(actual)}`);
}
function check(box, expect) {
  for (const [k, v] of Object.entries(expect)) {
    if (k === 'itemCount') eq(box.items.length, v, 'items.length');
    else if (k === 'valueCount') eq(box.values.length, v, 'values.length');
    else eq(box[k], v, k);
  }
}

console.log('\n[1] Golden set: niyet -> kutu (çevrimdışı çözücü, deterministik)');
for (const c of golden.cases) {
  await test(c.intent, () => {
    const r = parseLocal(c.intent, null, NOW);
    eq(r.action, 'create', 'action');
    const v = validateBox(r.box);
    if (!v.ok) throw new Error(`şema: ${v.errors.join('; ')}`);
    check(r.box, c.expect);
  });
}
await test('golden: 10 örnek ve en az 5 farklı tür', () => {
  eq(golden.cases.length, 10, 'örnek sayısı');
  const types = new Set(golden.cases.map((c) => c.expect.type));
  if (types.size < 5) throw new Error(`yalnızca ${types.size} tür`);
});
await test('golden: her tür katalogda', () => {
  for (const c of golden.cases) if (!TYPES.includes(c.expect.type)) throw new Error(c.expect.type);
});

console.log('\n[2] Golden set: kutu iyileştirme');
for (const c of golden.refine) {
  await test(`iyileştir: ${c.intent}`, () => {
    const r = parseLocal(c.intent, c.current, NOW);
    eq(r.action, 'update', 'action');
    check(r.box, c.expect);
  });
}

console.log('\n[3] Şema doğrulama: kötü çıktı reddedilir (Z9)');
const bad = [
  ['bilinmeyen tür', { type: 'iframe', title: 'x' }],
  ['başlık yok', { type: 'note', text: 'a' }],
  ['w sınır dışı', { type: 'note', title: 'a', text: 'a', w: 9, h: 1 }],
  ['geçersiz tarih', { type: 'countdown', title: 'a', target: 'yarın belki' }],
  ['javascript: url', { type: 'link', title: 'a', url: 'javascript:alert(1)' }],
  ['geçersiz saat dilimi', { type: 'clock', title: 'a', timezone: 'Mars/Olympus' }],
  ['grafik uzunlukları farklı', { type: 'chart', title: 'a', labels: ['a', 'b'], values: [1] }],
  ['grafik değeri sayı değil', { type: 'chart', title: 'a', labels: ['a'], values: ['1'] }],
  ['todo 21 öğe', { type: 'todo', title: 'a', items: Array.from({ length: 21 }, () => 'x') }],
  ['null', null],
  ['dizi', []],
];
for (const [name, input] of bad) {
  await test(`reddet: ${name}`, () => {
    if (validateBox(input).ok) throw new Error('kabul edildi');
  });
}
await test('bilinmeyen alanlar atılır (HTML sızmaz)', () => {
  const v = validateBox({ type: 'note', title: 'a', text: 'b', html: '<script>alert(1)</script>', onclick: 'x' });
  if (!v.ok) throw new Error(v.errors.join());
  if ('html' in v.box || 'onclick' in v.box) throw new Error('fazladan alan kaldı');
});
await test('validateIntent action kontrolü', () => {
  if (validateIntent({ action: 'delete', box: {} }).ok) throw new Error('kabul edildi');
});
await test('parseModelJson: çit ve bozuk JSON', () => {
  eq(parseModelJson('```json\n{"a":1}\n```').a, 1, 'çitli');
  eq(parseModelJson('{bozuk'), null, 'bozuk');
});

console.log('\n[4] LLM istemcisi: hata yönetimi (sahte fetch ile)');
const okBody = (obj) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }) });
const run = (fetchImpl, extra = {}) => intentToBox({ text: 'test', apiKey: 'k', now: NOW, fetchImpl, timeoutMs: 100, ...extra });
async function rejects(promise, includes) {
  try {
    await promise;
  } catch (e) {
    if (!(e instanceof AppError)) throw new Error(`AppError değil: ${e}`);
    if (includes && !e.userMessage.includes(includes)) throw new Error(`mesaj: ${e.userMessage}`);
    return;
  }
  throw new Error('hata beklendi');
}
await test('geçerli yanıt kabul edilir', async () => {
  const r = await run(async () => okBody({ action: 'create', box: { type: 'note', title: 'a', text: 'b' } }));
  eq(r.box.type, 'note', 'type');
  eq(r.source, 'gemini', 'source');
});
await test('bozuk JSON -> anlaşılır hata', () => rejects(run(async () => okBody('{bozuk')), 'bozuk'));
await test('şemaya uymayan çıktı -> anlaşılır hata', () => rejects(run(async () => okBody({ action: 'create', box: { type: 'iframe' } })), 'geçersiz'));
await test('HTTP 429 -> anlaşılır hata', () => rejects(run(async () => ({ ok: false, status: 429 })), 'sınır'));
await test('HTTP 500 -> anlaşılır hata', () => rejects(run(async () => ({ ok: false, status: 500 })), 'yanıt vermiyor'));
await test('HTTP 403 -> anahtar hatası', () => rejects(run(async () => ({ ok: false, status: 403 })), 'anahtar'));
await test('ağ hatası -> anlaşılır hata', () => rejects(run(async () => { throw new TypeError('fetch failed'); }), 'Ağa'));
await test('zaman aşımı -> anlaşılır hata', () =>
  rejects(run((url, opts) => new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), { name: 'AbortError' }))))), 'zamanında'));
await test('boş yanıt -> anlaşılır hata', () => rejects(run(async () => ({ ok: true, status: 200, json: async () => ({}) })), 'boş'));
await test('boş istek reddedilir', () => rejects(intentToBox({ text: '   ' }), 'Boş'));
await test('çok uzun istek reddedilir', () => rejects(intentToBox({ text: 'a'.repeat(501) }), 'uzun'));
await test('anahtar yokken çevrimdışı çözücü', async () => {
  const r = await intentToBox({ text: 'İstanbul hava durumu', now: NOW });
  eq(r.source, 'local', 'source');
  eq(r.box.type, 'weather', 'type');
});
await test('çevrimdışı: anlaşılmayan iyileştirme AppError atar', () =>
  rejects(intentToBox({ text: 'xyz', current: { type: 'clock', title: 'S', timezone: 'Europe/Istanbul', w: 1, h: 1 }, now: NOW })));

console.log('\n[5] Yerleşim');
await test('çakışma tespiti', () => {
  eq(overlaps({ x: 0, y: 0, w: 2, h: 1 }, { x: 1, y: 0, w: 2, h: 1 }), true, 'çakışır');
  eq(overlaps({ x: 0, y: 0, w: 2, h: 1 }, { x: 2, y: 0, w: 2, h: 1 }), false, 'çakışmaz');
});
await test('ızgara dışı konum boş sayılmaz', () => {
  eq(isFree([], { x: COLS - 1, y: 0, w: 2, h: 1 }), false, 'taşma');
  eq(isFree([], { x: -1, y: 0, w: 1, h: 1 }), false, 'negatif');
});
await test('findFree dolu alanı atlar', () => {
  const boxes = [{ id: 'a', x: 0, y: 0, w: 2, h: 1 }];
  const p = findFree(boxes, { w: 2, h: 1 });
  eq(p.x, 2, 'x');
  eq(p.y, 0, 'y');
});
await test('findFree tercih edilen konuma en yakını seçer', () => {
  const boxes = [{ id: 'a', x: 0, y: 0, w: 2, h: 1 }];
  const p = findFree(boxes, { w: 2, h: 1 }, null, { x: 0, y: 0 });
  eq(overlaps({ ...p, w: 2, h: 1 }, boxes[0]), false, 'çakışma');
});

if (process.env.LIVE === '1' && process.env.GEMINI_API_KEY) {
  console.log('\n[6] CANLI: Gemini ile golden set (yalnızca tür kontrolü)');
  for (const c of golden.cases) {
    await test(`canlı: ${c.intent}`, async () => {
      const r = await intentToBox({ text: c.intent, apiKey: process.env.GEMINI_API_KEY, now: NOW, timeoutMs: 30000 });
      eq(r.box.type, c.expect.type, 'type');
    });
  }
} else {
  console.log('\n[6] Canlı Gemini testi atlandı (LIVE=1 GEMINI_API_KEY=... ile çalışır)');
}

console.log(`\n${pass} geçti, ${fail} kaldı`);
if (fail) {
  console.log('Kalanlar:', failures.join(' | '));
  process.exit(1);
}
