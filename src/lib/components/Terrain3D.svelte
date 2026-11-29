<script>
  import { onMount, onDestroy } from 'svelte';
  import * as echarts from 'echarts';
  import 'echarts-gl';
  import { dataset, plotFlags, zExaggeration, selectedPlotId } from '../stores.js';
  import { buildTerrainOption } from '../options/terrainOptions.js';

  let el;
  let chart = null;

  $: if (chart && $dataset) {
    chart.setOption(
      buildTerrainOption($dataset, $plotFlags, { zx: $zExaggeration, selectedId: $selectedPlotId }),
      { notMerge: false, lazyUpdate: true }
    );
  }

  onMount(() => {
    chart = echarts.init(el);
    const ro = new ResizeObserver(() => chart && chart.resize());
    ro.observe(el);
    return () => ro.disconnect();
  });

  onDestroy(() => chart?.dispose());
</script>

<div class="terrain" bind:this={el}></div>
<div class="hint">按住拖动旋转视角 · 滚轮缩放 · 高程已夸大 {$zExaggeration}×</div>

<style>
  .terrain { width: 100%; height: 100%; }
  .hint {
    position: absolute; top: 8px; left: 50%; transform: translateX(-50%);
    background: rgba(0,0,0,0.6); color: #fff; font-size: 12px;
    padding: 4px 12px; border-radius: 4px; pointer-events: none;
  }
</style>
