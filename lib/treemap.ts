export interface TreemapInput<T> {
  id: string;
  value: number;
  data: T;
}

export interface TreemapRect<T> {
  id: string;
  value: number;
  x: number;
  y: number;
  w: number;
  h: number;
  data: T;
}

function worstAspectRatio(row: number[], shortSide: number): number {
  if (row.length === 0 || shortSide <= 0) return Infinity;
  let sum = 0;
  let maxVal = -Infinity;
  let minVal = Infinity;
  for (const v of row) {
    sum += v;
    if (v > maxVal) maxVal = v;
    if (v < minVal) minVal = v;
  }
  if (minVal <= 0 || sum <= 0) return Infinity;
  const s2 = sum * sum;
  const w2 = shortSide * shortSide;
  return Math.max((w2 * maxVal) / s2, s2 / (w2 * minVal));
}

/**
 * Thuật toán Squarified Treemap thuần TypeScript (tọa độ trả về theo hệ 0..width x 0..height).
 * Dùng ổn định trên cả SSR lẫn mobile, không cần thư viện nặng.
 */
export function computeTreemap<T>(
  items: TreemapInput<T>[],
  width = 100,
  height = 100
): TreemapRect<T>[] {
  const valid = items
    .map((it) => ({ ...it, value: Math.max(0.01, Number(it.value) || 0) }))
    .sort((a, b) => b.value - a.value);

  if (valid.length === 0) return [];
  const totalVal = valid.reduce((acc, it) => acc + it.value, 0);
  const totalArea = width * height;
  const scaled = valid.map((it) => ({
    ...it,
    area: (it.value / totalVal) * totalArea,
  }));

  const result: TreemapRect<T>[] = [];
  let rx = 0;
  let ry = 0;
  let rw = width;
  let rh = height;
  let idx = 0;

  while (idx < scaled.length) {
    const shortSide = Math.min(rw, rh);
    const row: typeof scaled = [scaled[idx]];
    const rowAreas: number[] = [scaled[idx].area];
    idx++;

    while (idx < scaled.length) {
      const next = scaled[idx];
      const curWorst = worstAspectRatio(rowAreas, shortSide);
      const nextWorst = worstAspectRatio([...rowAreas, next.area], shortSide);
      if (nextWorst <= curWorst) {
        row.push(next);
        rowAreas.push(next.area);
        idx++;
      } else {
        break;
      }
    }

    const rowSum = rowAreas.reduce((a, b) => a + b, 0);
    if (rw >= rh) {
      // Xếp thành 1 cột dọc bên trái
      const colW = rh > 0 ? rowSum / rh : 0;
      let cy = ry;
      for (const item of row) {
        const itemH = colW > 0 ? item.area / colW : 0;
        result.push({
          id: item.id,
          value: item.value,
          x: rx,
          y: cy,
          w: colW,
          h: itemH,
          data: item.data,
        });
        cy += itemH;
      }
      rx += colW;
      rw = Math.max(0, rw - colW);
    } else {
      // Xếp thành 1 hàng ngang bên trên
      const rowH = rw > 0 ? rowSum / rw : 0;
      let cx = rx;
      for (const item of row) {
        const itemW = rowH > 0 ? item.area / rowH : 0;
        result.push({
          id: item.id,
          value: item.value,
          x: cx,
          y: ry,
          w: itemW,
          h: rowH,
          data: item.data,
        });
        cx += itemW;
      }
      ry += rowH;
      rh = Math.max(0, rh - rowH);
    }
  }

  return result;
}
