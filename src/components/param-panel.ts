// <param-panel>：任务与布局参数面板。所有参数改动只影响未锁站址。
import { BaseComponent, fmtDur, pct } from './base';
import { store } from '../state/store';
import { antennaSpec } from '../core/placement';
import { exportDraft } from '../core/export';
import type { Band } from '../core/types';

const TEMPLATE = `
<style>@import '/src/styles.css';</style>
<details class="panel" open>
  <summary>任务与布局参数 <span class="muted" id="lock-hint" style="font-weight:400"></span></summary>
  <div class="panel-body">
    <div class="field">
      <label>随机种子</label>
      <input type="number" id="seed" />
      <button class="mini" id="reseed" title="换一个种子">换种</button>
    </div>
    <div class="field">
      <label>站数</label>
      <input type="number" id="stationCount" min="1" max="40" step="1" />
    </div>
    <div class="field">
      <label>站间距下限</label>
      <input type="range" id="minSpacing" min="200" max="2000" step="50" />
      <span class="val" id="minSpacingVal"></span>
    </div>
    <div class="field">
      <label>站间距上限</label>
      <input type="range" id="maxSpacing" min="300" max="3000" step="50" />
      <span class="val" id="maxSpacingVal"></span>
    </div>
    <div class="field">
      <label>天线口径(m)</label>
      <input type="range" id="aperture" min="3" max="15" step="0.5" />
      <span class="val" id="apertureVal"></span>
    </div>
    <div class="field">
      <label>工作频段</label>
      <select id="band">
        <option value="S">S（遥测遥控）</option>
        <option value="X">X（高速数传）</option>
        <option value="Ka">Ka（宽带回传）</option>
      </select>
    </div>
    <div class="field">
      <label>网格步长(°)</label>
      <select id="gridStep">
        <option value="1.5">1.5（精细）</option>
        <option value="2.5">2.5（标准）</option>
        <option value="4">4（快速）</option>
      </select>
    </div>
    <div class="field" style="align-items:flex-start">
      <label>候选区</label>
      <div class="check-wrap" id="zones"></div>
    </div>
    <div class="metric-line muted"><span>视场半径 / 最低仰角</span><b id="fovInfo"></b></div>
    <div class="metric-line muted"><span>网格覆盖率 / 时长覆盖</span><b id="covInfo"></b></div>
    <div class="metric-line muted"><span>最大单点断点</span><b id="gapInfo"></b></div>
    <div class="btn-row">
      <button class="primary" id="snapshot">存为快照</button>
      <button id="export">导出CSV</button>
      <button class="danger" id="unlockAll">全部解锁</button>
    </div>
  </div>
</details>
`;

export class ParamPanel extends BaseComponent {
  protected template(): string {
    return TEMPLATE;
  }

  protected bind(): void {
    this.$('#seed').addEventListener('change', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v)) store.updateParams({ seed: Math.floor(v) }, 'seed');
    });
    this.$('#reseed').addEventListener('click', () => {
      const next = Math.floor(100000 + Math.random() * 900000);
      store.updateParams({ seed: next }, 'seed');
    });
    this.$('#stationCount').addEventListener('change', (e) => {
      const v = Math.max(1, Math.min(40, Number((e.target as HTMLInputElement).value)));
      store.updateParams({ stationCount: v }, 'count');
    });

    const min = this.$('#minSpacing') as HTMLInputElement;
    const max = this.$('#maxSpacing') as HTMLInputElement;
    min.addEventListener('input', () => {
      const minV = Number(min.value);
      // 联动：保持上限 ≥ 下限 + 200
      const maxV = Math.max(Number(max.value), minV + 200);
      store.setSpacing(minV, maxV);
    });
    max.addEventListener('input', () => store.setSpacing(Number(min.value), Number(max.value)));

    this.$('#aperture').addEventListener('input', (e) =>
      store.updateParams({ apertureM: Number((e.target as HTMLInputElement).value) }),
    );
    this.$('#band').addEventListener('change', (e) =>
      store.updateParams({ band: (e.target as HTMLSelectElement).value as Band }),
    );
    this.$('#gridStep').addEventListener('change', (e) =>
      store.updateParams({ gridStepDeg: Number((e.target as HTMLSelectElement).value) }),
    );
    this.$('#zones').addEventListener('change', () => {
      const ids = this.$all('#zones input:checked').map((el) => (el as HTMLInputElement).value);
      if (ids.length > 0) store.updateParams({ zoneIds: ids });
    });

    this.$('#snapshot').addEventListener('click', () => store.takeSnapshot());
    this.$('#export').addEventListener('click', () => {
      const s = store.get();
      exportDraft(s.stations, s.mission, `seed${s.params.seed}`);
    });
    this.$('#unlockAll').addEventListener('click', () => {
      const s = store.get();
      // 解锁后按当前种子全量重生成（未锁语义）
      s.stations.forEach((st) => { if (st.locked) store.toggleLock(st.id); });
      store.updateParams({}, 'unlock-all');
    });
  }

  protected render(): void {
    const s = store.get();
    const p = s.params;
    (this.$('#seed') as HTMLInputElement).value = String(p.seed);
    (this.$('#stationCount') as HTMLInputElement).value = String(p.stationCount);
    const min = this.$('#minSpacing') as HTMLInputElement;
    const max = this.$('#maxSpacing') as HTMLInputElement;
    min.value = String(p.minSpacingKm);
    max.value = String(p.maxSpacingKm);
    this.$('#minSpacingVal').textContent = `${p.minSpacingKm} km`;
    this.$('#maxSpacingVal').textContent = `${p.maxSpacingKm} km`;
    (this.$('#aperture') as HTMLInputElement).value = String(p.apertureM);
    this.$('#apertureVal').textContent = `${p.apertureM} m`;
    (this.$('#band') as HTMLSelectElement).value = p.band;
    (this.$('#gridStep') as HTMLSelectElement).value = String(p.gridStepDeg);

    this.$('#zones').innerHTML = s.zones
      .map(
        (z) => `
        <label><input type="checkbox" value="${z.id}" ${p.zoneIds.includes(z.id) ? 'checked' : ''}/>
        ${z.name}</label>`,
      )
      .join('');

    const spec = antennaSpec(p.apertureM, p.band);
    this.$('#fovInfo').textContent = `${spec.reachDeg.toFixed(1)}° / ${spec.minElevDeg.toFixed(1)}°`;
    this.$('#covInfo').textContent = `${pct(s.coverage.coverageRatio)} / ${pct(s.coverage.timeCoverage)}`;
    this.$('#gapInfo').textContent = fmtDur(s.coverage.maxGapSec);

    const lockedCount = s.stations.filter((x) => x.locked).length;
    this.$('#lock-hint').textContent =
      lockedCount > 0 ? `（${lockedCount} 站锁定，参数只作用于未锁站）` : '';
  }
}

customElements.define('param-panel', ParamPanel);
