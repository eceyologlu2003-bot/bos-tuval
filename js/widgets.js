// Kutu bileşenleri. Tüm içerik textContent / DOM API ile yazılır (innerHTML yok -> XSS yok).
const SVG_NS = 'http://www.w3.org/2000/svg';

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}
function s(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/* ---------- countdown ---------- */
function renderCountdown(box) {
  const big = h('div', { class: 'cd-big' });
  const sub = h('div', { class: 'cd-sub', text: formatDate(box.target) });
  const bar = h('div', { class: 'cd-bar' }, h('div', { class: 'cd-fill' }));
  const root = h('div', { class: 'w-countdown' }, big, box.progress ? bar : null, sub);
  const target = new Date(box.target).getTime();
  const start = box.start ? new Date(box.start).getTime() : null;

  root._tick = () => {
    const diff = target - Date.now();
    if (diff <= 0) {
      big.textContent = 'Süre doldu 🎉';
    } else {
      const d = Math.floor(diff / 864e5);
      const hh = Math.floor((diff % 864e5) / 36e5);
      const mm = Math.floor((diff % 36e5) / 6e4);
      const ss = Math.floor((diff % 6e4) / 1e3);
      big.textContent = d > 0 ? `${d} gün ${hh} sa ${mm} dk` : `${hh} sa ${mm} dk ${ss} sn`;
    }
    if (box.progress) {
      let pct = 0;
      if (start && target > start) pct = Math.min(100, Math.max(0, ((Date.now() - start) / (target - start)) * 100));
      bar.firstChild.style.width = `${pct.toFixed(1)}%`;
      bar.title = `%${pct.toFixed(0)} geçti`;
    }
  };
  root._tick();
  return root;
}

function formatDate(iso) {
  try {
    return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/* ---------- clock ---------- */
function renderClock(box) {
  const time = h('div', { class: 'clock-time' });
  const zone = h('div', { class: 'clock-zone', text: box.timezone.replace('_', ' ') });
  const root = h('div', { class: 'w-clock' }, time, zone);
  const fmt = new Intl.DateTimeFormat('tr-TR', { timeZone: box.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  root._tick = () => { time.textContent = fmt.format(new Date()); };
  root._tick();
  return root;
}

/* ---------- note ---------- */
function renderNote(box) {
  return h('div', { class: 'w-note', text: box.text });
}

/* ---------- link ---------- */
function renderLink(box) {
  const a = h('a', { class: 'w-link', href: box.url, target: '_blank', rel: 'noopener noreferrer' },
    h('span', { class: 'link-label', text: box.label || box.url }),
    h('span', { class: 'link-url', text: box.url }));
  return a;
}

/* ---------- todo ---------- */
function renderTodo(box, ctx) {
  const ul = h('ul', { class: 'w-todo' });
  if (!box.items.length) ul.append(h('li', { class: 'todo-empty', text: 'Liste boş' }));
  box.items.forEach((it) => {
    const cb = h('input', { type: 'checkbox', 'aria-label': it.text });
    cb.checked = it.done;
    if (!ctx.interactive) cb.disabled = true;
    cb.addEventListener('change', () => {
      it.done = cb.checked;
      li.classList.toggle('done', cb.checked);
      ctx.onChange?.();
    });
    const li = h('li', { class: it.done ? 'done' : '' }, h('label', {}, cb, h('span', { text: it.text })));
    ul.append(li);
  });
  return ul;
}

/* ---------- chart ---------- */
function renderChart(box) {
  const W = 220, H = 120, padL = 6, padB = 16, padT = 8;
  const max = Math.max(...box.values, 0);
  const min = Math.min(...box.values, 0);
  const span = max - min || 1;
  const innerH = H - padB - padT;
  const n = box.values.length;
  const slot = (W - padL * 2) / n;
  const y = (v) => padT + innerH - ((v - min) / span) * innerH;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'w-chart', role: 'img', 'aria-label': `${box.title} grafiği`, preserveAspectRatio: 'xMidYMid meet' });
  svg.append(s('line', { x1: padL, x2: W - padL, y1: y(0), y2: y(0), class: 'axis' }));

  if (box.kind === 'line') {
    const pts = box.values.map((v, i) => [padL + slot * i + slot / 2, y(v)]);
    svg.append(s('polyline', { points: pts.map((p) => p.join(',')).join(' '), class: 'line' }));
    pts.forEach(([x, yy], i) => {
      const c = s('circle', { cx: x, cy: yy, r: 3, class: 'dot' });
      c.append(s('title', {}, `${box.labels[i]}: ${box.values[i]}`));
      svg.append(c);
    });
  } else {
    box.values.forEach((v, i) => {
      const bw = Math.min(26, slot * 0.6);
      const x = padL + slot * i + (slot - bw) / 2;
      const top = Math.min(y(v), y(0));
      const r = s('rect', { x, y: top, width: bw, height: Math.max(1, Math.abs(y(v) - y(0))), rx: 3, class: 'bar' });
      r.append(s('title', {}, `${box.labels[i]}: ${v}`));
      svg.append(r);
    });
  }
  box.labels.forEach((l, i) => svg.append(s('text', { x: padL + slot * i + slot / 2, y: H - 3, class: 'lbl', 'text-anchor': 'middle' }, l)));
  return h('div', { class: 'w-chart-wrap' }, svg);
}

/* ---------- weather ---------- */
const WMO = [
  [[0], '☀️', 'Açık'], [[1, 2], '🌤️', 'Az bulutlu'], [[3], '☁️', 'Kapalı'],
  [[45, 48], '🌫️', 'Sisli'], [[51, 53, 55, 56, 57], '🌦️', 'Çiseleme'],
  [[61, 63, 65, 66, 67, 80, 81, 82], '🌧️', 'Yağmurlu'], [[71, 73, 75, 77, 85, 86], '❄️', 'Karlı'],
  [[95, 96, 99], '⛈️', 'Fırtına'],
];
const wxCache = new Map();

async function fetchWeather(city) {
  const key = city.toLocaleLowerCase('tr');
  const hit = wxCache.get(key);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`, { signal: ctrl.signal });
    if (!g.ok) throw new Error('geocode');
    const geo = (await g.json()).results?.[0];
    if (!geo) throw new Error('not-found');
    const f = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${geo.latitude}&longitude=${geo.longitude}&current=temperature_2m,weather_code,wind_speed_10m`, { signal: ctrl.signal });
    if (!f.ok) throw new Error('forecast');
    const cur = (await f.json()).current;
    if (!cur || typeof cur.temperature_2m !== 'number') throw new Error('bad-data');
    const v = { name: geo.name, temp: cur.temperature_2m, code: cur.weather_code, wind: cur.wind_speed_10m };
    wxCache.set(key, { t: Date.now(), v });
    return v;
  } finally {
    clearTimeout(timer);
  }
}

function renderWeather(box, ctx) {
  const temp = h('div', { class: 'wx-temp', text: '…' });
  const desc = h('div', { class: 'wx-desc', text: 'Yükleniyor' });
  const root = h('div', { class: 'w-weather' }, temp, desc);
  if (ctx.offlineWeather) {
    temp.textContent = '—';
    desc.textContent = 'Önizlemede canlı veri yok';
    return root;
  }
  fetchWeather(box.city)
    .then((v) => {
      const [, icon, label] = WMO.find(([codes]) => codes.includes(v.code)) || [0, '🌡️', 'Bilinmiyor'];
      temp.textContent = `${icon} ${Math.round(v.temp)}°C`;
      desc.textContent = `${label} · rüzgâr ${Math.round(v.wind)} km/sa`;
    })
    .catch((err) => {
      temp.textContent = '—';
      desc.textContent = err?.message === 'not-found' ? 'Şehir bulunamadı' : 'Hava durumu alınamadı';
      root.classList.add('wx-error');
    });
  return root;
}

const RENDERERS = {
  note: renderNote, todo: renderTodo, countdown: renderCountdown,
  link: renderLink, clock: renderClock, weather: renderWeather, chart: renderChart,
};

/** Kutu içeriğini üretir. Bir bileşen çökse bile sayfa çökmez (Z9). */
export function renderBody(box, ctx = {}) {
  try {
    return RENDERERS[box.type](box, ctx);
  } catch (err) {
    console.error('Kutu çizilemedi', err);
    return h('div', { class: 'w-error', text: 'Bu kutu görüntülenemedi.' });
  }
}

let tickerStarted = false;
export function startTicker() {
  if (tickerStarted) return;
  tickerStarted = true;
  setInterval(() => {
    document.querySelectorAll('.w-countdown, .w-clock').forEach((el) => el._tick?.());
  }, 1000);
}
