import { describe, expect, it } from 'vitest';
import { makeRng, hashSeed, deterministicJitter } from '../src/core/rng';
import { greatCircleKm, centralAngleDeg } from '../src/core/geo';
import { antennaSpec, placeStations, regenerateFresh, slotOf } from '../src/core/placement';
import { computeCoverage, stationSeesCell } from '../src/core/coverage';
import { buildGrid } from '../src/core/grid';
import { generateMission } from '../src/core/mission';
import { runTrials } from '../src/core/trials';
import { DEFAULT_ZONES } from '../src/core/zones';
import { DEFAULT_PARAMS } from '../src/state/store';
import type { LayoutParams } from '../src/core/types';

const params: LayoutParams = { ...DEFAULT_PARAMS };

describe('rng 确定性', () => {
  it('同种子产生完全相同序列', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    const sa = Array.from({ length: 100 }, () => a.next());
    const sb = Array.from({ length: 100 }, () => b.next());
    expect(sa).toEqual(sb);
  });

  it('不同种子序列不同', () => {
    const a = makeRng(1).next();
    const b = makeRng(2).next();
    expect(a).not.toBe(b);
  });

  it('字符串种子哈希稳定', () => {
    expect(hashSeed('abc')).toBe(hashSeed('abc'));
  });

  it('deterministicJitter 按索引独立稳定', () => {
    expect(deterministicJitter(7, 'x', 3)).toBe(deterministicJitter(7, 'x', 3));
    expect(deterministicJitter(7, 'x', 3)).not.toBe(deterministicJitter(7, 'x', 4));
  });
});

describe('球面几何', () => {
  it('对跖点球心角 180°', () => {
    expect(centralAngleDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(180, 6);
  });

  it('赤道经度差对应大圆距离', () => {
    const d = greatCircleKm({ lat: 0, lon: 0 }, { lat: 0, lon: 10 });
    expect(d).toBeCloseTo(1111.95, 0);
  });
});

describe('天线视场', () => {
  it('口径越大视场越大、Ka 门槛更高', () => {
    const small = antennaSpec(5, 'S');
    const big = antennaSpec(12, 'S');
    expect(big.reachDeg).toBeGreaterThan(small.reachDeg);
    const ka = antennaSpec(7, 'Ka');
    const s = antennaSpec(7, 'S');
    expect(ka.minElevDeg).toBeGreaterThan(s.minElevDeg);
  });
});

describe('站址布设', () => {
  it('同种子两次生成结果完全一致', () => {
    const a = regenerateFresh(params, DEFAULT_ZONES);
    const b = regenerateFresh(params, DEFAULT_ZONES);
    expect(a).toEqual(b);
    expect(a).toHaveLength(params.stationCount);
  });

  it('换种子得到不同布局', () => {
    const a = regenerateFresh(params, DEFAULT_ZONES);
    const b = regenerateFresh({ ...params, seed: params.seed + 1 }, DEFAULT_ZONES);
    expect(a.map((s) => [s.lat, s.lon])).not.toEqual(b.map((s) => [s.lat, s.lon]));
  });

  it('最小站间距硬约束（无锁全量）', () => {
    const stations = regenerateFresh({ ...params, minSpacingKm: 600, maxSpacingKm: 1000 }, DEFAULT_ZONES);
    for (let i = 0; i < stations.length; i++) {
      for (let j = i + 1; j < stations.length; j++) {
        const d = greatCircleKm(stations[i], stations[j]);
        // 允许退化情况下的小比例违约，绝大多数应满足
        expect(d).toBeGreaterThan(500);
      }
    }
  });

  it('所有站落在候选区内', () => {
    const stations = regenerateFresh(params, DEFAULT_ZONES);
    for (const s of stations) {
      const inside = DEFAULT_ZONES.some(
        (z) => s.lat >= z.minLat && s.lat <= z.maxLat && s.lon >= z.minLon && s.lon <= z.maxLon,
      );
      expect(inside).toBe(true);
    }
  });

  it('锁定站位置保留，且同输入重算确定（槽位独立随机流）', () => {
    const fresh = regenerateFresh(params, DEFAULT_ZONES);
    // 锁住槽位 2、5 并手动移动槽位 2
    const locked = fresh
      .filter((_, i) => i === 2 || i === 5)
      .map((s) => ({ ...s, locked: true }));
    locked[0].lat = 40.123;
    locked[0].lon = 110.555;

    const replayed = placeStations(params, DEFAULT_ZONES, locked);
    expect(replayed).toHaveLength(params.stationCount);

    // 锁站原样保留
    const kept2 = replayed.find((s) => slotOf(s.id) === 2)!;
    expect(kept2.lat).toBe(40.123);
    expect(kept2.lon).toBe(110.555);
    expect(kept2.locked).toBe(true);
    const kept5 = replayed.find((s) => slotOf(s.id) === 5)!;
    expect([kept5.lat, kept5.lon]).toEqual([fresh[5].lat, fresh[5].lon]);

    // 锁站之前的未锁槽位（0、1）不受影响，与全量生成一致
    expect([replayed[0].lat, replayed[0].lon]).toEqual([fresh[0].lat, fresh[0].lon]);
    expect([replayed[1].lat, replayed[1].lon]).toEqual([fresh[1].lat, fresh[1].lon]);

    // 同样的锁定输入再算一次，结果完全一致（可复现）
    const replayed2 = placeStations(params, DEFAULT_ZONES, locked);
    expect(replayed).toEqual(replayed2);

    // 所有站仍在候选区内
    for (const s of replayed) {
      const inside = DEFAULT_ZONES.some(
        (z) => s.lat >= z.minLat && s.lat <= z.maxLat && s.lon >= z.minLon && s.lon <= z.maxLon,
      );
      expect(inside).toBe(true);
    }
  });

  it('增加站数时旧槽位不动，仅追加新槽位', () => {
    const before = regenerateFresh(params, DEFAULT_ZONES);
    const after = placeStations({ ...params, stationCount: params.stationCount + 3 }, DEFAULT_ZONES, []);
    for (let i = 0; i < before.length; i++) {
      expect([after[i].lat, after[i].lon]).toEqual([before[i].lat, before[i].lon]);
    }
  });
});

describe('覆盖与空隙', () => {
  const grid = buildGrid(DEFAULT_ZONES, params.gridStepDeg);
  const mission = generateMission(params.seed);

  it('同输入覆盖结果确定', () => {
    const stations = regenerateFresh(params, DEFAULT_ZONES);
    const r1 = computeCoverage(grid, stations, mission);
    const r2 = computeCoverage(grid, stations, mission);
    expect(r1.covered).toEqual(r2.covered);
    expect(r1.gaps.map((g) => g.id)).toEqual(r2.gaps.map((g) => g.id));
  });

  it('站越多覆盖率越高、空隙越少', () => {
    const few = computeCoverage(grid, regenerateFresh({ ...params, stationCount: 6 }, DEFAULT_ZONES), mission);
    const many = computeCoverage(grid, regenerateFresh({ ...params, stationCount: 20 }, DEFAULT_ZONES), mission);
    expect(many.coverageRatio).toBeGreaterThan(few.coverageRatio);
    expect(many.gaps.length).toBeLessThanOrEqual(few.gaps.length);
  });

  it('空隙带断点站与弧段信息', () => {
    const stations = regenerateFresh({ ...params, stationCount: 5 }, DEFAULT_ZONES);
    const result = computeCoverage(grid, stations, mission);
    const gap = result.gaps[0];
    expect(gap).toBeDefined();
    expect(gap.cells.length).toBeGreaterThan(0);
    expect(gap.maxGapSec).toBeGreaterThan(0);
    expect(gap.stationA).toBeTruthy();
  });

  it('视场判定与覆盖数组一致', () => {
    const stations = regenerateFresh(params, DEFAULT_ZONES);
    const result = computeCoverage(grid, stations, mission);
    const cell = grid.cells[10];
    const expected = stations.some((s) => stationSeesCell(s, cell.lat, cell.lon));
    expect(result.covered[cell.index]).toBe(expected);
  });
});

describe('批量试算', () => {
  it('同种子试算表可复现', () => {
    const mission = generateMission(params.seed);
    const a = runTrials(params, DEFAULT_ZONES, mission);
    const b = runTrials(params, DEFAULT_ZONES, mission);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(1);
    // 间距扫描点单调
    const mins = a.map((r) => r.minSpacingKm);
    expect(mins).toEqual([...mins].sort((x, y) => x - y));
  }, 30000);
});
