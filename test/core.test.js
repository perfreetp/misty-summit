import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringArea, centroid, minRotatedRect, convexHull, sampleDEM } from '../src/lib/data/geometry.js';
import { generateDemo, summarize } from '../src/lib/data/demoData.js';
import { importGeoJSON } from '../src/lib/data/geojson.js';

test('ringArea: 10x10 正方形面积为 100', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  assert.equal(ringArea(sq), 100);
});

test('centroid: 正方形质心在中心', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const [cx, cy] = centroid(sq);
  assert.ok(Math.abs(cx - 5) < 1e-9 && Math.abs(cy - 5) < 1e-9);
});

test('minRotatedRect: 旋转 30° 的 20x6 矩形,短边≈6', () => {
  const a = (30 * Math.PI) / 180;
  const rot = ([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const rect = [[0, 0], [20, 0], [20, 6], [0, 6], [0, 0]].map(rot);
  const mrr = minRotatedRect(rect);
  assert.ok(Math.abs(mrr.width - 6) < 1e-6, `width=${mrr.width}`);
  assert.ok(Math.abs(mrr.height - 20) < 1e-6, `height=${mrr.height}`);
});

test('convexHull: 内部点被剔除', () => {
  const pts = [[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [1, 1]];
  assert.equal(convexHull(pts).length, 4);
});

test('sampleDEM: 网格角点取值精确', () => {
  const dem = { x0: 0, y0: 0, dx: 10, dy: 10, cols: 2, rows: 2, grid: [[1, 2], [3, 4]] };
  assert.equal(sampleDEM(dem, 0, 0), 1);
  assert.equal(sampleDEM(dem, 10, 10), 4);
  assert.equal(sampleDEM(dem, 5, 5), 2.5);
});

test('generateDemo: 田块数量达千级,汇总自洽,约七成接通', () => {
  const ds = generateDemo();
  assert.ok(ds.plots.length > 1500, `plots=${ds.plots.length}`);
  assert.ok(ds.channels.length > 5);
  const t = summarize(ds.plots);
  assert.equal(t.count, ds.totals.count);
  assert.ok(Math.abs(t.area - ds.totals.area) < 1);
  const connected = ds.plots.filter((p) => p.outletId != null).length;
  const ratio = connected / ds.plots.length;
  assert.ok(ratio > 0.5 && ratio < 0.9, `接通率=${ratio.toFixed(2)}`);
  // 每块田宽度/面积/坎高字段齐全
  for (const p of ds.plots.slice(0, 50)) {
    assert.ok(p.width > 0 && p.area > 0 && p.bundHeight > 0);
    assert.ok(Number.isFinite(p.cut) && Number.isFinite(p.fill));
  }
  // 放水口引用的田块与渠都存在
  const plotIds = new Set(ds.plots.map((p) => p.id));
  const chIds = new Set(ds.channels.map((c) => c.id));
  for (const o of ds.outlets) {
    assert.ok(plotIds.has(o.plotId), `outlet ${o.id} 引用缺失田块`);
    assert.ok(chIds.has(o.channelId), `outlet ${o.id} 引用缺失渠`);
  }
});

test('importGeoJSON: 经纬度田块投影为米制并计算宽度', () => {
  const d = 0.001; // ≈111m
  const fc = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { name: 'A1', bundHeight: 2.5, elevation: 100 },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [d, 0], [d, d / 4], [0, d / 4], [0, 0]]] }
    }]
  };
  const ds = importGeoJSON(fc);
  assert.equal(ds.plots.length, 1);
  const p = ds.plots[0];
  // 宽度 ≈ 111320*0.00025 ≈ 27.8m,面积 ≈ 111.3m × 27.8m ≈ 3098㎡
  assert.ok(p.width > 25 && p.width < 31, `width=${p.width}`);
  assert.ok(p.area > 2900 && p.area < 3300, `area=${p.area}`);
  assert.equal(p.bundHeight, 2.5);
});

test('importGeoJSON: 渠系与放水口挂接', () => {
  const plots = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties: { id: 'P1' },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [100, 0], [100, 50], [0, 50], [0, 0]]] }
    }]
  };
  const channels = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties: { id: 'C1', level: '干渠', name: '干渠一' },
      geometry: { type: 'LineString', coordinates: [[0, 60], [100, 60]] }
    }]
  };
  const outlets = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties: { id: 'O1', plotId: 'P1', channelId: 'C1' },
      geometry: { type: 'Point', coordinates: [50, 55] }
    }]
  };
  // 米制坐标(>180)不投影
  const ds = importGeoJSON(plots, channels, outlets);
  assert.equal(ds.channels.length, 1);
  assert.equal(ds.channels[0].level, '干渠');
  assert.equal(ds.plots[0].outletId, 'O1');
  assert.equal(ds.outlets.length, 1);
});

test('importGeoJSON: 空数据报错', () => {
  assert.throws(() => importGeoJSON({ type: 'FeatureCollection', features: [] }), /为空/);
});
