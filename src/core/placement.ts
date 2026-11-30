// 站址程序化布设：确定性按槽位撒站，硬约束最小站间距 + 地形遮蔽，
// 软目标最大站间距。锁定站按槽位保留，未锁槽位独立随机流、可复现。
import { makeRng } from './rng';
import { greatCircleKm } from './geo';
import { getTerrainField, maskingScore } from './terrain';
import type { Band, CandidateZone, LatLon, LayoutParams, Station } from './types';

const EARTH_R = 6371.0088;
const SAT_HEIGHT_KM = 800;
const ATTEMPTS = 140;
/** 遮蔽评分阈值：超过则视为地形遮蔽严重，不布站 */
const MASK_LIMIT = 0.62;

export interface AntennaSpec {
  minElevDeg: number;
  reachDeg: number;
}

/** 由天线口径与频段推导最低仰角与视场覆盖角半径 */
export function antennaSpec(apertureM: number, band: Band): AntennaSpec {
  // 口径越大增益越高，可承受更低仰角；Ka 受雨衰影响抬高门槛
  const bandOffset: Record<Band, number> = { S: 0, X: 1, Ka: 3.5 };
  const base = 16 - (apertureM - 5) * 1.1;
  const minElevDeg = Math.max(5, Math.min(18, base + bandOffset[band]));
  const e = (minElevDeg * Math.PI) / 180;
  const rRatio = EARTH_R / (EARTH_R + SAT_HEIGHT_KM);
  // cos(δ + e) = (R/r)·cos e  →  δ = acos(...) − e
  const reachDeg = (Math.acos(Math.min(1, rRatio * Math.cos(e))) - e) * 180 / Math.PI;
  return { minElevDeg, reachDeg: Math.max(2, reachDeg) };
}

function stationName(i: number): string {
  return `ST-${String(i + 1).padStart(3, '0')}`;
}

function randomPointInZones(rng: () => number, zones: CandidateZone[]): { p: LatLon; zone: CandidateZone } {
  const zone = zones[Math.floor(rng() * zones.length)];
  return {
    p: {
      lat: zone.minLat + rng() * (zone.maxLat - zone.minLat),
      lon: zone.minLon + rng() * (zone.maxLon - zone.minLon),
    },
    zone,
  };
}

interface ScoredPoint {
  p: LatLon;
  score: number; // 越小越好
  feasible: boolean;
  minDist: number;
}

/**
 * 单槽位选点：独立随机流 → 同 (seed, slot, 参数) 永远同结果。
 */
function pickSlotPoint(
  seed: number,
  slot: number,
  params: LayoutParams,
  zones: CandidateZone[],
  accepted: Station[],
): LatLon {
  const rng = makeRng(`${seed}::slot::${slot}::v1`);
  const terrain = getTerrainField(seed);
  let best: ScoredPoint | null = null;
  let bestFeasible: ScoredPoint | null = null;

  for (let k = 0; k < ATTEMPTS; k++) {
    const { p } = randomPointInZones(rng.next.bind(rng), zones);
    const mask = maskingScore(terrain.sample(p));

    let minDist = Infinity;
    for (const s of accepted) {
      minDist = Math.min(minDist, greatCircleKm(p, { lat: s.lat, lon: s.lon }));
    }
    const noNeighbor = accepted.length === 0;
    const spacingOk = noNeighbor || minDist >= params.minSpacingKm;
    const feasible = spacingOk && mask <= MASK_LIMIT;

    // 软目标：最近邻距离落在 [min, max] 内最佳，超出 max 加惩罚
    const target = noNeighbor ? params.maxSpacingKm : minDist;
    const over = Math.max(0, target - params.maxSpacingKm);
    const under = noNeighbor ? 0 : Math.max(0, params.minSpacingKm - target);
    const score = mask * 100 + over * 0.05 + under * 0.2;

    const cand: ScoredPoint = { p, score, feasible, minDist };
    if (!best || score < best.score) best = cand;
    if (feasible && (!bestFeasible || score < bestFeasible.score)) bestFeasible = cand;
  }

  // 优先可行解；全部失败时退化为评分最优点（保证站数总能铺满）
  return (bestFeasible ?? best ?? { p: { lat: 0, lon: 0 } }).p;
}

/**
 * 布设/重布设站址。
 * @param locked 已锁定站（含其槽位 id），位置原样保留
 * @returns 长度恰为 params.stationCount 的站序列，槽位顺序稳定
 *
 * 站数缩减时锁站永不丢失：原槽位超出范围的锁站压缩装入最前面的空闲槽位
 * （store 已保证 stationCount >= 锁站数量）。
 */
export function placeStations(
  params: LayoutParams,
  zones: CandidateZone[],
  locked: Station[] = [],
): Station[] {
  const active = zones.filter((z) => params.zoneIds.includes(z.id));
  const targetZones = active.length > 0 ? active : zones;
  const { minElevDeg, reachDeg } = antennaSpec(params.apertureM, params.band);

  // 锁站 → 目标槽位分配：优先保留原槽位，冲突/越界时顺延到首个空闲槽位
  const assignment = new Map<number, Station>();
  const taken = new Set<number>();
  const ordered = locked
    .slice()
    .sort((a, b) => slotOf(a.id) - slotOf(b.id));
  for (const st of ordered) {
    let slot = slotOf(st.id);
    if (slot >= params.stationCount || taken.has(slot)) {
      slot = 0;
      while (taken.has(slot)) slot++;
    }
    taken.add(slot);
    assignment.set(slot, st);
  }

  const out: Station[] = [];
  for (let i = 0; i < params.stationCount; i++) {
    const kept = assignment.get(i);
    if (kept) {
      // 锁定站整对象保留（含手调位置、口径），锁定态不变
      out.push({ ...kept, locked: true });
      continue;
    }
    const p = pickSlotPoint(params.seed, i, params, targetZones, out);
    out.push({
      id: stationName(i),
      name: stationName(i),
      lat: round6(p.lat),
      lon: round6(p.lon),
      aperture: params.apertureM,
      band: params.band,
      locked: false,
      reachDeg,
      minElevDeg,
    });
  }
  return out;
}

/** 同种子复现：无锁定全量生成（快照恢复走另一条路径，直接恢复站数组） */
export function regenerateFresh(params: LayoutParams, zones: CandidateZone[]): Station[] {
  return placeStations(params, zones, []);
}

export function slotOf(stationId: string): number {
  const m = stationId.match(/(\d+)$/);
  return m ? parseInt(m[1], 10) - 1 : 0;
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
