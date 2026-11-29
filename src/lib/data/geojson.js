// GeoJSON 导入:投影到局部米制坐标 + 属性归一化
// 田块:Polygon/MultiPolygon 要素,属性可带 name/width/bundHeight/cut/fill/outletId
// 渠系:LineString/MultiLineString 要素,属性 level(干渠/支渠/毛渠)、name
// 放水口(可选):Point 要素,属性 plotId、channelId
import { ringArea, centroid, minRotatedRect, cutFill } from './geometry.js';

/** 等距圆柱投影到以数据质心为原点的局部米制坐标 */
function makeProjector(fc) {
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  walkCoords(fc, ([lng, lat]) => {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  });
  const lat0 = (minLat + maxLat) / 2;
  const lng0 = (minLng + maxLng) / 2;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return ([lng, lat]) => [(lng - lng0) * mPerDegLng, (lat - lat0) * mPerDegLat];
}

function walkCoords(node, fn) {
  if (!node) return;
  if (node.type === 'FeatureCollection') return node.features.forEach((f) => walkCoords(f, fn));
  if (node.type === 'Feature') return walkCoords(node.geometry, fn);
  const t = node.type, c = node.coordinates;
  if (t === 'Point') fn(c);
  else if (t === 'MultiPoint' || t === 'LineString') c.forEach(fn);
  else if (t === 'MultiLineString' || t === 'Polygon') c.forEach((r) => r.forEach(fn));
  else if (t === 'MultiPolygon') c.forEach((p) => p.forEach((r) => r.forEach(fn)));
}

function looksGeographic(fc) {
  let geo = false;
  walkCoords(fc, ([x, y]) => {
    if (Math.abs(x) <= 180 && Math.abs(y) <= 90) geo = true;
  });
  return geo;
}

/**
 * 解析田块 + 渠系 GeoJSON,返回与演示数据同构的数据集
 * @param {object} plotsFC 田块 FeatureCollection(必填)
 * @param {object} [channelsFC] 渠系 FeatureCollection
 * @param {object} [outletsFC] 放水口 FeatureCollection(可选)
 */
export function importGeoJSON(plotsFC, channelsFC = null, outletsFC = null) {
  if (!plotsFC || plotsFC.type !== 'FeatureCollection' || !plotsFC.features?.length) {
    throw new Error('田块 GeoJSON 为空或不是 FeatureCollection');
  }
  const needProject = looksGeographic(plotsFC);
  const project = needProject ? makeProjector(plotsFC) : (p) => p.slice();

  const plots = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = ([x, y]) => {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  };

  plotsFC.features.forEach((f, i) => {
    const g = f.geometry;
    if (!g) return;
    const polys = g.type === 'Polygon' ? [g.coordinates]
      : g.type === 'MultiPolygon' ? g.coordinates : null;
    if (!polys) return;
    const props = f.properties || {};
    // 取最大子多边形为主(核查系统一块田一条记录)
    let best = null, bestA = -1;
    for (const poly of polys) {
      const ring = poly[0].map(project);
      const a = ringArea(ring);
      if (a > bestA) { bestA = a; best = ring; }
    }
    if (!best) return;
    best.forEach(grow);
    const c = centroid(best);
    const mrr = minRotatedRect(best);
    const area = ringArea(best);
    const width = props.width != null ? +props.width : +mrr.width.toFixed(2);
    const bund = props.bundHeight != null ? +props.bundHeight : 0;
    const elev = props.elevation != null ? +props.elevation : 0;
    const cf = props.cut != null || props.fill != null
      ? { cut: +props.cut || 0, fill: +props.fill || 0 }
      : cutFill(area, elev, elev);
    plots.push({
      id: String(props.id ?? props.name ?? `T${i + 1}`),
      name: String(props.name ?? props.id ?? `T${i + 1}`),
      ring: best,
      centroid: c,
      area: +area.toFixed(1),
      width,
      length: +mrr.height.toFixed(2),
      angle: mrr.angle,
      elevation: elev,
      bundHeight: bund,
      cut: cf.cut, fill: cf.fill,
      outletId: props.outletId ?? null
    });
  });
  if (!plots.length) throw new Error('田块 GeoJSON 中没有可用的 Polygon 要素');

  const channels = [];
  if (channelsFC?.features) {
    channelsFC.features.forEach((f, i) => {
      const g = f.geometry;
      if (!g) return;
      const lines = g.type === 'LineString' ? [g.coordinates]
        : g.type === 'MultiLineString' ? g.coordinates : null;
      if (!lines) return;
      const props = f.properties || {};
      const level = ['干渠', '支渠', '毛渠', '农渠'].includes(props.level) ? props.level : '支渠';
      lines.forEach((line, j) => {
        const path = line.map(project);
        path.forEach(grow);
        channels.push({
          id: String(props.id ?? `C${i + 1}${j ? '-' + j : ''}`),
          name: String(props.name ?? `渠道${i + 1}`),
          level,
          path,
          parent: props.parent ?? null
        });
      });
    });
  }

  const outlets = [];
  if (outletsFC?.features) {
    outletsFC.features.forEach((f, i) => {
      if (f.geometry?.type !== 'Point') return;
      const props = f.properties || {};
      const o = {
        id: String(props.id ?? `O${i + 1}`),
        plotId: props.plotId != null ? String(props.plotId) : null,
        channelId: props.channelId != null ? String(props.channelId) : null,
        point: project(f.geometry.coordinates)
      };
      outlets.push(o);
      const p = plots.find((pp) => pp.id === o.plotId);
      if (p) p.outletId = o.id;
    });
  }

  // 无 DEM 的导入数据:用田块高程拼一个粗略 DEM(若属性无高程则为平地)
  const dem = flatDEM(x0, y0, x1, y1, plots);

  const totals = summarize(plots);
  return { plots, channels, outlets, dem, bounds: { x0, y0, x1, y1 }, totals };
}

function flatDEM(x0, y0, x1, y1, plots) {
  const cols = 60, rows = 40;
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const x = x0 + (c / (cols - 1)) * (x1 - x0);
      const y = y0 + (r / (rows - 1)) * (y1 - y0);
      // 最近田块高程近似
      let best = 0, bd = Infinity;
      for (const p of plots) {
        const d = Math.hypot(p.centroid[0] - x, p.centroid[1] - y);
        if (d < bd) { bd = d; best = p.elevation; }
      }
      row.push(best);
    }
    grid.push(row);
  }
  return { x0, y0, dx: (x1 - x0) / (cols - 1), dy: (y1 - y0) / (rows - 1), cols, rows, grid };
}

export function summarize(plots) {
  let area = 0, cut = 0, fill = 0;
  for (const p of plots) { area += p.area; cut += p.cut; fill += p.fill; }
  return { count: plots.length, area: +area.toFixed(1), cut: +cut.toFixed(1), fill: +fill.toFixed(1) };
}
