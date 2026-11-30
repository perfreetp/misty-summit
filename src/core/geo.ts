// 球面几何工具：经纬度 ↔ 单位向量、大圆距离、方位角、弧段采样
import type { LatLon, Vec3 } from './types';

export const EARTH_RADIUS_KM = 6371.0088;
const DEG = Math.PI / 180;

export function toVec3(lat: number, lon: number): Vec3 {
  const la = lat * DEG;
  const lo = lon * DEG;
  const cl = Math.cos(la);
  return [cl * Math.cos(lo), Math.sin(la), cl * Math.sin(lo)];
}

export function toLatLon(v: Vec3): LatLon {
  const [x, y, z] = v;
  const lat = Math.asin(Math.max(-1, Math.min(1, y))) / DEG;
  const lon = Math.atan2(z, x) / DEG;
  return { lat, lon };
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** 两点球心角（度） */
export function centralAngleDeg(a: LatLon, b: LatLon): number {
  const d = dot(toVec3(a.lat, a.lon), toVec3(b.lat, b.lon));
  return Math.acos(Math.max(-1, Math.min(1, d))) / DEG;
}

/** 大圆距离（公里） */
export function greatCircleKm(a: LatLon, b: LatLon): number {
  return (centralAngleDeg(a, b) * DEG) * EARTH_RADIUS_KM;
}

/**
 * 从 from 看 to 的初始方位角（度，自正北顺时针，0~360）
 */
export function bearingDeg(from: LatLon, to: LatLon): number {
  const la1 = from.lat * DEG;
  const la2 = to.lat * DEG;
  const dLon = (to.lon - from.lon) * DEG;
  const y = Math.sin(dLon) * Math.cos(la2);
  const x =
    Math.cos(la1) * Math.sin(la2) -
    Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

/**
 * 站址看向星下点的仰角（度）。
 * 简化模型：球面无大气，地心张角 δ，最小仰角约束等价于 δ <= reachDeg。
 * 这里返回几何仰角，供指向表使用。
 */
export function elevationDeg(station: LatLon, sub: LatLon): number {
  const delta = centralAngleDeg(station, sub) * DEG;
  // 几何关系：cos(δ) = (R+h 无关的本地近似) —— 用切线近似
  // tan(e) ≈ (cos δ - R/(R+h)) / sin δ；此处取等效高度 800km 的典型 LEO
  const h = 800;
  const R = EARTH_RADIUS_KM;
  const e = Math.atan2(
    Math.cos(delta) - R / (R + h),
    Math.sin(delta),
  );
  return e / DEG;
}

/** 沿大圆从 a 向 b 走 fraction（0~1）处的点 */
export function slerp(a: LatLon, b: LatLon, fraction: number): LatLon {
  const va = toVec3(a.lat, a.lon);
  const vb = toVec3(b.lat, b.lon);
  const d = Math.max(-1, Math.min(1, dot(va, vb)));
  const omega = Math.acos(d);
  if (omega < 1e-9) return fraction < 0.5 ? { ...a } : { ...b };
  const s0 = Math.sin((1 - fraction) * omega) / Math.sin(omega);
  const s1 = Math.sin(fraction * omega) / Math.sin(omega);
  return toLatLon([
    va[0] * s0 + vb[0] * s1,
    va[1] * s0 + vb[1] * s1,
    va[2] * s0 + vb[2] * s1,
  ]);
}

/** 两点间大圆弧段采样（含端点） */
export function sampleArc(a: LatLon, b: LatLon, segments: number): LatLon[] {
  const out: LatLon[] = [];
  for (let i = 0; i <= segments; i++) out.push(slerp(a, b, i / segments));
  return out;
}

/** 角度差，结果落在 [-180, 180] */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** 判断点是否在经纬度包围盒内（盒子不跨 180 经线） */
export function inBox(
  p: LatLon,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
): boolean {
  return (
    p.lat >= minLat &&
    p.lat <= maxLat &&
    p.lon >= minLon &&
    p.lon <= maxLon
  );
}
