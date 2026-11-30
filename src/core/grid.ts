// 球面覆盖网格：在启用候选区内按等经纬步长铺格点
import { inBox, toVec3 } from './geo';
import type { CandidateZone, GridCell, LatLon } from './types';

export interface BuiltGrid {
  cells: GridCell[];
  stepDeg: number;
  /** 格点行列索引，便于连通域分析：key = `${r}:${c}` → cell index */
  indexMap: Map<string, number>;
  rows: number;
  cols: number;
  lat0: number;
  lon0: number;
}

/**
 * 铺网格。范围取所有启用候选区的并集外包盒，
 * 落在任一候选区内的格点标记 inZone=true。
 */
export function buildGrid(zones: CandidateZone[], stepDeg: number): BuiltGrid {
  const minLat = Math.min(...zones.map((z) => z.minLat));
  const maxLat = Math.max(...zones.map((z) => z.maxLat));
  const minLon = Math.min(...zones.map((z) => z.minLon));
  const maxLon = Math.max(...zones.map((z) => z.maxLon));

  const rows = Math.round((maxLat - minLat) / stepDeg) + 1;
  const cols = Math.round((maxLon - minLon) / stepDeg) + 1;
  const cells: GridCell[] = [];
  const indexMap = new Map<string, number>();

  for (let r = 0; r < rows; r++) {
    const lat = minLat + r * stepDeg;
    for (let c = 0; c < cols; c++) {
      const lon = minLon + c * stepDeg;
      const p: LatLon = { lat, lon };
      const inZone = zones.some((z) =>
        inBox(p, z.minLat, z.maxLat, z.minLon, z.maxLon),
      );
      if (!inZone) continue;
      const idx = cells.length;
      cells.push({ index: idx, lat, lon, normal: toVec3(lat, lon), inZone: true });
      indexMap.set(`${r}:${c}`, idx);
    }
  }

  return { cells, stepDeg, indexMap, rows, cols, lat0: minLat, lon0: minLon };
}

/** 取格点的四邻域（仅候选区内格点） */
export function neighbors4(grid: BuiltGrid, cellIndex: number): number[] {
  const cell = grid.cells[cellIndex];
  const r = Math.round((cell.lat - grid.lat0) / grid.stepDeg);
  const c = Math.round((cell.lon - grid.lon0) / grid.stepDeg);
  const out: number[] = [];
  const keys = [`${r - 1}:${c}`, `${r + 1}:${c}`, `${r}:${c - 1}`, `${r}:${c + 1}`];
  for (const k of keys) {
    const idx = grid.indexMap.get(k);
    if (idx !== undefined) out.push(idx);
  }
  return out;
}

/** 格点面积（平方公里，按纬度余弦加权） */
export function cellAreaKm2(grid: BuiltGrid, cell: GridCell): number {
  const d = (grid.stepDeg * Math.PI) / 180;
  const latRad = (cell.lat * Math.PI) / 180;
  return 6371.0088 ** 2 * d * d * Math.cos(latRad);
}
