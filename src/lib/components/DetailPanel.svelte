<script>
  import { onMount, onDestroy } from 'svelte';
  import * as echarts from 'echarts';
  import { dataset, selectedPlotId, thresholds, viewMode } from '../stores.js';
  import { sampleProfile } from '../data/geometry.js';
  import { mu } from '../options/mapOptions.js';

  let profileEl;
  let profileChart = null;

  $: ds = $dataset;
  $: plot = ds && $selectedPlotId ? ds.plots.find((p) => p.id === $selectedPlotId) : null;
  $: flags = plot ? {
    narrow: plot.width < $thresholds.minWidth,
    bund: plot.bundHeight > $thresholds.maxBund
  } : null;
  $: outlet = ds && plot?.outletId ? ds.outlets.find((o) => o.id === plot.outletId) : null;
  $: channel = ds && outlet ? ds.channels.find((c) => c.id === outlet.channelId) : null;
  $: unconnected = ds && $viewMode === 'channel' ? ds.plots.filter((p) => p.outletId == null) : [];

  // 剖面:沿田块长轴方向采样 DEM
  $: if (profileChart && plot && ds) {
    const half = plot.length / 2;
    const dx = Math.cos(plot.angle) * half, dy = Math.sin(plot.angle) * half;
    const p0 = [plot.centroid[0] - dx, plot.centroid[1] - dy];
    const p1 = [plot.centroid[0] + dx, plot.centroid[1] + dy];
    const prof = sampleProfile(ds.dem, p0, p1, 60);
    profileChart.setOption({
      grid: { left: 42, right: 10, top: 24, bottom: 20 },
      title: { text: '纵剖面(沿长轴)', textStyle: { fontSize: 12 }, left: 4, top: 0 },
      xAxis: { type: 'category', data: prof.map((s) => s.d), name: 'm', axisLabel: { fontSize: 9 } },
      yAxis: { type: 'value', name: '高程m', scale: true, axisLabel: { fontSize: 9 } },
      series: [
        { type: 'line', data: prof.map((s) => s.z), smooth: true, symbol: 'none',
          areaStyle: { opacity: 0.25 }, lineStyle: { color: '#8b6f47' }, name: '原地面' },
        { type: 'line', data: prof.map(() => plot.elevation), symbol: 'none',
          lineStyle: { color: '#2e86c1', type: 'dashed' }, name: '设计田面' }
      ]
    });
  }

  onMount(() => {
    profileChart = echarts.init(profileEl);
    return () => {};
  });
  onDestroy(() => profileChart?.dispose());
</script>

<div class="panel">
  {#if $viewMode === 'channel'}
    <h3>未接放水口田块({unconnected.length})</h3>
    <div class="list">
      {#each unconnected.slice(0, 300) as p}
        <button class="row" on:click={() => selectedPlotId.set(p.id)}>
          <span>{p.name}</span><span class="dim">{mu(p.area)}亩</span>
        </button>
      {/each}
      {#if unconnected.length > 300}
        <div class="dim pad">…共 {unconnected.length} 块,仅列前 300</div>
      {/if}
    </div>
  {:else if plot}
    <h3>田块 {plot.name}</h3>
    <table>
      <tr><td>面积</td><td>{mu(plot.area)} 亩({plot.area.toFixed(0)}㎡)</td></tr>
      <tr class:bad={flags.narrow}><td>田面宽度</td><td>{plot.width.toFixed(1)} m {flags.narrow ? '⚠ 不达标' : ''}</td></tr>
      <tr class:bad={flags.bund}><td>坎高</td><td>{plot.bundHeight.toFixed(2)} m {flags.bund ? '⚠ 超限' : ''}</td></tr>
      <tr><td>田面高程</td><td>{plot.elevation.toFixed(1)} m</td></tr>
      <tr><td>挖方</td><td>{plot.cut.toFixed(0)} m³</td></tr>
      <tr><td>填方</td><td>{plot.fill.toFixed(0)} m³</td></tr>
      <tr><td>放水口</td><td>{outlet ? `${outlet.id}(${channel?.name ?? '?'})` : '未接'}</td></tr>
    </table>
    <div class="profile" bind:this={profileEl}></div>
    <div class="cf">
      <span>挖方 {plot.cut.toFixed(0)}m³</span>
      <div class="bar"><i style="width:{(plot.cut / (plot.cut + plot.fill + 1e-6)) * 100}%"></i></div>
      <span>填方 {plot.fill.toFixed(0)}m³</span>
    </div>
  {:else}
    <h3>田块详情</h3>
    <p class="dim">点击地图中的田块查看剖面、挖填方与供水路径。</p>
  {/if}
</div>

<style>
  .panel { height: 100%; overflow-y: auto; padding: 10px 12px; font-size: 13px; box-sizing: border-box; }
  h3 { margin: 4px 0 10px; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 4px 6px; border-bottom: 1px solid #e5e5e5; }
  td:first-child { color: #777; width: 40%; }
  tr.bad td { color: #c0392b; font-weight: 600; }
  .profile { width: 100%; height: 180px; margin-top: 8px; }
  .cf { display: flex; align-items: center; gap: 6px; font-size: 11px; color: #666; margin-top: 6px; }
  .cf .bar { flex: 1; height: 8px; background: #aed6f1; border-radius: 4px; overflow: hidden; }
  .cf .bar i { display: block; height: 100%; background: #b9770e; }
  .list { display: flex; flex-direction: column; }
  .row {
    display: flex; justify-content: space-between; padding: 5px 8px; border: none;
    background: none; border-bottom: 1px solid #eee; cursor: pointer; font-size: 13px; text-align: left;
  }
  .row:hover { background: #fdf2e0; }
  .dim { color: #999; }
  .pad { padding: 6px 8px; }
</style>
