<script>
  import { dataset, thresholds, viewMode, boxSelectMode, zExaggeration, selection, selectedPlotId } from '../stores.js';
  import { generateDemo } from '../data/demoData.js';
  import { importGeoJSON } from '../data/geojson.js';

  let plotsFile, channelsFile, outletsFile;
  let pending = { plots: null, channels: null, outlets: null };
  let importError = '';

  function loadDemo() {
    dataset.set(generateDemo());
    selection.set(new Set());
    selectedPlotId.set(null);
    importError = '';
  }

  function readJSON(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => { try { res(JSON.parse(r.result)); } catch (e) { rej(e); } };
      r.onerror = rej;
      r.readAsText(file);
    });
  }

  async function onPick(kind, e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      pending[kind] = await readJSON(f);
      importError = '';
      if (kind === 'plots') await doImport();
    } catch (err) {
      importError = `解析失败:${err.message}`;
    }
    e.target.value = '';
  }

  async function doImport() {
    if (!pending.plots) return;
    try {
      dataset.set(importGeoJSON(pending.plots, pending.channels, pending.outlets));
      selection.set(new Set());
      selectedPlotId.set(null);
    } catch (err) {
      importError = `导入失败:${err.message}`;
    }
  }

  function setMode(m) {
    viewMode.set(m);
    if (m !== '2d') boxSelectMode.set(false);
  }

  function onKey(e) {
    if (e.key === 'Escape') { boxSelectMode.set(false); selection.set(new Set()); }
  }
</script>

<svelte:window on:keydown={onKey} />

<div class="toolbar">
  <span class="title">坡面核查</span>

  <button on:click={loadDemo}>加载演示数据</button>
  <button on:click={() => plotsFile.click()}>导入田块</button>
  <button on:click={() => channelsFile.click()}>导入渠系</button>
  <button on:click={() => outletsFile.click()}>导入放水口</button>
  <input type="file" accept=".json,.geojson" bind:this={plotsFile} on:change={(e) => onPick('plots', e)} hidden />
  <input type="file" accept=".json,.geojson" bind:this={channelsFile} on:change={(e) => onPick('channels', e)} hidden />
  <input type="file" accept=".json,.geojson" bind:this={outletsFile} on:change={(e) => onPick('outlets', e)} hidden />

  <span class="sep"></span>

  <label>田面宽度≥<input type="number" step="0.5" min="0" bind:value={$thresholds.minWidth} />m</label>
  <label>坎高≤<input type="number" step="0.5" min="0" bind:value={$thresholds.maxBund} />m</label>

  <span class="sep"></span>

  <div class="modes">
    <button class:on={$viewMode === '2d'} on:click={() => setMode('2d')}>平面图</button>
    <button class:on={$viewMode === '3d'} on:click={() => setMode('3d')}>坡面侧视</button>
    <button class:on={$viewMode === 'channel'} on:click={() => setMode('channel')}>渠系视图</button>
  </div>

  {#if $viewMode === '2d'}
    <button class:on={$boxSelectMode} on:click={() => boxSelectMode.update((v) => !v)}>
      {$boxSelectMode ? '退出框选' : '框选'}
    </button>
  {/if}
  {#if $viewMode === '3d'}
    <label>高程夸大 <input type="range" min="1" max="8" step="0.5" bind:value={$zExaggeration} /> {$zExaggeration}×</label>
  {/if}

  {#if importError}<span class="err">{importError}</span>{/if}
  {#if $dataset}
    <span class="stat">{$dataset.totals.count} 块田 · {$dataset.channels.length} 条渠 · {$dataset.outlets.length} 个放水口</span>
  {/if}
</div>

<style>
  .toolbar {
    display: flex; align-items: center; gap: 8px; padding: 6px 12px;
    background: #fff; border-bottom: 1px solid #ddd; font-size: 13px; flex-wrap: wrap;
  }
  .title { font-weight: 700; margin-right: 6px; }
  button {
    border: 1px solid #ccc; background: #fff; border-radius: 4px;
    padding: 4px 10px; font-size: 13px; cursor: pointer;
  }
  button:hover { background: #f0f4f8; }
  button.on { background: #2e86c1; border-color: #2e86c1; color: #fff; }
  .modes { display: flex; gap: 4px; }
  label { display: flex; align-items: center; gap: 4px; color: #555; }
  input[type='number'] { width: 52px; padding: 2px 4px; border: 1px solid #ccc; border-radius: 4px; }
  input[type='range'] { width: 90px; }
  .sep { width: 1px; height: 20px; background: #ddd; }
  .err { color: #c0392b; }
  .stat { margin-left: auto; color: #888; font-size: 12px; }
</style>
