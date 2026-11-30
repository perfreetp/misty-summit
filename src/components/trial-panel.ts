// <trial-panel>：批量试算不同站间距下的覆盖空隙
import { BaseComponent, fmtDur, pct } from './base';
import { store } from '../state/store';
import type { TrialRow } from '../core/types';

const TEMPLATE = `
<style>@import '/src/styles.css';</style>
<details class="panel">
  <summary>批量试算（站间距扫描）</summary>
  <div class="panel-body">
    <p class="muted" style="margin:4px 0 8px">
      各扫描点按当前种子独立全量重撒（不携带锁定，保证横向可比），同种子结果完全一致。
    </p>
    <button class="primary" id="run">开始批量试算</button>
    <div class="scroll-mid" style="margin-top:8px">
      <table>
        <thead><tr><th>间距区间(km)</th><th>覆盖率</th><th>空隙数</th><th>最大孔洞(km²)</th><th>最长断点</th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>
</details>
`;

export class TrialPanel extends BaseComponent {
  protected template(): string {
    return TEMPLATE;
  }

  protected bind(): void {
    this.$('#run').addEventListener('click', () => store.runTrials());
    this.root.addEventListener('click', (e) => {
      const tr = (e.target as HTMLElement).closest('tr[data-min]');
      if (!tr) return;
      const min = Number(tr.getAttribute('data-min'));
      const max = Number(tr.getAttribute('data-max'));
      // 点某行：把该间距应用到主草案（锁站仍保留）
      store.setSpacing(min, max);
    });
  }

  protected render(): void {
    const rows: TrialRow[] = store.get().trials;
    if (rows.length === 0) {
      this.$('#rows').innerHTML = '';
      return;
    }
    const cur = store.get().params;
    this.$('#rows').innerHTML = rows
      .map(
        (r) => `
        <tr class="selectable ${r.minSpacingKm === cur.minSpacingKm ? 'selected' : ''}"
            data-min="${r.minSpacingKm}" data-max="${r.maxSpacingKm}"
            title="点击应用该站间距到主草案">
          <td>${r.minSpacingKm}–${r.maxSpacingKm}</td>
          <td class="${r.coverageRatio >= 0.8 ? 'pill-ok' : 'pill-bad'}">${pct(r.coverageRatio)}</td>
          <td>${r.gapCount}</td>
          <td>${r.largestGapKm2.toLocaleString()}</td>
          <td>${fmtDur(r.maxGapSec)}</td>
        </tr>`,
      )
      .join('');
  }
}

customElements.define('trial-panel', TrialPanel);
