// 批量试算：扫描不同站间距区间，输出覆盖率/空隙对比表
import { computeCoverage } from './coverage';
import { buildGrid } from './grid';
import { placeStations } from './placement';
import type {
  CandidateZone,
  LayoutParams,
  MissionSpec,
  TrialRow,
} from './types';

export interface TrialConfig {
  /** 最小站间距扫描点（公里） */
  spacingPoints: number[];
  /** 每个最小间距对应的上限系数 */
  maxFactor: number;
}

export const DEFAULT_TRIAL: TrialConfig = {
  spacingPoints: [400, 600, 800, 1000, 1200, 1500, 1800],
  maxFactor: 1.6,
};

/**
 * 批量试算。每点独立全量重撒（不携带锁定，保证横向可比），
 * 同种子同参数结果完全一致。
 */
export function runTrials(
  base: LayoutParams,
  zones: CandidateZone[],
  mission: MissionSpec,
  config: TrialConfig = DEFAULT_TRIAL,
): TrialRow[] {
  const grid = buildGrid(
    zones.filter((z) => base.zoneIds.includes(z.id)),
    base.gridStepDeg,
  );

  return config.spacingPoints.map((minSpacingKm) => {
    const params: LayoutParams = {
      ...base,
      minSpacingKm,
      maxSpacingKm: Math.round(minSpacingKm * config.maxFactor),
    };
    const stations = placeStations(params, zones, []);
    const result = computeCoverage(grid, stations, mission);
    return {
      minSpacingKm,
      maxSpacingKm: params.maxSpacingKm,
      stationCount: stations.length,
      coverageRatio: Math.round(result.coverageRatio * 1e4) / 1e4,
      maxGapSec: result.maxGapSec,
      gapCount: result.gaps.length,
      largestGapKm2: result.gaps[0]?.areaKm2 ?? 0,
    };
  });
}
