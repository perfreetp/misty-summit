// 任务输入：按轨道与测控需求确定性生成卫星过境时刻、星下点轨迹与频段
import { makeRng } from './rng';
import { slerp } from './geo';
import type { Band, LatLon, MissionSpec, SatellitePass } from './types';

interface OrbitDef {
  orbit: string;
  band: Band;
  periodSec: number;
  passDurationSec: number;
  /** 星下点起始/结束纬度范围（升轨） */
  latSpan: [number, number];
  /** 每圈经度漂移（度，负=西退） */
  lonDrift: number;
  firstRise: number;
  count: number;
}

const ORBITS: OrbitDef[] = [
  { orbit: 'LEO-A 晨昏轨道', band: 'S',  periodSec: 5800, passDurationSec: 560, latSpan: [-55, 55], lonDrift: -24, firstRise: 300,  count: 9 },
  { orbit: 'LEO-B 倾角轨道', band: 'X',  periodSec: 6100, passDurationSec: 620, latSpan: [-40, 65], lonDrift: -27, firstRise: 900,  count: 8 },
  { orbit: 'LEO-C 极地轨道', band: 'Ka', periodSec: 6400, passDurationSec: 480, latSpan: [-70, 70], lonDrift: -29, firstRise: 1500, count: 7 },
];

/** 星下点轨迹：升轨大圆弧，带确定性小幅侧向扰动 */
function buildTrack(rng: () => number, start: LatLon, end: LatLon, samples: number): LatLon[] {
  const track: LatLon[] = [];
  for (let i = 0; i <= samples; i++) {
    const f = i / samples;
    const p = slerp(start, end, f);
    // 小幅横向摆动，模拟轨道摄动（确定性）
    const wobble = (rng() - 0.5) * 1.2 * Math.sin(f * Math.PI);
    track.push({ lat: p.lat, lon: p.lon + wobble });
  }
  return track;
}

/**
 * 生成任务过境表。同 seed 完全一致；换 seed 得到另一套过境布局。
 */
export function generateMission(seed: number, name = '测控任务草案'): MissionSpec {
  const rng = makeRng(`mission::${seed}`);
  const passes: SatellitePass[] = [];
  let idc = 0;

  for (const od of ORBITS) {
    let lon = rng.range(60, 120);
    for (let k = 0; k < od.count; k++) {
      const rise = od.firstRise + k * od.periodSec + Math.round(rng.range(-60, 60));
      const set = rise + od.passDurationSec;
      const startLon = lon + rng.range(-6, 6);
      const start: LatLon = { lat: od.latSpan[0], lon: startLon };
      const end: LatLon = { lat: od.latSpan[1], lon: startLon + rng.range(8, 18) };
      const track = buildTrack(rng.next.bind(rng), start, end, 12);
      passes.push({
        id: `P${String(++idc).padStart(3, '0')}`,
        rise,
        set,
        track,
        band: od.band,
        orbit: od.orbit,
      });
      lon += od.lonDrift;
    }
  }

  passes.sort((a, b) => a.rise - b.rise);
  const duration = Math.max(...passes.map((p) => p.set)) + 600;

  return {
    name,
    duration,
    passes,
    bandRequirements: {
      S: '遥测遥控 ≥ 40 dBHz',
      X: '高速数传 ≥ 45 dBHz',
      Ka: '宽带回传 ≥ 48 dBHz',
    },
  };
}
