// 演示数据生成器:一片坡面 DEM + 几千个梯田块 + 干/支/毛三级渠系 + 放水口
// 坐标为局部平面米制:x 沿等高线(东),y 顺坡向上(北),z 为高程
import { ringArea, centroid, minRotatedRect, sampleDEM, cutFill } from './geometry.js';

/** 确定性伪随机(mulberry32),保证每次生成的数据一致 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 2000;   // 坡面宽(米,沿等高线)
const H = 900;    // 坡面纵深(米,顺坡)
const DROP = 90;  // 总落差(米)

/** 坡面高程函数:主坡 + 横向起伏 + 噪声 */
function makeElev(rand) {
  const n1 = rand() * 100, n2 = rand() * 100;
  return (x, y) => {
    const t = y / H;
    return DROP * t
      + 6 * Math.sin((x / W) * Math.PI * 2 + n1) * Math.sin(t * Math.PI)
      + 3 * Math.sin((x / 230) + n2) * Math.sin((y / 180) + n1)
      + 1.5 * Math.sin(x / 57 + n2 * 2) * Math.cos(y / 43 + n1);
  };
}

/** 生成 DEM 栅格(供 3D surface 与剖面采样) */
function makeDEM(elev, cols = 120, rows = 60) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push(+elev((c / (cols - 1)) * W, (r / (rows - 1)) * H).toFixed(2));
    }
    grid.push(row);
  }
  return { x0: 0, y0: 0, dx: W / (cols - 1), dy: H / (rows - 1), cols, rows, grid };
}

/**
 * 生成演示数据集
 * @returns {{plots: Array, channels: Array, dem: object, bounds: object, totals: object}}
 */
export function generateDemo(seed = 20261130) {
  const rand = mulberry32(seed);
  const elev = makeElev(rand);
  const dem = makeDEM(elev);

  // ---- 沿等高线划分梯田:行(田埂带) → 行内分块 ----
  const plots = [];
  const rowsSpec = [];
  let y = 0;
  while (y < H - 6) {
    const depth = 8 + rand() * 10;      // 田面进深 8–18m(田面宽度核查对象)
    rowsSpec.push({ y0: y, y1: Math.min(H, y + depth), depth });
    y += depth + 1.2 + rand() * 1.5;    // 埂坎占地
  }

  let pid = 0;
  for (const row of rowsSpec) {
    let x = rand() * 30;
    while (x < W - 10) {
      const w = 15 + rand() * 45;       // 田块长 15–60m
      const x1 = Math.min(W, x + w);
      // 田块边界随等高线轻微弯曲
      const bend = () => (rand() - 0.5) * 1.5;
      const ring = [
        [x, row.y0 + bend()], [x1, row.y0 + bend()],
        [x1, row.y1 + bend()], [x, row.y1 + bend()],
        [x, row.y0 + bend()]
      ];
      const c = centroid(ring);
      const area = ringArea(ring);
      const mrr = minRotatedRect(ring);
      const zMean = sampleDEM(dem, c[0], c[1]);
      // 田面整平目标高程:取田块中心高程附近,挖填方由此估算
      const target = zMean + (rand() - 0.5) * 1.2;
      const cf = cutFill(area, zMean, target);
      // 坎高:与下一台田面的高差 + 随机扰动;约 15% 故意超限(>3m)
      const bund = Math.max(0.3, DROP / H * row.depth + (rand() - 0.4) * 1.2 + (rand() < 0.15 ? 1.5 + rand() * 1.5 : 0));
      plots.push({
        id: 'T' + String(++pid).padStart(4, '0'),
        name: 'T' + pid,
        ring,
        centroid: c,
        area: +area.toFixed(1),
        width: +mrr.width.toFixed(2),   // 田面宽度(最小旋转矩形短边)
        length: +mrr.height.toFixed(2),
        angle: mrr.angle,
        elevation: +zMean.toFixed(2),
        bundHeight: +bund.toFixed(2),
        cut: +cf.cut.toFixed(1),
        fill: +cf.fill.toFixed(1),
        outletId: null,
        rowY: (row.y0 + row.y1) / 2
      });
      x = x1 + 0.8 + rand() * 1.5;
    }
  }

  // ---- 渠系:干渠沿坡顶,支渠顺坡而下,毛渠沿田埂入户 ----
  const channels = [];
  const outlets = [];

  // 干渠:沿坡顶(y≈H-4)横贯
  const trunkPath = [];
  for (let x = 0; x <= W; x += 50) trunkPath.push([x, H - 4 + Math.sin(x / 300) * 2]);
  channels.push({ id: 'C-G1', name: '总干渠', level: '干渠', path: trunkPath, parent: null });

  // 支渠:每 ~220m 一条,从干渠顺坡向下
  const laterals = [];
  const nBranch = 9;
  for (let b = 0; b < nBranch; b++) {
    const bx = 120 + (b / (nBranch - 1)) * (W - 240) + (rand() - 0.5) * 40;
    const path = [];
    for (let yy = H - 4; yy >= 0; yy -= 30) {
      path.push([bx + Math.sin(yy / 130 + b) * 8, yy]);
    }
    const br = { id: `C-Z${b + 1}`, name: `支渠${b + 1}`, level: '支渠', path, parent: 'C-G1', x: bx };
    channels.push(br);
    laterals.push(br);
  }

  // 毛渠:在部分田埂带从支渠横向引出
  const subLaterals = [];
  let mCount = 0;
  for (const br of laterals) {
    for (let yy = 30 + rand() * 40; yy < H - 20; yy += 90 + rand() * 120) {
      const dir = rand() < 0.5 ? 1 : -1;
      const len = 60 + rand() * 120;
      const path = [[br.x + Math.sin(yy / 130) * 8, yy]];
      path.push([path[0][0] + dir * len * 0.5, yy + (rand() - 0.5) * 4]);
      path.push([path[0][0] + dir * len, yy + (rand() - 0.5) * 6]);
      const ml = { id: `C-M${++mCount}`, name: `毛渠${mCount}`, level: '毛渠', path, parent: br.id };
      channels.push(ml);
      subLaterals.push(ml);
    }
  }

  // ---- 放水口:约 70% 田块接上(就近毛渠/支渠),其余留作未接核查 ----
  let oid = 0;
  const connectable = subLaterals.concat(laterals);
  for (const p of plots) {
    if (rand() > 0.7) continue;
    // 找最近的渠
    let best = null, bestD = Infinity;
    for (const ch of connectable) {
      for (const pt of ch.path) {
        const d = Math.hypot(pt[0] - p.centroid[0], pt[1] - p.centroid[1]);
        if (d < bestD) { bestD = d; best = { ch, pt }; }
      }
    }
    if (!best || bestD > 200) continue;
    const o = { id: `O${++oid}`, plotId: p.id, channelId: best.ch.id, point: best.pt.slice() };
    outlets.push(o);
    p.outletId = o.id;
  }

  const totals = summarize(plots);
  return {
    plots, channels, outlets, dem,
    bounds: { x0: 0, y0: 0, x1: W, y1: H },
    totals
  };
}

export function summarize(plots) {
  let area = 0, cut = 0, fill = 0;
  for (const p of plots) { area += p.area; cut += p.cut; fill += p.fill; }
  return { count: plots.length, area: +area.toFixed(1), cut: +cut.toFixed(1), fill: +fill.toFixed(1) };
}
