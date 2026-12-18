// Uçtan uca test + README ekran görüntüleri.
//   npm i -D playwright && npx playwright install chromium
//   node tests/e2e.mjs
// Chrome başka yerdeyse:  CHROME_PATH=/usr/bin/google-chrome node tests/e2e.mjs
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(root, 'docs');
await mkdir(docs, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const file = path.join(root, p === '/' ? 'index.html' : p);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 1000 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'light' });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// Hava durumu servisini sahtele: test ağdan bağımsız ve deterministik olsun.
await page.route('https://geocoding-api.open-meteo.com/**', (r) =>
  r.fulfill({ json: { results: [{ name: 'İstanbul', latitude: 41.0, longitude: 29.0 }] } }));
await page.route('https://api.open-meteo.com/**', (r) =>
  r.fulfill({ json: { current: { temperature_2m: 11.4, weather_code: 3, wind_speed_10m: 14 } } }));

let n = 0;
const step = (m) => console.log(`  ✓ ${++n}. ${m}`);
const boxes = () => page.locator('#canvas .box');

async function addBox(text, { accept = true } = {}) {
  await page.fill('#intentInput', text);
  await page.click('#sendBtn');
  await page.waitForSelector('#preview:not([hidden])');
  await page.click(accept ? '#previewYes' : '#previewNo');
  await page.waitForSelector('#preview', { state: 'hidden' });
}

console.log('\nE2E');
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Z1 giriş
await page.waitForSelector('#loginForm');
await page.fill('#username', 'ece');
await page.click('#loginForm button[type=submit]');
await page.waitForSelector('#app:not([hidden])');
step('giriş yapıldı (Z1)');

// Z2 boş tuval
assert.equal(await boxes().count(), 0);
assert.equal(await page.locator('#empty').isVisible(), true);
await page.screenshot({ path: path.join(docs, '01-bos-tuval.png') });
step('tuval bomboş (Z2) + ekran görüntüsü');

// Z3 + Z4 niyetten kutu, önizleme, onay
await addBox('Final sınavıma geri sayım koy, 15 Ocak 2027 saat 09:00');
await addBox('Bugünkü yapılacaklarım: ödev yap, spor, market');
step('2 kutu oluşturuldu ve saklandı (Z3, Z4)');

// Hayır: kutu kaybolur
await addBox('Tokyo saati', { accept: false });
assert.equal(await boxes().count(), 2);
step('“Hayır” denen kutu eklenmedi (Z4)');

await addBox('Tokyo saati');
await addBox('İstanbul hava durumu');
await addBox('Haftalık çalışma saatlerim grafiği: 2, 3, 5, 4, 6');
await addBox('https://github.com bağlantısı ekle');
assert.equal(await boxes().count(), 6);
step('toplam 6 kutu var');

// Z6 iyileştir: geri sayıma ilerleme çubuğu
await page.locator('.box.type-countdown .icon-btn[title="İyileştir"]').click();
await page.fill('#intentInput', 'geri sayıma ilerleme çubuğu ekle');
await page.click('#sendBtn');
await page.waitForSelector('#preview:not([hidden])');
assert.match(await page.locator('#previewTag').innerText(), /Güncelleme/);
await page.click('#previewYes');
await page.waitForSelector('.box.type-countdown .cd-bar');
assert.equal(await boxes().count(), 6);
step('kutu iyileştirildi, sayı değişmedi (Z6)');

// Z5 taşı: saat kutusunu başlıktan sürükle
const before = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'clock'));
const head = page.locator('.box.type-clock .box-head');
const hb = await head.boundingBox();
await page.mouse.move(hb.x + 20, hb.y + 12);
await page.mouse.down();
await page.mouse.move(hb.x + 20 + 162 * 2, hb.y + 12 + 162 * 3, { steps: 8 });
await page.mouse.up();
const moved = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'clock'));
assert.ok(moved.x !== before.x || moved.y !== before.y, 'kutu yer değiştirmedi');
step(`kutu taşındı (${before.x},${before.y}) → (${moved.x},${moved.y}) (Z5)`);

// Z5 boyutlandır: saat kutusunu aşağı doğru büyüt
await page.waitForTimeout(350); // taşıma animasyonu bitsin
const wBefore = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'clock'));
const grip = await page.locator('.box.type-clock .resize').boundingBox();
await page.mouse.move(grip.x + 10, grip.y + 10);
await page.mouse.down();
await page.mouse.move(grip.x + 10, grip.y + 10 + 162, { steps: 6 });
await page.mouse.up();
const wAfter = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'clock'));
assert.ok(wAfter.h > wBefore.h, 'kutu boyutlanmadı');
step(`kutu boyutlandı ${wBefore.w}x${wBefore.h} → ${wAfter.w}x${wAfter.h} (Z5)`);

// Yer yoksa büyütme reddedilir, kutu eski boyutunda kalır
const chartBefore = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'chart'));
const g2 = await page.locator('.box.type-chart .resize').boundingBox();
await page.mouse.move(g2.x + 10, g2.y + 10);
await page.mouse.down();
await page.mouse.move(g2.x + 10 - 20, g2.y + 10 + 162 * 2, { steps: 6 });
await page.mouse.up();
const chartAfter = await page.evaluate(() => window.__canvasState().find((b) => b.type === 'chart'));
assert.ok(chartAfter.w === chartBefore.w && chartAfter.h === chartBefore.h, 'sıkışık kutu büyüdü ve çakıştı');
step('sıkışık kutuda büyütme çakışma yaratmadı');

// Z6 sil
await page.locator('.box.type-link .icon-btn[title="Sil"]').click();
await page.waitForFunction(() => document.querySelectorAll('#canvas .box').length === 5);
step('kutu silindi (Z6)');

// Çakışma yok
const state = await page.evaluate(() => window.__canvasState());
for (let i = 0; i < state.length; i++) {
  for (let j = i + 1; j < state.length; j++) {
    const a = state[i], b = state[j];
    assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.type} ile ${b.type} çakışıyor`);
  }
}
step('kutular çakışmıyor');

await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
await page.screenshot({ path: path.join(docs, '02-dolu-tuval.png') });

// Z7 kalıcılık
const snapshot = JSON.stringify(await page.evaluate(() => window.__canvasState()));
await page.reload();
await page.waitForSelector('#canvas .box');
const afterReload = JSON.stringify(await page.evaluate(() => window.__canvasState()));
assert.equal(afterReload, snapshot);
step('yenilemeden sonra kutular aynı yer ve boyutta (Z7)');

// Çıkış + tekrar giriş, ve başka kullanıcı kendi tuvalini görür (Z1)
await page.click('#logoutBtn');
await page.fill('#username', 'baska');
await page.click('#loginForm button[type=submit]');
await page.waitForSelector('#app:not([hidden])');
assert.equal(await boxes().count(), 0);
step('başka kullanıcı boş tuval görüyor (Z1)');
await page.click('#logoutBtn');
await page.fill('#username', 'ece');
await page.click('#loginForm button[type=submit]');
await page.waitForSelector('#canvas .box');
assert.equal(await boxes().count(), 5);
step('tekrar girişte kutular geri geldi (Z7)');

// Z9 hata yönetimi: anlaşılmaz istek -> toast, sayfa ayakta
await page.fill('#intentInput', 'geri sayım koy');
await page.click('#sendBtn');
await page.waitForSelector('#toast.error');
assert.match(await page.locator('#toast').innerText(), /tarih/);
assert.equal(await page.locator('#app').isVisible(), true);
step('hatalı istek anlaşılır mesaj verdi, sayfa çökmedi (Z9)');

// Bozuk localStorage verisi sayfayı çökertmez
await page.evaluate(() => localStorage.setItem('aicanvas:v1:ece', '{bozuk json'));
await page.reload();
await page.waitForSelector('#app:not([hidden])');
assert.equal(await boxes().count(), 0);
step('bozuk kayıt sayfayı çökertmedi (Z9)');

assert.deepEqual(errors, [], `sayfa hataları: ${errors.join(' | ')}`);
step('konsolda yakalanmamış hata yok');

await browser.close();
server.close();
console.log(`\n${n} adım geçti. Ekran görüntüleri: docs/`);
