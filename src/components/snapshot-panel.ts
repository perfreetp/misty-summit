// <snapshot-panel>：种子快照，支持同种子复现、换种子布局对比
import { BaseComponent, pct, fmtDur } from './base';
import { store } from '../state/store';

const TEMPLATE = `
<style>@import '/src/styles.css';</style>
<details class="panel">
  <summary>草案快照与种子复现</summary>
  <div class="panel-body">
    <p class="muted" style="margin:4px 0 8px">
      快照保存完整参数与站址（含锁定态）。恢复快照即字节级复现同一草案；换种子另存可对比两套布局。
    </p>
    <div id="list"></div>
  </div>
</details>
`;

export class SnapshotPanel extends BaseComponent {
  protected template(): string {
    return TEMPLATE;
  }

  protected bind(): void {
    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const id = btn.dataset.id!;
      if (btn.dataset.act === 'restore') store.restoreSnapshot(id);
      if (btn.dataset.act === 'delete') store.deleteSnapshot(id);
    });
  }

  protected render(): void {
    const snaps = store.get().snapshots;
    if (snaps.length === 0) {
      this.$('#list').innerHTML = '<p class="muted" style="margin:4px 0">暂无快照。</p>';
      return;
    }
    this.$('#list').innerHTML = snaps
      .map(
        (sn) => `
        <div class="snapshot-card">
          <div><b>${sn.label}</b></div>
          <div class="meta">
            种子 ${sn.seed} · ${sn.params.stationCount} 站 · 间距 ${sn.params.minSpacingKm}–${sn.params.maxSpacingKm}km
            · 口径 ${sn.params.apertureM}m · ${sn.params.band}
          </div>
          <div class="meta">
            覆盖率 <span class="${sn.summary.coverageRatio >= 0.8 ? 'pill-ok' : 'pill-bad'}">${pct(sn.summary.coverageRatio)}</span>
            · 空隙 ${sn.summary.gapCount} 个 · 最长断点 ${fmtDur(sn.summary.maxGapSec)}
            · 锁定 ${sn.stations.filter((s) => s.locked).length} 站
          </div>
          <div class="btn-row">
            <button class="mini primary" data-act="restore" data-id="${sn.id}">恢复复现</button>
            <button class="mini danger" data-act="delete" data-id="${sn.id}">删除</button>
          </div>
        </div>`,
      )
      .join('');
  }
}

customElements.define('snapshot-panel', SnapshotPanel);
