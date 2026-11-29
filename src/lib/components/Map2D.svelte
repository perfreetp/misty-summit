<script>
  import { onMount, onDestroy } from 'svelte';
  import * as echarts from 'echarts';
  import { dataset, plotFlags, selectedPlotId, selection, boxSelectMode, viewMode } from '../stores.js';
  import { buildMapOption, computeLinkPath } from '../options/mapOptions.js';

  let el;
  let chart = null;
  let showLabels = false;
  let registeredKey = null;

  // 框选覆盖层状态
  let boxStart = null;
  let boxNow = null;

  $: ds = $dataset;
  $: channelMode = $viewMode === 'channel';
  // 显式把所有渲染依赖列进响应式语句,任一变化都触发重绘
  $: if (chart && ds) {
    render($plotFlags, $selectedPlotId, $selection, $boxSelectMode, channelMode, showLabels);
  }

  function toGeoJSON(ds) {
    return {
      type: 'FeatureCollection',
      features: ds.plots.map((p) => ({
        type: 'Feature',
        properties: { name: p.name },
        geometry: { type: 'Polygon', coordinates: [p.ring] }
      }))
    };
  }

  function render(flags, selId, sel, boxMode, chanMode, labels) {
    if (registeredKey !== ds) {
      echarts.registerMap('slope', toGeoJSON(ds));
      registeredKey = ds;
    }
    const linkPath = selId ? computeLinkPath(ds, selId) : null;
    const option = buildMapOption(ds, flags, {
      selectedId: selId,
      selection: sel,
      showLabels: labels,
      channelMode: chanMode,
      linkPath,
      roam: !boxMode
    });
    chart.setOption(option, { notMerge: false, lazyUpdate: true });
  }

  function onGeoRoam() {
    if (!chart) return;
    const opt = chart.getOption();
    const zoom = opt?.geo?.[0]?.zoom ?? 1;
    const want = zoom > 3.5;
    if (want !== showLabels) showLabels = want; // 赋值即触发上面的响应式重绘
  }

  function onClick(params) {
    if ($boxSelectMode) return;
    if (params.seriesId === 'plots' && params.data?.plotId) {
      selectedPlotId.set(params.data.plotId);
    } else if (params.seriesId === 'outlets' && params.data?.plotId) {
      selectedPlotId.set(params.data.plotId);
    }
  }

  // ---- 框选(自绘矩形,避免 brush 与 roam 冲突)----
  function pxToGeo(px, py) {
    const rect = el.getBoundingClientRect();
    return chart.convertFromPixel({ geoIndex: 0 }, [px - rect.left, py - rect.top]);
  }

  function onMouseDown(e) {
    if (!$boxSelectMode || !chart) return;
    boxStart = [e.clientX, e.clientY];
    boxNow = boxStart;
    e.preventDefault();
  }
  function onMouseMove(e) {
    if (!boxStart) return;
    boxNow = [e.clientX, e.clientY];
  }
  function onMouseUp(e) {
    if (!boxStart) return;
    boxNow = [e.clientX, e.clientY];
    const [x0, y0] = pxToGeo(boxStart[0], boxStart[1]);
    const [x1, y1] = pxToGeo(boxNow[0], boxNow[1]);
    const [xa, xb] = x0 < x1 ? [x0, x1] : [x1, x0];
    const [ya, yb] = y0 < y1 ? [y0, y1] : [y1, y0];
    const sel = new Set();
    for (const p of ds.plots) {
      const [cx, cy] = p.centroid;
      if (cx >= xa && cx <= xb && cy >= ya && cy <= yb) sel.add(p.id);
    }
    selection.set(sel);
    boxStart = null;
    boxNow = null;
  }

  $: boxRect = boxStart && boxNow ? {
    left: Math.min(boxStart[0], boxNow[0]),
    top: Math.min(boxStart[1], boxNow[1]),
    width: Math.abs(boxNow[0] - boxStart[0]),
    height: Math.abs(boxNow[1] - boxStart[1])
  } : null;

  onMount(() => {
    chart = echarts.init(el, null, { renderer: 'canvas', devicePixelRatio: window.devicePixelRatio || 1 });
    chart.on('georoam', onGeoRoam);
    chart.on('click', onClick);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    const ro = new ResizeObserver(() => chart && chart.resize());
    ro.observe(el);
    return () => ro.disconnect();
  });

  onDestroy(() => {
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    chart?.dispose();
  });
</script>

<div class="map-wrap" class:boxmode={$boxSelectMode}>
  <div class="map" bind:this={el} on:mousedown={onMouseDown}></div>
  {#if boxRect}
    <div class="box-rect" style="left:{boxRect.left}px;top:{boxRect.top}px;width:{boxRect.width}px;height:{boxRect.height}px"></div>
  {/if}
  {#if $boxSelectMode}
    <div class="hint">框选模式:拖出矩形选中田块(Esc 退出)</div>
  {/if}
</div>

<style>
  .map-wrap { position: relative; width: 100%; height: 100%; }
  .map { width: 100%; height: 100%; }
  .boxmode .map { cursor: crosshair; }
  .box-rect {
    position: fixed; border: 1.5px dashed #2e86c1; background: rgba(46,134,193,0.12);
    pointer-events: none; z-index: 10;
  }
  .hint {
    position: absolute; top: 8px; left: 50%; transform: translateX(-50%);
    background: rgba(0,0,0,0.65); color: #fff; font-size: 12px;
    padding: 4px 12px; border-radius: 4px; pointer-events: none;
  }
</style>
