// 全站共享类型定义

/** 地理坐标（度） */
export interface LatLon {
  lat: number; // -90 ~ 90
  lon: number; // -180 ~ 180
}

/** 三维单位向量 */
export type Vec3 = [number, number, number];

/** 候选区（经纬度包围盒 + 名称） */
export interface CandidateZone {
  id: string;
  name: string;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/** 频段要求 */
export type Band = 'S' | 'X' | 'Ka';

/** 单圈过境（任务输入） */
export interface SatellitePass {
  id: string;
  /** 升交时刻（秒，自任务起点） */
  rise: number;
  /** 落交时刻（秒） */
  set: number;
  /** 过境期间星下点轨迹（等间隔采样，度） */
  track: LatLon[];
  band: Band;
  /** 轨道/任务标识 */
  orbit: string;
}

/** 任务定义：轨道过境与测控需求 */
export interface MissionSpec {
  name: string;
  /** 任务总时长（秒） */
  duration: number;
  passes: SatellitePass[];
  /** 各频段最低载噪比需求（仅作展示与指向表标注） */
  bandRequirements: Record<Band, string>;
}

/** 站址 */
export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** 天线口径（米），决定最小仰角与视场半径 */
  aperture: number;
  band: Band;
  /** 手调锁定：重生成时位置保留不动 */
  locked: boolean;
  /** 视场覆盖角半径（度，球心角），由口径与频段推导 */
  reachDeg: number;
  /** 最低工作仰角（度） */
  minElevDeg: number;
}

/** 覆盖网格上的一个格点 */
export interface GridCell {
  index: number;
  lat: number;
  lon: number;
  normal: Vec3;
  /** 是否落在任一启用候选区内 */
  inZone: boolean;
}

/** 覆盖试算结果中的单个空隙（连通孔洞） */
export interface CoverageGap {
  id: string;
  cells: number[];
  centerLat: number;
  centerLon: number;
  /** 孔洞面积（平方公里，按球冠近似） */
  areaKm2: number;
  /** 孔洞内最长无覆盖时长（秒） */
  maxGapSec: number;
  /** 孔洞内平均无覆盖时长（秒） */
  meanGapSec: number;
  /** 造成该断点的相邻两站 id（可能为 null：站点不足） */
  stationA: string | null;
  stationB: string | null;
  /** 两站之间对应弧段的大圆距离（公里） */
  arcKm: number | null;
}

/** 一次完整覆盖试算结果 */
export interface CoverageResult {
  /** 每个格点是否被至少一个站的视场覆盖 */
  covered: boolean[];
  /** 每个格点的无覆盖总时长（秒） */
  uncoveredSec: number[];
  gaps: CoverageGap[];
  /** 覆盖率（被覆盖格点数 / 候选区内格点数） */
  coverageRatio: number;
  /** 候选区内最大单点无覆盖时长（秒） */
  maxGapSec: number;
  /** 总覆盖时长占比（按时长加权） */
  timeCoverage: number;
}

/** 布局草案的全部可调参数 */
export interface LayoutParams {
  seed: number;
  stationCount: number;
  /** 站间距下限（公里，硬约束） */
  minSpacingKm: number;
  /** 站间距上限（公里，软目标） */
  maxSpacingKm: number;
  apertureM: number;
  band: Band;
  /** 启用的候选区 id 列表 */
  zoneIds: string[];
  /** 网格分辨率（度） */
  gridStepDeg: number;
}

/** 批量试算的一行结果 */
export interface TrialRow {
  minSpacingKm: number;
  maxSpacingKm: number;
  stationCount: number;
  coverageRatio: number;
  maxGapSec: number;
  gapCount: number;
  largestGapKm2: number;
}

/** 种子快照，用于同种子复现与换种子对比 */
export interface Snapshot {
  id: string;
  label: string;
  createdAt: number;
  seed: number;
  params: LayoutParams;
  stations: Station[];
  summary: {
    coverageRatio: number;
    maxGapSec: number;
    gapCount: number;
  };
}

/** 站址指向参数表行（导出用） */
export interface PointingRow {
  stationId: string;
  name: string;
  lat: number;
  lon: number;
  locked: string;
  apertureM: number;
  band: Band;
  reachDeg: number;
  minElevDeg: number;
  passId: string;
  orbit: string;
  /** 波束方位角（度，自正北顺时针） */
  azimuthDeg: number;
  /** 波束仰角（度） */
  elevationDeg: number;
  /** 指向时刻（任务秒） */
  atSec: number;
}
