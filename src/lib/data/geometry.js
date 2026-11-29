// 几何计算工具:面积、质心、最小旋转矩形宽度、剖面采样、凸包

/** 鞋带公式求环面积(平方米,坐标需为米制) */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}

/** 多边形质心(面积加权) */
export function centroid(ring) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    a += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) return ring[0].slice();
  return [cx / (6 * a), cy / (6 * a)];
}

/** Andrew 单调链凸包,返回逆时针点列 */
export function convexHull(points) {
  const pts = points.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const n = pts.length;
  if (n <= 2) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = n - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

/**
 * 旋转卡壳求最小旋转矩形,返回 { width, height, angle, rect }
 * width 为短边(田面宽度核查用),angle 为长边方向(弧度)
 */
export function minRotatedRect(ring) {
  const hull = convexHull(ring.slice(0, -1).length > 2 && eqPt(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring);
  let best = null;
  for (let i = 0, n = hull.length; i < n; i++) {
    const [x1, y1] = hull[i];
    const [x2, y2] = hull[(i + 1) % n];
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [px, py] of hull) {
      const rx = px * cos - py * sin;
      const ry = px * sin + py * cos;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
    const w = maxX - minX, h = maxY - minY;
    const area = w * h;
    if (!best || area < best.area) best = { w, h, angle, area };
  }
  if (!best) return { width: 0, height: 0, angle: 0, area: 0 };
  return {
    width: Math.min(best.w, best.h),
    height: Math.max(best.w, best.h),
    angle: best.w >= best.h ? best.angle : best.angle + Math.PI / 2,
    area: best.area
  };
}

function eqPt(a, b) {
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

/** 沿线段采样 DEM(双线性),返回 [{d, z}],d 为距起点距离 */
export function sampleProfile(dem, p0, p1, n = 60) {
  const { x0, y0, dx, dy, cols, rows, grid } = dem;
  const out = [];
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = p0[0] + (p1[0] - p0[0]) * t;
    const y = p0[1] + (p1[1] - p0[1]) * t;
    out.push({ d: +(t * len).toFixed(1), z: +sampleDEM(dem, x, y).toFixed(2) });
  }
  return out;
}

/** DEM 双线性采样 */
export function sampleDEM(dem, x, y) {
  const { x0, y0, dx, dy, cols, rows, grid } = dem;
  const fx = (x - x0) / dx, fy = (y - y0) / dy;
  const ix = Math.max(0, Math.min(cols - 2, Math.floor(fx)));
  const iy = Math.max(0, Math.min(rows - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const ty = Math.max(0, Math.min(1, fy - iy));
  const z00 = grid[iy][ix], z10 = grid[iy][ix + 1];
  const z01 = grid[iy + 1][ix], z11 = grid[iy + 1][ix + 1];
  return z00 * (1 - tx) * (1 - ty) + z10 * tx * (1 - ty) + z01 * (1 - tx) * ty + z11 * tx * ty;
}

/** 挖填方估算:田面目标高程 vs DEM 平均高程,单位立方米 */
export function cutFill(area, meanElev, targetElev) {
  const diff = meanElev - targetElev;
  // 简化模型:挖填各按高差一半×面积估算
  const vol = Math.abs(diff) * area * 0.5;
  return diff >= 0 ? { cut: vol, fill: 0 } : { cut: 0, fill: vol };
}
