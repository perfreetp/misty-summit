// <gap-list>：覆盖空隙清单；点击高亮孔洞、断点两站与对应弧段
import { BaseComponent, fmtDur } from './base';
import { store } from '../state/store';

const TEMPLATE = `
<style>@import '/src/styles.css';</style>
<details class="panel" open>
  <summary>覆盖空隙清单（按面积排序）</summary>
  <div class="panel-body">
    <div class="scroll-tall">
      <table>
        <thead><tr><th>孔洞</th><th>中心</th><th>面积(km²)</th><th>最长断点</th><th>断点站对</th><th>弧段(km)</th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
    <p class="muted" id="empty" style="margin:8px 0 0;display:none">当前候选区无覆盖空隙。</p>
  </div>
</details>
`;

export class GapList extends BaseComponent {
  protected template(): string {
    return TEMPLATE;
  }

  protected bind(): void {
    this.root.addEventListener('click', (e) => {
      const tr = (e.target as HTMLElement).closest('tr[data-gap]');
      if (!tr) return;
      const id = tr.getAttribute('data-gap')!;
      const next = store.get().selectedGapId === id ? null : id;
      store.selectGap(next);
      if (next) {
        const gap = store.get().coverage.gaps.find((g) => g.id === next);
        if (gap) {
          const globe = document.querySelector('globe-view') as { focusGap(g: typeof gap): void } | null;
          globe?.focusGap(gap);
        }
      }
    });
  }

  protected render(): void {
    const s = store.get();
    const sel = s.selectedGapId;
    this.$('#empty').style.display = s.coverage.gaps.length === 0 ? 'block' : 'none';
    this.$('#rows').innerHTML = s.coverage.gaps
      .map(
        (g) => `
        <tr class="selectable ${g.id === sel ? 'selected' : ''}" data-gap="${g.id}">
          <td>${g.id}</td>
          <td>${g.centerLat.toFixed(1)},${g.centerLon.toFixed(1)}</td>
          <td>${g.areaKm2.toLocaleString()}</td>
          <td>${fmtDur(g.maxGapSec)}</td>
          <td>${g.stationA ?? '—'}<br><span class="muted">${g.stationB ?? ''}</span></td>
          <td>${g.arcKm ?? '—'}</td>
        </tr>`,
      )
      .join('');
  }
}

customElements.define('gap-list', GapList);
