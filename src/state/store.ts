// 应用状态 store：集中处理参数变更 → 未锁站重生成 → 覆盖重算的确定性流水线
import { computeCoverage } from '../core/coverage';
import { buildGrid, type BuiltGrid } from '../core/grid';
import { generateMission } from '../core/mission';
import { placeStations } from '../core/placement';
import { runTrials } from '../core/trials';
import { DEFAULT_ZONES } from '../core/zones';
import type {
  CandidateZone,
  CoverageResult,
  LayoutParams,
  MissionSpec,
  Snapshot,
  Station,
  TrialRow,
} from '../core/types';

export const DEFAULT_PARAMS: LayoutParams = {
  seed: 20260601,
  stationCount: 12,
  minSpacingKm: 800,
  maxSpacingKm: 1300,
  apertureM: 7,
  band: 'S',
  zoneIds: DEFAULT_ZONES.map((z) => z.id),
  gridStepDeg: 2.5,
};

export interface AppState {
  params: LayoutParams;
  zones: CandidateZone[];
  mission: MissionSpec;
  grid: BuiltGrid;
  stations: Station[];
  coverage: CoverageResult;
  trials: TrialRow[];
  snapshots: Snapshot[];
  selectedGapId: string | null;
}

type Listener = (state: AppState, reason: string) => void;

class Store {
  private state!: AppState;
  private listeners = new Set<Listener>();
  private seq = 0;

  constructor() {
    const zones = [...DEFAULT_ZONES];
    const params = { ...DEFAULT_PARAMS };
    const mission = generateMission(params.seed);
    const grid = buildGrid(this.activeZones(params, zones), params.gridStepDeg);
    const stations = placeStations(params, zones, []);
    const coverage = computeCoverage(grid, stations, mission);
    this.state = {
      params,
      zones,
      mission,
      grid,
      stations,
      coverage,
      trials: [],
      snapshots: [],
      selectedGapId: null,
    };
  }

  get(): AppState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(reason: string): void {
    for (const fn of this.listeners) fn(this.state, reason);
  }

  private activeZones(params: LayoutParams, zones: CandidateZone[]): CandidateZone[] {
    const z = zones.filter((x) => params.zoneIds.includes(x.id));
    return z.length > 0 ? z : zones;
  }

  /**
   * 通用参数变更。锁定站原样保留；网格相关参数变更时重建网格。
   */
  updateParams(patch: Partial<LayoutParams>, reason = 'params'): void {
    const prev = this.state;
    const locked = prev.stations.filter((s) => s.locked);
    const nextParams: LayoutParams = { ...prev.params, ...patch };

    // 站数不得低于锁定站数量
    if (nextParams.stationCount < locked.length) {
      nextParams.stationCount = locked.length;
    }
    if (nextParams.minSpacingKm >= nextParams.maxSpacingKm) {
      nextParams.maxSpacingKm = nextParams.minSpacingKm + 200;
    }

    const gridChanged =
      patch.gridStepDeg !== undefined || patch.zoneIds !== undefined;
    const grid = gridChanged
      ? buildGrid(this.activeZones(nextParams, prev.zones), nextParams.gridStepDeg)
      : prev.grid;

    const stations = placeStations(nextParams, prev.zones, locked);
    const coverage = computeCoverage(grid, stations, prev.mission);

    this.state = {
      ...prev,
      params: nextParams,
      grid,
      stations,
      coverage,
      selectedGapId:
        coverage.gaps.some((g) => g.id === prev.selectedGapId)
          ? prev.selectedGapId
          : null,
    };
    this.emit(reason);
  }

  /** 滑杆专用：站间距变更，未锁站重排、锁站不动 */
  setSpacing(minSpacingKm: number, maxSpacingKm?: number): void {
    this.updateParams(
      { minSpacingKm, maxSpacingKm: maxSpacingKm ?? this.state.params.maxSpacingKm },
      'spacing',
    );
  }

  /** 球面拖动站址：落位即锁定 */
  moveStation(id: string, lat: number, lon: number): void {
    const prev = this.state;
    const stations = prev.stations.map((s) =>
      s.id === id ? { ...s, lat: round6(lat), lon: round6(lon), locked: true } : s,
    );
    const coverage = computeCoverage(prev.grid, stations, prev.mission);
    this.state = { ...prev, stations, coverage };
    this.emit('move');
  }

  toggleLock(id: string): void {
    const prev = this.state;
    const stations = prev.stations.map((s) =>
      s.id === id ? { ...s, locked: !s.locked } : s,
    );
    this.state = { ...prev, stations };
    this.emit('lock');
  }

  selectGap(id: string | null): void {
    if (this.state.selectedGapId === id) return;
    this.state = { ...this.state, selectedGapId: id };
    this.emit('select-gap');
  }

  /** 批量试算 */
  runTrials(): TrialRow[] {
    const rows = runTrials(this.state.params, this.state.zones, this.state.mission);
    this.state = { ...this.state, trials: rows };
    this.emit('trials');
    return rows;
  }

  /** 保存当前草案快照（用于同种子复现/换种子对比） */
  takeSnapshot(label?: string): Snapshot {
    const s = this.state;
    const snap: Snapshot = {
      id: `SNAP-${++this.seq}`,
      label: label ?? `种子 ${s.params.seed} · ${s.params.stationCount}站`,
      createdAt: Date.now(),
      seed: s.params.seed,
      params: structuredClone(s.params),
      stations: structuredClone(s.stations),
      summary: {
        coverageRatio: Math.round(s.coverage.coverageRatio * 1e4) / 1e4,
        maxGapSec: s.coverage.maxGapSec,
        gapCount: s.coverage.gaps.length,
      },
    };
    this.state = { ...this.state, snapshots: [snap, ...s.snapshots] };
    this.emit('snapshot');
    return snap;
  }

  /** 恢复快照：完整还原参数与站址（含锁定态） */
  restoreSnapshot(id: string): void {
    const snap = this.state.snapshots.find((x) => x.id === id);
    if (!snap) return;
    const prev = this.state;
    const params = structuredClone(snap.params);
    const grid = buildGrid(this.activeZones(params, prev.zones), params.gridStepDeg);
    const stations = structuredClone(snap.stations);
    const coverage = computeCoverage(grid, stations, prev.mission);
    this.state = {
      ...prev,
      params,
      grid,
      stations,
      coverage,
      selectedGapId: null,
    };
    this.emit('restore');
  }

  deleteSnapshot(id: string): void {
    this.state = {
      ...this.state,
      snapshots: this.state.snapshots.filter((x) => x.id !== id),
    };
    this.emit('snapshot');
  }
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

export const store = new Store();
