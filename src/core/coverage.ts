// 覆盖与空隙试算引擎：视场扇形覆盖判定、过境时长统计、孔洞连通域、断点站定位
import { centralAngleDeg, greatCircleKm } from './geo';
import { cellAreaKm2, neighbors4, type BuiltGrid } from './grid';
import type {
  CoverageGap,
  CoverageResult,
  MissionSpec,
  SatellitePass,
  Station,
} from './types';

/** 站对某格点是否几何可见（球心角在视场半径内） */
export function stationSeesCell(s: Station, lat: number, lon: number): boolean {
  return centralAngleDeg({ lat, lon }, { lat: s.lat, lon: s.lon }) <= s.reachDeg;
}

/** 合并同频段过境的可见时间区间，返回总覆盖秒数与最长连续无覆盖秒数 */
function timeStats(
  cellLat: number,
  cellLon: number,
  stations: Station[],
  mission: MissionSpec,
): { coveredSec: number; maxGapSec: number } {
  const intervals: Array<[number, number]> = [];
  for (const pass of mission.passes) {
    const visible = stations.filter(
      (s) => s.band === pass.band && stationSeesCell(s, cellLat, cellLon),
    );
    if (visible.length > 0) intervals.push([pass.rise, pass.set]);
  }
  if (intervals.length === 0) {
    return { coveredSec: 0, maxGapSec: mission.duration };
  }
  intervals.sort((a, b) => a[0] - b[0]);
  // 区间并集
  const merged: Array<[number, number]> = [intervals[0]];
  for (const [lo, hi] of intervals.slice(1)) {
    const last = merged[merged.length - 1];
    if (lo <= last[1]) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  let coveredSec = 0;
  let maxGapSec = merged[0][0]; // 任务起点到首段覆盖
  let prevEnd = 0;
  for (const [lo, hi] of merged) {
    maxGapSec = Math.max(maxGapSec, lo - prevEnd);
    coveredSec += hi - lo;
    prevEnd = hi;
  }
  maxGapSec = Math.max(maxGapSec, mission.duration - prevEnd);
  return { coveredSec, maxGapSec };
}

/** 找离孔洞最近的两个站及间距（断点定位） */
function nearestStations(
  center: { lat: number; lon: number },
  stations: Station[],
): { a: string | null; b: string | null; arcKm: number | null } {
  if (stations.length === 0) return { a: null, b: null, arcKm: null };
  const ranked = stations
    .map((s) => ({ s, d: greatCircleKm(center, { lat: s.lat, lon: s.lon }) }))
    .sort((x, y) => x.d - y.d);
  const a = ranked[0].s.id;
  if (ranked.length < 2) return { a, b: null, arcKm: null };
  const b = ranked[1].s.id;
  return {
    a,
    b,
    arcKm: Math.round(
      greatCircleKm(
        { lat: ranked[0].s.lat, lon: ranked[0].s.lon },
        { lat: ranked[1].s.lat, lon: ranked[1].s.lon },
      ) * 10,
    ) / 10,
  };
}

/**
 * 一次完整覆盖试算。纯函数：同输入同输出。
 */
export function computeCoverage(
  grid: BuiltGrid,
  stations: Station[],
  mission: MissionSpec,
): CoverageResult {
  const n = grid.cells.length;
  const covered = new Array<boolean>(n).fill(false);
  const uncoveredSec = new Array<number>(n).fill(0);
  const maxGapPerCell = new Array<number>(n).fill(0);
  let coveredTimeSum = 0;
  let uncoveredTimeSum = 0;
  let globalMaxGap = 0;

  for (const cell of grid.cells) {
    let sees = false;
    for (const s of stations) {
      if (stationSeesCell(s, cell.lat, cell.lon)) {
        sees = true;
        break;
      }
    }
    covered[cell.index] = sees;
    const { coveredSec, maxGapSec } = timeStats(cell.lat, cell.lon, stations, mission);
    uncoveredSec[cell.index] = mission.duration - coveredSec;
    maxGapPerCell[cell.index] = maxGapSec;
    coveredTimeSum += coveredSec;
    uncoveredTimeSum += mission.duration - coveredSec;
    if (!sees) globalMaxGap = Math.max(globalMaxGap, maxGapSec);
  }

  // 未覆盖格点的四邻域连通域 = 孔洞
  const visited = new Array<boolean>(n).fill(false);
  const gaps: CoverageGap[] = [];
  let gapSeq = 0;

  for (const cell of grid.cells) {
    if (covered[cell.index] || visited[cell.index]) continue;
    const queue = [cell.index];
    visited[cell.index] = true;
    const component: number[] = [];
    let latSum = 0;
    let lonSum = 0;
    let area = 0;
    let maxGapSec = 0;
    let gapSecSum = 0;

    while (queue.length > 0) {
      const ci = queue.pop()!;
      const cc = grid.cells[ci];
      component.push(ci);
      latSum += cc.lat;
      lonSum += cc.lon;
      area += cellAreaKm2(grid, cc);
      maxGapSec = Math.max(maxGapSec, maxGapPerCell[ci]);
      gapSecSum += uncoveredSec[ci];
      for (const nb of neighbors4(grid, ci)) {
        if (!visited[nb] && !covered[nb]) {
          visited[nb] = true;
          queue.push(nb);
        }
      }
    }

    const center = {
      lat: latSum / component.length,
      lon: lonSum / component.length,
    };
    const { a, b, arcKm } = nearestStations(center, stations);
    gaps.push({
      id: `GAP-${String(++gapSeq).padStart(3, '0')}`,
      cells: component,
      centerLat: Math.round(center.lat * 1e4) / 1e4,
      centerLon: Math.round(center.lon * 1e4) / 1e4,
      areaKm2: Math.round(area),
      maxGapSec: Math.round(maxGapSec),
      meanGapSec: Math.round(gapSecSum / component.length),
      stationA: a,
      stationB: b,
      arcKm,
    });
  }

  gaps.sort((x, y) => y.areaKm2 - x.areaKm2);
  const coveredCount = covered.filter(Boolean).length;

  return {
    covered,
    uncoveredSec,
    gaps,
    coverageRatio: n === 0 ? 0 : coveredCount / n,
    maxGapSec: Math.round(globalMaxGap),
    timeCoverage:
      coveredTimeSum + uncoveredTimeSum === 0
        ? 0
        : coveredTimeSum / (coveredTimeSum + uncoveredTimeSum),
  };
}

/**
 * 站在某圈过境期间的代表性指向：沿整条星下点轨迹取最近的可见采样点，
 * 返回该点的方位/仰角与对应时刻。不可见返回 null。
 */
export function pointingForPass(
  s: Station,
  pass: SatellitePass,
): { azimuthDeg: number; elevationDeg: number; atSec: number } | null {
  if (s.band !== pass.band) return null;
  let best: { idx: number; delta: number } | null = null;
  for (let idx = 0; idx < pass.track.length; idx++) {
    const p = pass.track[idx];
    if (!stationSeesCell(s, p.lat, p.lon)) continue;
    const delta = centralAngleDeg({ lat: s.lat, lon: s.lon }, p);
    if (!best || delta < best.delta) best = { idx, delta };
  }
  if (!best) return null;
  const chosen = pass.track[best.idx];
  const h = 800;
  const R = 6371.0088;
  const dRad = (best.delta * Math.PI) / 180;
  const elevationDeg =
    (Math.atan2(Math.cos(dRad) - R / (R + h), Math.sin(dRad)) * 180) / Math.PI;
  const azimuthDeg = bearing(s, chosen);
  const atSec =
    pass.rise + (best.idx / Math.max(1, pass.track.length - 1)) * (pass.set - pass.rise);
  return {
    azimuthDeg: Math.round(azimuthDeg * 10) / 10,
    elevationDeg: Math.round(elevationDeg * 10) / 10,
    atSec: Math.round(atSec),
  };
}

function bearing(from: { lat: number; lon: number }, to: { lat: number; lon: number }): number {
  const la1 = (from.lat * Math.PI) / 180;
  const la2 = (to.lat * Math.PI) / 180;
  const dLon = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(la2);
  const x =
    Math.cos(la1) * Math.sin(la2) -
    Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180) / Math.PI + 360;
}
