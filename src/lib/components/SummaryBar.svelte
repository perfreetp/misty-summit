<script>
  import { dataset, selection, selectionSummary } from '../stores.js';
  import { mu } from '../options/mapOptions.js';

  $: totals = $dataset?.totals;
  $: sel = $selectionSummary;
  $: pct = (v, t) => (t > 0 ? ((v / t) * 100).toFixed(1) : '0.0');
</script>

{#if totals}
  <div class="bar-wrap">
    <div class="group">
      <span class="label">全坡面</span>
      <span>{totals.count} 块</span>
      <span>{mu(totals.area)} 亩</span>
      <span>挖 {totals.cut.toFixed(0)} m³</span>
      <span>填 {totals.fill.toFixed(0)} m³</span>
    </div>
    {#if sel}
      <div class="group sel">
        <span class="label">框选 {sel.count} 块</span>
        <span>{mu(sel.area)} 亩 <b>({pct(sel.area, totals.area)}%)</b></span>
        <span>挖 {sel.cut.toFixed(0)} m³ <b>({pct(sel.cut, totals.cut)}%)</b></span>
        <span>填 {sel.fill.toFixed(0)} m³ <b>({pct(sel.fill, totals.fill)}%)</b></span>
        <div class="meter" title="面积占比">
          <i style="width:{pct(sel.area, totals.area)}%"></i>
        </div>
        <button class="clear" on:click={() => selection.set(new Set())}>清除框选</button>
      </div>
    {:else}
      <div class="group dim">未框选 — 开启工具栏「框选」后拖出矩形,此处与全坡面对比占比</div>
    {/if}
  </div>
{/if}

<style>
  .bar-wrap {
    display: flex; align-items: center; gap: 24px; padding: 6px 16px;
    background: #fff; border-top: 1px solid #ddd; font-size: 12px; min-height: 40px;
    box-sizing: border-box; flex-wrap: wrap;
  }
  .group { display: flex; align-items: center; gap: 14px; }
  .group.sel b { color: #2e86c1; }
  .label { font-weight: 700; color: #444; }
  .dim { color: #999; }
  .meter { width: 120px; height: 8px; background: #e5e5e5; border-radius: 4px; overflow: hidden; }
  .meter i { display: block; height: 100%; background: #2e86c1; }
  .clear {
    border: 1px solid #ccc; background: #fff; border-radius: 4px;
    font-size: 11px; padding: 2px 8px; cursor: pointer;
  }
  .clear:hover { background: #f5f5f5; }
</style>
