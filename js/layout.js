// Izgara yerleşimi: saf fonksiyonlar (tarayıcıdan bağımsız, node ile test edilir).
export const COLS = 6;

export function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function isFree(boxes, rect, ignoreId = null) {
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > COLS) return false;
  return !boxes.some((o) => o.id !== ignoreId && overlaps(o, rect));
}

/**
 * rect {w,h} için boş bir konum bulur.
 * prefer verilirse ona en yakın boş hücreyi, verilmezse soldan sağa/yukarıdan aşağıya ilk boşu döner.
 */
export function findFree(boxes, rect, ignoreId = null, prefer = null) {
  let best = null;
  let bestDist = Infinity;
  for (let y = 0; y < 80; y++) {
    for (let x = 0; x <= COLS - rect.w; x++) {
      const cand = { x, y, w: rect.w, h: rect.h };
      if (!isFree(boxes, cand, ignoreId)) continue;
      if (!prefer) return { x, y };
      const d = Math.abs(x - prefer.x) + Math.abs(y - prefer.y);
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
    if (prefer && best && y > prefer.y + bestDist) break;
  }
  return best;
}

export function canvasRows(boxes) {
  return boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
}
