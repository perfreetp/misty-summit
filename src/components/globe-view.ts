// <globe-view>：three.js 球面主视图（原生 Web Component）
// 覆盖网格、视场扇形、过境轨迹、空隙孔洞、锁定小旗、拖拽布站、断点高亮
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { store } from '../state/store';
import { EARTH_RADIUS_KM, toVec3 } from '../core/geo';
import { fmtDur } from './base';
import type { CandidateZone, CoverageGap, MissionSpec, Station } from '../core/types';
import type { BuiltGrid } from '../core/grid';

const R = 10; // 场景球半径

const COLORS = {
  covered: 0x26a69a,
  gap: 0xef5350,
  gapSelected: 0xff5252,
  station: 0x4fc3f7,
  stationLocked: 0xffd54f,
  stationHi: 0xff8a65,
  fov: 0x42a5f5,
  fovLocked: 0xffc107,
  arc: 0xff7043,
  trackS: 0x4fc3f7,
  trackX: 0x81c784,
  trackKa: 0xffb74d,
  graticule: 0x2a4360,
  zone: 0x7e57c2,
};

function llToScene(lat: number, lon: number, r = R): THREE.Vector3 {
  const [x, y, z] = toVec3(lat, lon);
  return new THREE.Vector3(x * r, y * r, z * r);
}

/** 球冠几何：以 lat/lon 为中心、reachDeg 为角半径的贴球面片 */
function sphericalCapGeometry(lat: number, lon: number, reachDeg: number, segments = 40, r = R * 1.002): THREE.BufferGeometry {
  const center = llToScene(lat, lon, 1).normalize();
  const angle = (reachDeg * Math.PI) / 180;
  const ref = Math.abs(center.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(center, ref).normalize();
  const v = new THREE.Vector3().crossVectors(center, u).normalize();
  const pts: THREE.Vector3[] = [center.clone().multiplyScalar(r)];
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const dir = center
      .clone()
      .multiplyScalar(Math.cos(angle))
      .add(u.clone().multiplyScalar(Math.sin(angle) * Math.cos(t)))
      .add(v.clone().multiplyScalar(Math.sin(angle) * Math.sin(t)))
      .normalize();
    pts.push(dir.multiplyScalar(r));
  }
  const positions: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    positions.push(...pts[0].toArray(), ...pts[i].toArray(), ...pts[i + 1].toArray());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

const TEMPLATE = `
<style>
  :host { display: block; width: 100%; height: 100%; position: relative; }
  #canvas-host { width: 100%; height: 100%; }
  .legend {
    position: absolute; left: 12px; bottom: 12px;
    background: rgba(13,23,38,.85); border: 1px solid #243752;
    border-radius: 8px; padding: 9px 11px; font-size: 11.5px;
    display: grid; grid-template-columns: auto auto; gap: 4px 12px;
    pointer-events: none; color: #dce6f2;
  }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
  .hint {
    position: absolute; right: 12px; top: 12px;
    background: rgba(13,23,38,.85); border: 1px solid #243752;
    border-radius: 8px; padding: 8px 11px; font-size: 11.5px; color: #8aa0b8;
    max-width: 280px; pointer-events: none;
  }
  .tooltip {
    position: absolute; pointer-events: none; display: none;
    background: rgba(10,18,30,.95); border: 1px solid #2c4d73;
    border-radius: 6px; padding: 6px 9px; font-size: 11.5px; z-index: 5; color: #dce6f2;
  }
</style>
<div id="canvas-host"></div>
<div class="hint">
  左键拖拽旋转球面 · 滚轮缩放 · <b style="color:#ffd54f">直接拖动站址可移动并自动锁定</b><br>
  点击右侧空隙清单可高亮断点两站与弧段
</div>
<div class="legend">
  <span><span class="dot" style="background:#26a69a"></span>已覆盖网格</span>
  <span><span class="dot" style="background:#ef5350"></span>覆盖空隙</span>
  <span><span class="dot" style="background:#4fc3f7"></span>未锁站址</span>
  <span><span class="dot" style="background:#ffd54f"></span>锁定站址（小旗）</span>
  <span><span class="dot" style="background:#42a5f5"></span>视场扇形</span>
  <span><span class="dot" style="background:#ff7043"></span>断点弧段</span>
</div>
<div class="tooltip"></div>
`;

export class GlobeView extends HTMLElement {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;
  private host!: HTMLDivElement;
  private tooltipEl!: HTMLDivElement;
  private stationMeshes: THREE.Mesh[] = [];
  private stationById = new Map<string, THREE.Mesh>();
  private pickables: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private draggingStation: { id: string; startX: number; startY: number; moved: boolean } | null = null;
  private ro?: ResizeObserver;
  private raf = 0;
  private unsub?: () => void;

  connectedCallback(): void {
    this.innerHTML = '';
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = TEMPLATE;
    this.host = shadow.querySelector('#canvas-host') as HTMLDivElement;
    this.tooltipEl = shadow.querySelector('.tooltip') as HTMLDivElement;
    this.initThree();
    this.refresh();
    this.renderLoop();
    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(this.host);
    this.unsub = store.subscribe(() => this.refresh());
  }

  disconnectedCallback(): void {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.unsub?.();
    this.renderer?.dispose();
  }

  private initThree(): void {
    const w = this.host.clientWidth || 800;
    const h = this.host.clientHeight || 600;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1220);
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
    this.camera.position.set(4, 8, 16);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = R * 1.15;
    this.controls.maxDistance = R * 4;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dir = new THREE.DirectionalLight(0xbcd8ff, 1.1);
    dir.position.set(8, 10, 6);
    this.scene.add(dir);

    this.scene.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(R, 64, 48),
        new THREE.MeshPhongMaterial({ color: 0x12243c, shininess: 18, specular: 0x1a3a5c }),
      ),
    );
    this.scene.add(this.buildGraticule());
    this.bindPointer();
  }

  private buildGraticule(): THREE.LineSegments {
    const pts: number[] = [];
    const rr = R * 1.001;
    for (let lat = -80; lat <= 80; lat += 20) {
      for (let lon = -180; lon < 180; lon += 5) {
        pts.push(...llToScene(lat, lon, rr).toArray(), ...llToScene(lat, lon + 5, rr).toArray());
      }
    }
    for (let lon = -180; lon < 180; lon += 20) {
      for (let lat = -80; lat < 80; lat += 5) {
        pts.push(...llToScene(lat, lon, rr).toArray(), ...llToScene(lat + 5, lon, rr).toArray());
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: COLORS.graticule, transparent: true, opacity: 0.55 }),
    );
  }

  /** 全量重建动态层 */
  private refresh(): void {
    if (!this.scene) return;
    const s = store.get();

    const old = this.scene.getObjectByName('dynamic');
    if (old) {
      old.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
      this.scene.remove(old);
    }
    this.stationMeshes = [];
    this.stationById.clear();
    this.pickables = [];

    const group = new THREE.Group();
    group.name = 'dynamic';
    this.scene.add(group);

    this.addZoneOutlines(group, s.zones.filter((z) => s.params.zoneIds.includes(z.id)));
    this.addCoverageCells(group, s.grid, s.coverage.covered, s.coverage.gaps, s.selectedGapId);
    this.addPassTracks(group, s.mission);
    this.addFovCaps(group, s.stations);
    this.addGapArc(group, s.coverage.gaps, s.selectedGapId, s.stations);
    this.addStations(group, s.stations, s.coverage.gaps, s.selectedGapId);
    this.updateHeaderStatus();
  }

  private addZoneOutlines(group: THREE.Group, zones: CandidateZone[]): void {
    for (const z of zones) {
      const pts: THREE.Vector3[] = [];
      const rr = R * 1.0015;
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push(llToScene(z.minLat, z.minLon + (z.maxLon - z.minLon) * f, rr));
      }
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push(llToScene(z.minLat + (z.maxLat - z.minLat) * f, z.maxLon, rr));
      }
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push(llToScene(z.maxLat, z.maxLon - (z.maxLon - z.minLon) * f, rr));
      }
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        pts.push(llToScene(z.maxLat - (z.maxLat - z.minLat) * f, z.minLon, rr));
      }
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: COLORS.zone, transparent: true, opacity: 0.9 }),
        ),
      );
    }
  }

  private addCoverageCells(
    group: THREE.Group,
    grid: BuiltGrid,
    covered: boolean[],
    gaps: CoverageGap[],
    selectedGapId: string | null,
  ): void {
    const selectedCells = new Set<number>();
    const sel = gaps.find((g) => g.id === selectedGapId);
    if (sel) sel.cells.forEach((c) => selectedCells.add(c));

    const gapPos: number[] = [];
    const selPos: number[] = [];
    const covPos: number[] = [];
    const rr = R * 1.003;
    const half = ((grid.stepDeg * 0.62 * Math.PI) / 180) * rr * 0.5;

    for (const cell of grid.cells) {
      const p = llToScene(cell.lat, cell.lon, rr);
      const quad = this.tangentQuad(p, half);
      const target = selectedCells.has(cell.index)
        ? selPos
        : covered[cell.index]
          ? covPos
          : gapPos;
      target.push(...quad);
    }

    const mk = (pos: number[], color: number, opacity: number) => {
      if (pos.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      group.add(
        new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
        ),
      );
    };
    mk(covPos, COLORS.covered, 0.5);
    mk(gapPos, COLORS.gap, 0.8);
    mk(selPos, COLORS.gapSelected, 0.95);
  }

  private tangentQuad(center: THREE.Vector3, half: number): number[] {
    const n = center.clone().normalize();
    const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(n, ref).normalize().multiplyScalar(half);
    const v = new THREE.Vector3().crossVectors(n, u).normalize().multiplyScalar(half);
    const p0 = center.clone().sub(u).sub(v);
    const p1 = center.clone().add(u).sub(v);
    const p2 = center.clone().add(u).add(v);
    const p3 = center.clone().sub(u).add(v);
    return [
      ...p0.toArray(), ...p1.toArray(), ...p2.toArray(),
      ...p0.toArray(), ...p2.toArray(), ...p3.toArray(),
    ];
  }

  private addPassTracks(group: THREE.Group, mission: MissionSpec): void {
    const colorOf = { S: COLORS.trackS, X: COLORS.trackX, Ka: COLORS.trackKa } as const;
    for (const pass of mission.passes) {
      const pts = pass.track.map((p) => llToScene(p.lat, p.lon, R * 1.004));
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: colorOf[pass.band], transparent: true, opacity: 0.75 }),
        ),
      );
    }
  }

  private addFovCaps(group: THREE.Group, stations: Station[]): void {
    for (const st of stations) {
      const geom = sphericalCapGeometry(st.lat, st.lon, st.reachDeg);
      group.add(
        new THREE.Mesh(
          geom,
          new THREE.MeshBasicMaterial({
            color: st.locked ? COLORS.fovLocked : COLORS.fov,
            transparent: true,
            opacity: st.locked ? 0.16 : 0.12,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        ),
      );
    }
  }

  private addGapArc(group: THREE.Group, gaps: CoverageGap[], selectedId: string | null, stations: Station[]): void {
    const gap = gaps.find((g) => g.id === selectedId);
    if (!gap || !gap.stationA || !gap.stationB) return;
    const a = stations.find((st) => st.id === gap.stationA);
    const b = stations.find((st) => st.id === gap.stationB);
    if (!a || !b) return;
    const cA = llToScene(a.lat, a.lon, 1);
    const cB = llToScene(b.lat, b.lon, 1);
    const omega = Math.acos(Math.max(-1, Math.min(1, cA.dot(cB))));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const p = cA
        .clone()
        .multiplyScalar(Math.sin((1 - f) * omega) / Math.sin(omega))
        .add(cB.clone().multiplyScalar(Math.sin(f * omega) / Math.sin(omega)))
        .normalize()
        .multiplyScalar(R * 1.012);
      pts.push(p);
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: COLORS.arc, dashSize: 0.18, gapSize: 0.1, opacity: 0.95 }),
    );
    line.computeLineDistances();
    group.add(line);
  }

  private addStations(group: THREE.Group, stations: Station[], gaps: CoverageGap[], selectedGapId: string | null): void {
    const gap = gaps.find((g) => g.id === selectedGapId);
    const hi = new Set([gap?.stationA, gap?.stationB].filter(Boolean) as string[]);

    for (const st of stations) {
      const pos = llToScene(st.lat, st.lon, R * 1.01);
      const highlighted = hi.has(st.id);
      const color = highlighted
        ? COLORS.stationHi
        : st.locked
          ? COLORS.stationLocked
          : COLORS.station;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(highlighted ? 0.13 : 0.095, 18, 14),
        new THREE.MeshPhongMaterial({ color, emissive: color, emissiveIntensity: 0.45 }),
      );
      mesh.position.copy(pos);
      mesh.userData.stationId = st.id;
      group.add(mesh);
      this.stationMeshes.push(mesh);
      this.stationById.set(st.id, mesh);
      this.pickables.push(mesh);

      if (st.locked) this.addFlag(group, pos);
      const label = this.makeLabel(`${st.id}${st.locked ? ' 🔒' : ''}`, st.locked ? '#ffd54f' : '#9fd6ff');
      label.position.copy(pos.clone().multiplyScalar(1.025));
      group.add(label);
    }
  }

  private addFlag(group: THREE.Group, base: THREE.Vector3): void {
    const up = base.clone().normalize();
    const top = base.clone().add(up.clone().multiplyScalar(0.34));
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([base, top]),
        new THREE.LineBasicMaterial({ color: 0xffd54f }),
      ),
    );
    const ref = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const side = new THREE.Vector3().crossVectors(up, ref).normalize().multiplyScalar(0.2);
    const verts = new Float32Array([
      ...top.toArray(),
      ...top.clone().add(side).toArray(),
      ...top.clone().add(up.clone().multiplyScalar(-0.13)).toArray(),
    ]);
    group.add(
      new THREE.Mesh(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(verts, 3)),
        new THREE.MeshBasicMaterial({ color: 0xffca28, side: THREE.DoubleSide }),
      ),
    );
  }

  private makeLabel(text: string, color: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const fontSize = 30;
    ctx.font = `600 ${fontSize}px "Segoe UI", sans-serif`;
    canvas.width = Math.ceil(ctx.measureText(text).width + 12);
    canvas.height = fontSize + 14;
    ctx.font = `600 ${fontSize}px "Segoe UI", sans-serif`;
    ctx.fillStyle = 'rgba(10,20,34,0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 6, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }),
    );
    const scale = 0.011;
    sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
    return sprite;
  }

  // ---------- 指针交互 ----------
  private bindPointer(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', () => this.onPointerUp());
  }

  private setPointer(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickStation(e: PointerEvent): THREE.Mesh | null {
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    return hits.length > 0 ? (hits[0].object as THREE.Mesh) : null;
  }

  private pickEarth(e: PointerEvent): THREE.Vector3 | null {
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), R), new THREE.Vector3()) ?? null;
  }

  private onPointerDown(e: PointerEvent): void {
    const mesh = this.pickStation(e);
    if (mesh) {
      this.draggingStation = {
        id: mesh.userData.stationId as string,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
      this.controls.enabled = false;
      this.renderer.domElement.style.cursor = 'grabbing';
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.draggingStation) {
      const dx = e.clientX - this.draggingStation.startX;
      const dy = e.clientY - this.draggingStation.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.draggingStation.moved = true;
      if (!this.draggingStation.moved) return;
      const hit = this.pickEarth(e);
      if (!hit) return;
      const n = hit.clone().normalize();
      const lat = (Math.asin(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
      const lon = (Math.atan2(n.z, n.x) * 180) / Math.PI;
      store.moveStation(this.draggingStation.id, lat, lon);
      this.showTooltip(e, `拖动布站：${lat.toFixed(2)}°, ${lon.toFixed(2)}°（落位即锁定 🔒）`);
      return;
    }
    const mesh = this.pickStation(e);
    if (mesh) {
      this.renderer.domElement.style.cursor = 'grab';
      const st = store.get().stations.find((x) => x.id === mesh.userData.stationId);
      if (st) {
        this.showTooltip(
          e,
          `${st.id} · ${st.locked ? '已锁定' : '未锁定'}<br>${st.lat.toFixed(2)}°, ${st.lon.toFixed(2)}° · 口径${st.aperture}m · ${st.band}频段<br>拖动可移动并锁定`,
        );
      }
    } else {
      this.renderer.domElement.style.cursor = '';
      this.hideTooltip();
    }
  }

  private onPointerUp(): void {
    if (!this.draggingStation) return;
    const wasDragging = this.draggingStation.moved;
    const id = this.draggingStation.id;
    this.draggingStation = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
    this.hideTooltip();
    if (!wasDragging) this.focusStation(id);
  }

  private showTooltip(e: PointerEvent, html: string): void {
    const rect = this.host.getBoundingClientRect();
    this.tooltipEl.style.display = 'block';
    this.tooltipEl.innerHTML = html;
    this.tooltipEl.style.left = `${e.clientX - rect.left + 12}px`;
    this.tooltipEl.style.top = `${e.clientY - rect.top + 12}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.style.display = 'none';
  }

  focusStation(id: string): void {
    const mesh = this.stationById.get(id);
    if (mesh) this.flyCamera(mesh.position.clone().normalize().multiplyScalar(R * 2.1));
  }

  focusGap(gap: CoverageGap): void {
    this.flyCamera(llToScene(gap.centerLat, gap.centerLon, R * 2.1));
  }

  private flyCamera(to: THREE.Vector3): void {
    const from = this.camera.position.clone();
    const start = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - start) / 600);
      const ease = 1 - Math.pow(1 - f, 3);
      this.camera.position.lerpVectors(from, to, ease);
      this.camera.lookAt(0, 0, 0);
      if (f < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private updateHeaderStatus(): void {
    const el = document.querySelector('#header-status');
    if (!el) return;
    const s = store.get();
    const locked = s.stations.filter((x) => x.locked).length;
    el.innerHTML =
      `种子 <b>${s.params.seed}</b> · ${s.stations.length} 站（锁 ${locked}） · ` +
      `覆盖率 <b>${(s.coverage.coverageRatio * 100).toFixed(1)}%</b> · ` +
      `空隙 <b>${s.coverage.gaps.length}</b> · 最大断点 <b>${fmtDur(s.coverage.maxGapSec)}</b>`;
  }

  private onResize(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private renderLoop = (): void => {
    this.raf = requestAnimationFrame(this.renderLoop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}

customElements.define('globe-view', GlobeView);
