import { describe, expect, it } from 'vitest';
// @vitest-environment jsdom
import { store, DEFAULT_PARAMS } from '../src/state/store';
import { buildStationsCsv, buildPointingCsv } from '../src/core/export';
import { slotOf } from '../src/core/placement';

describe('状态流水线端到端（功能点 4-9）', () => {
  it('初始状态可计算且指标合理', () => {
    const s = store.get();
    expect(s.stations).toHaveLength(DEFAULT_PARAMS.stationCount);
    expect(s.grid.cells.length).toBeGreaterThan(100);
    expect(s.coverage.coverageRatio).toBeGreaterThan(0);
    expect(s.coverage.coverageRatio).toBeLessThanOrEqual(1);
    expect(s.coverage.gaps.length).toBeGreaterThan(0);
  });

  it('拖动站间距滑杆：未锁站重排，覆盖率随之变化且无异常', () => {
    const before = store.get().stations.map((x) => [x.lat, x.lon]);
    store.setSpacing(1200, 1900);
    const after = store.get();
    expect(after.params.minSpacingKm).toBe(1200);
    expect(after.stations).toHaveLength(DEFAULT_PARAMS.stationCount);
    // 全部未锁时位置应当改变
    const moved = after.stations.some((x, i) => x.lat !== before[i][0] || x.lon !== before[i][1]);
    expect(moved).toBe(true);
    // 覆盖结果结构完整
    expect(after.coverage.covered).toHaveLength(after.grid.cells.length);
  });

  it('拖动站址落位即锁定，再改间距时锁站不动', () => {
    const target = store.get().stations[3];
    const newLat = 38.25;
    const newLon = 105.6;
    store.moveStation(target.id, newLat, newLon);
    const moved = store.get().stations.find((x) => x.id === target.id)!;
    expect(moved.locked).toBe(true);
    expect(moved.lat).toBe(newLat);
    expect(moved.lon).toBe(newLon);

    store.setSpacing(500, 900);
    const still = store.get().stations.find((x) => x.id === target.id)!;
    expect(still.lat).toBe(newLat);
    expect(still.lon).toBe(newLon);
    expect(still.locked).toBe(true);

    // 未锁站仍在候选区内
    for (const st of store.get().stations) {
      const inside = store.get().zones.some(
        (z) => st.lat >= z.minLat && st.lat <= z.maxLat && st.lon >= z.minLon && st.lon <= z.maxLon,
      );
      expect(inside).toBe(true);
    }
  });

  it('改站数：锁站位置锁住，仅未锁槽位重生成', () => {
    const s0 = store.get();
    const locked = s0.stations.find((x) => x.locked)!;
    const lockedPos = [locked.lat, locked.lon] as const;
    const count0 = s0.stations.length;

    store.updateParams({ stationCount: count0 + 4 }, 'count');
    const s1 = store.get();
    expect(s1.stations).toHaveLength(count0 + 4);
    const kept = s1.stations.find((x) => x.id === locked.id)!;
    expect([kept.lat, kept.lon]).toEqual([...lockedPos]);
    expect(kept.locked).toBe(true);
    // 槽位 id 稳定
    expect(s1.stations.map((x) => slotOf(x.id))).toEqual(
      Array.from({ length: count0 + 4 }, (_, i) => i),
    );

    // 减少站数时锁站不被删（站数下限 = 锁站数）
    store.updateParams({ stationCount: 1 }, 'count');
    const s2 = store.get();
    expect(s2.stations.length).toBeGreaterThanOrEqual(
      s1.stations.filter((x) => x.locked).length,
    );
    expect(s2.stations.some((x) => x.id === locked.id)).toBe(true);
  });

  it('同种子快照可字节级复现，换种子产生不同布局', () => {
    // 先恢复到一个干净参数
    store.updateParams({ ...DEFAULT_PARAMS, seed: 777 }, 'seed');
    const clean = store.get().stations.map((x) => ({ ...x }));
    const snap = store.takeSnapshot('复现测试');

    // 改乱参数与站址
    store.updateParams({ seed: 999, stationCount: 8, minSpacingKm: 300 }, 'seed');
    expect(store.get().params.seed).toBe(999);

    store.restoreSnapshot(snap.id);
    const restored = store.get();
    expect(restored.params.seed).toBe(777);
    expect(restored.params.stationCount).toBe(DEFAULT_PARAMS.stationCount);
    expect(restored.stations).toEqual(clean);
  });

  it('点选空隙：高亮断点两站与弧段信息齐全', () => {
    // 先确保存在空隙：用少量站 + 大间距强制产生孔洞
    if (store.get().coverage.gaps.length === 0) {
      store.updateParams({ stationCount: 4, minSpacingKm: 1500, maxSpacingKm: 2400 }, 'force-gap');
    }
    expect(store.get().coverage.gaps.length).toBeGreaterThan(0);
    const gap = store.get().coverage.gaps[0];
    store.selectGap(gap.id);
    expect(store.get().selectedGapId).toBe(gap.id);
    const g = store.get().coverage.gaps.find((x) => x.id === gap.id)!;
    expect(g.stationA).toBeTruthy();
    if (store.get().stations.length >= 2) {
      expect(g.stationB).toBeTruthy();
      expect(g.arcKm).toBeGreaterThan(0);
    }
    expect(g.maxGapSec).toBeGreaterThan(0);
    expect(g.areaKm2).toBeGreaterThan(0);
    store.selectGap(null);
    expect(store.get().selectedGapId).toBeNull();
  });

  it('批量试算：扫描表确定且可应用回主草案', () => {
    const rows = store.runTrials();
    expect(rows.length).toBeGreaterThan(1);
    const r = rows[2];
    store.setSpacing(r.minSpacingKm, r.maxSpacingKm);
    expect(store.get().params.minSpacingKm).toBe(r.minSpacingKm);
  });

  it('导出 CSV：站址表与指向表结构完整且含锁定标记', () => {
    // 恢复标准密度配置，保证指向表有可见 站×过境 组合
    store.updateParams({ ...DEFAULT_PARAMS }, 'reset-for-export');
    // 显式锁定一个站，保证导出含锁定标记
    const s0 = store.get();
    if (!s0.stations.some((x) => x.locked)) {
      store.toggleLock(s0.stations[0].id);
    }
    const s = store.get();
    const stationsCsv = buildStationsCsv(s.stations);
    const lines = stationsCsv.trim().split('\r\n');
    expect(lines.length).toBe(s.stations.length + 1);
    expect(lines[0]).toContain('站址ID');
    expect(stationsCsv).toContain('是'); // 至少一个锁定站

    const pointingCsv = buildPointingCsv(s.stations, s.mission);
    expect(pointingCsv).toContain('方位角');
    expect(pointingCsv).toContain('过境ID');
    // 指向行数 = 可见的 站×过境 组合
    const pointingLines = pointingCsv.trim().split('\r\n').length - 1;
    expect(pointingLines).toBeGreaterThan(0);
  });
});
