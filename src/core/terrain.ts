// 程序化地形与方位遮蔽：确定性多谐波球面噪声，预计算为格网场后双线性插值。
// 同种子完全一致；格网化后单站选址的地形查询从数千次三角函数降为数组查表。
import { deterministicJitter } from './rng';
import type { LatLon } from './types';
import { toVec3 } from './geo';

/** 球面谐波值噪声（确定性，无随机状态） */
function sphereNoise(seed: number, lat: number, lon: number, octaves: number): number {
  const [x, y, z] = toVec3(lat, lon);
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const fx = freq * (1.7 + 0.13 * o);
    const fy = freq * (2.3 + 0.17 * o);
    const fz = freq * (2.9 + 0.11 * o);
    const px = deterministicJitter(seed, `phase-x-${o}`, 0) * Math.PI * 2;
    const py = deterministicJitter(seed, `phase-y-${o}`, 0) * Math.PI * 2;
    const pz = deterministicJitter(seed, `phase-z-${o}`, 0) * Math.PI * 2;
    const n =
      Math.sin(x * fx + px) * 0.5 +
      Math.sin(y * fy + py) * 0.3 +
      Math.sin(z * fz + pz) * 0.2;
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

export interface TerrainSample {
  /** 归一化高程 0~1 */
  elevation: number;
  /** 各方位（0~360，步长 10°）的遮蔽仰角（度） */
  maskByAzimuth: number[];
  maxMask: number;
}

const AZ_STEP = 10;
const FIELD_STEP = 0.25; // 地形格网步长（度）

/**
 * 地形格网场：覆盖固定经纬范围，按种子一次性预计算高程与粗糙度两张场。
 */
export class TerrainField {
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
  private rows: number;
  private cols: number;
  private elev: Float64Array;
  private rough: Float64Array;

  constructor(
    readonly seed: number,
    bbox: { minLat: number; maxLat: number; minLon: number; maxLon: number },
  ) {
    this.minLat = bbox.minLat;
    this.maxLat = bbox.maxLat;
    this.minLon = bbox.minLon;
    this.maxLon = bbox.maxLon;
    this.rows = Math.round((this.maxLat - this.minLat) / FIELD_STEP) + 1;
    this.cols = Math.round((this.maxLon - this.minLon) / FIELD_STEP) + 1;
    this.elev = new Float64Array(this.rows * this.cols);
    this.rough = new Float64Array(this.rows * this.cols);
    let p = 0;
    for (let r = 0; r < this.rows; r++) {
      const lat = this.minLat + r * FIELD_STEP;
      for (let c = 0; c < this.cols; c++) {
        const lon = this.minLon + c * FIELD_STEP;
        this.elev[p] = (sphereNoise(seed, lat, lon, 4) + 1) / 2;
        this.rough[p] = (sphereNoise(seed + 7, lat, lon, 2) + 1) * 1.5;
        p++;
      }
    }
  }

  /** 双线性插值取归一化高程 */
  elevAt(lat: number, lon: number): number {
    const fr = (lat - this.minLat) / FIELD_STEP;
    const fc = (lon - this.minLon) / FIELD_STEP;
    const r0 = Math.max(0, Math.min(this.rows - 2, Math.floor(fr)));
    const c0 = Math.max(0, Math.min(this.cols - 2, Math.floor(fc)));
    const tr = Math.max(0, Math.min(1, fr - r0));
    const tc = Math.max(0, Math.min(1, fc - c0));
    const i00 = r0 * this.cols + c0;
    const i10 = i00 + this.cols;
    const e00 = this.elev[i00];
    const e01 = this.elev[i00 + 1];
    const e10 = this.elev[i10];
    const e11 = this.elev[i10 + 1];
    return (
      e00 * (1 - tr) * (1 - tc) +
      e01 * (1 - tr) * tc +
      e10 * tr * (1 - tc) +
      e11 * tr * tc
    );
  }

  private roughAt(lat: number, lon: number): number {
    const fr = (lat - this.minLat) / FIELD_STEP;
    const fc = (lon - this.minLon) / FIELD_STEP;
    const r0 = Math.max(0, Math.min(this.rows - 2, Math.floor(fr)));
    const c0 = Math.max(0, Math.min(this.cols - 2, Math.floor(fc)));
    const tr = Math.max(0, Math.min(1, fr - r0));
    const tc = Math.max(0, Math.min(1, fc - c0));
    const i00 = r0 * this.cols + c0;
    const i10 = i00 + this.cols;
    return (
      this.rough[i00] * (1 - tr) * (1 - tc) +
      this.rough[i00 + 1] * (1 - tr) * tc +
      this.rough[i10] * tr * (1 - tc) +
      this.rough[i10 + 1] * tr * tc
    );
  }

  /** 采样某点的方位遮蔽（梯度 + 粗糙度） */
  sample(p: LatLon): TerrainSample {
    const e = this.elevAt(p.lat, p.lon);
    const rough = this.roughAt(p.lat, p.lon);
    const d = 0.35;
    const cosLat = Math.max(0.25, Math.cos((p.lat * Math.PI) / 180));
    const maskByAzimuth: number[] = [];
    let maxMask = 0;
    for (let az = 0; az < 360; az += AZ_STEP) {
      const rad = (az * Math.PI) / 180;
      const dLat = Math.cos(rad) * d;
      const dLon = (Math.sin(rad) * d) / cosLat;
      const eN = this.elevAt(p.lat + dLat, p.lon + dLon);
      const slope = (eN - e) / d;
      const mask = Math.min(45, Math.max(0, slope * 60) + rough);
      maskByAzimuth.push(mask);
      maxMask = Math.max(maxMask, mask);
    }
    return { elevation: e, maskByAzimuth, maxMask };
  }
}

const fieldCache = new Map<number, TerrainField>();

/** 按种子取（或建）地形场，范围覆盖默认候选区并留边 */
export function getTerrainField(seed: number): TerrainField {
  let f = fieldCache.get(seed);
  if (!f) {
    f = new TerrainField(seed, { minLat: 10, maxLat: 55, minLon: 65, maxLon: 140 });
    fieldCache.set(seed, f);
  }
  return f;
}

/** 站点综合遮蔽评分（0~1，越大越差） */
export function maskingScore(t: TerrainSample): number {
  const mean = t.maskByAzimuth.reduce((a, b) => a + b, 0) / t.maskByAzimuth.length;
  return Math.min(1, (mean * 0.6 + t.maxMask * 0.4) / 30);
}

/** 站点在给定方位上是否被地形遮挡 */
export function isMasked(t: TerrainSample, azimuthDeg: number, lookElevDeg: number): boolean {
  const az = (azimuthDeg + 360) % 360;
  const i = az / AZ_STEP;
  const i0 = Math.floor(i) % 36;
  const i1 = (i0 + 1) % 36;
  const frac = i - Math.floor(i);
  const mask = t.maskByAzimuth[i0] * (1 - frac) + t.maskByAzimuth[i1] * frac;
  return lookElevDeg < mask;
}

export { AZ_STEP };
