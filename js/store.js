// Kalıcılık (Z7): her kullanıcının tuvali kendi anahtarında localStorage'da durur (Z1: yalnızca kendi tuvali).
import { validateBox } from './schema.js';

const key = (user) => `aicanvas:v1:${user}`;

export function loadBoxes(user) {
  try {
    const raw = localStorage.getItem(key(user));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const b of arr) {
      const v = validateBox(b);
      if (!v.ok || typeof b.id !== 'string' || !Number.isInteger(b.x) || !Number.isInteger(b.y)) continue;
      out.push({ id: b.id, x: b.x, y: b.y, ...v.box });
    }
    return out;
  } catch {
    return []; // bozuk veri sayfayı çökertmesin
  }
}

export function saveBoxes(user, boxes) {
  try {
    localStorage.setItem(key(user), JSON.stringify(boxes));
    return true;
  } catch {
    return false;
  }
}

export function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `b${Date.now()}${Math.random().toString(16).slice(2)}`;
}

const KEY_STORE = 'aicanvas:geminiKey';
export const getApiKey = () => {
  try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; }
};
export const setApiKey = (k) => {
  try {
    if (k) localStorage.setItem(KEY_STORE, k);
    else localStorage.removeItem(KEY_STORE);
    return true;
  } catch { return false; }
};
