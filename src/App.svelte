<script>
  import { onMount } from 'svelte';
  import { dataset, viewMode } from './lib/stores.js';
  import { generateDemo } from './lib/data/demoData.js';
  import Toolbar from './lib/components/Toolbar.svelte';
  import Map2D from './lib/components/Map2D.svelte';
  import Terrain3D from './lib/components/Terrain3D.svelte';
  import DetailPanel from './lib/components/DetailPanel.svelte';
  import SummaryBar from './lib/components/SummaryBar.svelte';

  // 启动即加载演示数据,整片坡面铺开
  onMount(() => {
    dataset.set(generateDemo());
  });
</script>

<div class="app">
  <Toolbar />
  <div class="main">
    <div class="view">
      {#if $dataset}
        {#if $viewMode === '3d'}
          <Terrain3D />
        {:else}
          <Map2D />
        {/if}
      {:else}
        <div class="empty">正在生成演示数据…</div>
      {/if}
    </div>
    <div class="side">
      <DetailPanel />
    </div>
  </div>
  <SummaryBar />
</div>

<style>
  :global(html, body, #app) { height: 100%; margin: 0; font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif; }
  .app { display: flex; flex-direction: column; height: 100%; }
  .main { flex: 1; display: flex; min-height: 0; }
  .view { flex: 1; position: relative; min-width: 0; }
  .side { width: 300px; border-left: 1px solid #ddd; background: #fafafa; }
  .empty { display: flex; align-items: center; justify-content: center; height: 100%; color: #999; }
</style>
