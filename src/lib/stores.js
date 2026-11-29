import { writable, derived } from 'svelte/store';

/** 数据集:{ plots, channels, outlets, dem, bounds, totals } */
export const dataset = writable(null);

/** 核查阈值 */
export const thresholds = writable({ minWidth: 6, maxBund: 3 });

/** 视图模式:'2d' | '3d' | 'channel'(渠系视图) */
export const viewMode = writable('2d');

/** 当前选中田块 id */
export const selectedPlotId = writable(null);

/** 框选模式开关 */
export const boxSelectMode = writable(false);

/** 框选结果:Set<plotId> */
export const selection = writable(new Set());

/** 3D 高程夸大系数 */
export const zExaggeration = writable(3);

/** 按阈值给田块分级:ok / narrow(宽度不达标) / bund(坎高超限) / both */
export const plotFlags = derived([dataset, thresholds], ([$ds, $th]) => {
  const map = new Map();
  if (!$ds) return map;
  for (const p of $ds.plots) {
    const narrow = p.width < $th.minWidth;
    const bund = p.bundHeight > $th.maxBund;
    map.set(p.id, { narrow, bund, bad: narrow || bund });
  }
  return map;
});

/** 框选汇总 */
export const selectionSummary = derived([dataset, selection], ([$ds, $sel]) => {
  if (!$ds || !$sel.size) return null;
  let area = 0, cut = 0, fill = 0, count = 0;
  for (const p of $ds.plots) {
    if ($sel.has(p.id)) { count++; area += p.area; cut += p.cut; fill += p.fill; }
  }
  return { count, area, cut, fill };
});
