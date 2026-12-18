// Niyet -> kutu tanımı (JSON). LLM yalnızca katalogdaki bileşenlerden SEÇER ve parametreleri doldurur
// ("decision, not generate"): serbest HTML/JS üretmez.
import { AppError } from './errors.js';
import { TYPES, validateIntent, parseModelJson } from './schema.js';
import { parseLocal, toLocalIso } from './localparser.js';

export const MODEL = 'gemini-2.5-flash';
const ENDPOINT = (model, key) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;

export const SYSTEM_PROMPT = `You turn a user's short request into ONE widget definition for a personal dashboard canvas.
Reply with JSON only, no prose, no markdown. Shape: {"action":"create"|"update","box":{...}}.

Allowed box types and their fields (no other types, no HTML, no code):
- note:      {type,title,text,w,h}
- todo:      {type,title,items:[{text,done}],w,h}
- countdown: {type,title,target:"YYYY-MM-DDTHH:mm",progress?:boolean,start?:"YYYY-MM-DDTHH:mm",w,h}
- link:      {type,title,url:"https://...",label?,w,h}
- clock:     {type,title,timezone:"IANA zone e.g. Europe/Istanbul",w,h}
- weather:   {type,title,city,w,h}
- chart:     {type,title,kind:"bar"|"line",labels:[string],values:[number],w,h}

Rules:
- w is 1-4 and h is 1-3 (grid cells). Typical: clock 1x1, note/countdown/link/weather 2x1, todo/chart 2x2.
- title: max 60 chars, in the user's language.
- Resolve relative dates against "now" in the input. Never invent a date the user did not imply; if a countdown has no date, pick the most plausible one from context.
- If "current_box" is null: action is "create". Choose the best matching type; if nothing fits, use "note".
- If "current_box" is given: the user wants to improve it. action is "update" and box is the FULL updated box. Keep the type unless the user clearly asks for another one. "büyüt"=increase w/h, "küçült"=decrease. For "ilerleme çubuğu" set progress=true and start=now.
- Never output keys other than those listed.`;

function errorForStatus(status) {
  if (status === 400 || status === 401 || status === 403) return 'API anahtarı geçersiz ya da yetkisiz görünüyor. Ayarlar\'dan kontrol et.';
  if (status === 429) return 'İstek sınırına ulaşıldı. Bir dakika bekleyip tekrar dene.';
  if (status >= 500) return 'Yapay zekâ servisi şu an yanıt vermiyor. Biraz sonra tekrar dene.';
  return `Beklenmeyen servis hatası (${status}).`;
}

export async function callGemini({ text, current, apiKey, now, fetchImpl, timeoutMs, model = MODEL }) {
  const payload = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{
      role: 'user',
      parts: [{ text: JSON.stringify({ now: toLocalIso(now), user_request: text, current_box: current }) }],
    }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(ENDPOINT(model, apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new AppError('Yapay zekâ zamanında yanıt vermedi. Tekrar dene.', { cause: err });
    throw new AppError('Ağa bağlanılamadı. İnternet bağlantını kontrol et.', { cause: err });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) throw new AppError(errorForStatus(res.status));

  let data;
  try {
    data = await res.json();
  } catch (err) {
    throw new AppError('Servisten okunamayan bir yanıt geldi. Tekrar dene.', { cause: err });
  }
  const out = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof out !== 'string') throw new AppError('Yapay zekâ boş yanıt döndürdü. İsteği farklı yazıp dene.');
  return out;
}

/**
 * Ana giriş noktası.
 * apiKey yoksa çevrimdışı çözücü kullanılır. Şemaya uymayan çıktı reddedilir (Z9).
 */
export async function intentToBox({
  text,
  current = null,
  apiKey = '',
  now = new Date(),
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  model = MODEL,
}) {
  if (typeof text !== 'string' || !text.trim()) throw new AppError('Boş istek gönderilemez.');
  if (text.length > 500) throw new AppError('İstek çok uzun (en fazla 500 karakter).');

  if (!apiKey) return { ...parseLocal(text, current, now), source: 'local' };

  const raw = await callGemini({ text, current, apiKey, now, fetchImpl, timeoutMs, model });
  const obj = parseModelJson(raw);
  if (!obj) throw new AppError('Yapay zekâ bozuk bir çıktı üretti. Tekrar dene.');
  const v = validateIntent(obj);
  if (!v.ok) throw new AppError('Yapay zekâ geçersiz bir kutu üretti. İsteği biraz değiştirip tekrar dene.', { details: v.errors });
  return { action: v.action, box: v.box, source: 'gemini' };
}

export { TYPES };
