// <station-panel>：站址清单，含锁定徽标、单站解锁/定位
import { BaseComponent } from './base';
import { store } from '../state/store';

const TEMPLATE = `
<style>@import '/src/styles.css';</style>
<details class="panel">
  <summary>站址清单与锁定状态</summary>
  <div class="panel-body">
    <div class="scroll-mid">
      <table>
        <thead><tr><th>站址</th><th>纬度</th><th>经度</th><th>频段</th><th>状态</th><th></th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>
</details>
`;

export class StationPanel extends BaseComponent {
  protected template(): string {
    return TEMPLATE;
  }

  protected bind(): void {
    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const id = btn.dataset.id!;
      if (btn.dataset.act === 'lock') store.toggleLock(id);
      if (btn.dataset.act === 'locate') {
        const globe = document.querySelector('globe-view') as { focusStation(id: string): void } | null;
        globe?.focusStation(id);
      }
    });
  }

  protected render(): void {
    const s = store.get();
    this.$('#rows').innerHTML = s.stations
      .map(
        (st) => `
        <tr>
          <td>${st.id}</td>
          <td>${st.lat.toFixed(2)}</td>
          <td>${st.lon.toFixed(2)}</td>
          <td><span class="badge band-${st.band}">${st.band}</span></td>
          <td>${st.locked
            ? '<span class="badge locked">🔒 锁定</span>'
            : '<span class="badge free">未锁</span>'}</td>
          <td style="white-space:nowrap">
            <button class="mini" data-act="lock" data-id="${st.id}">${st.locked ? '解锁' : '锁定'}</button>
            <button class="mini" data-act="locate" data-id="${st.id}">定位</button>
          </td>
        </tr>`,
      )
      .join('');
  }
}

customElements.define('station-panel', StationPanel);
