// 草案导出：站址参数表 + 指向参数表（CSV，带 BOM，Excel 可直接打开）
import { pointingForPass } from './coverage';
import type { MissionSpec, PointingRow, Station } from './types';

function csvEscape(v: string | number | boolean): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(headers: string[], rows: (string | number | boolean)[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(csvEscape).join(','));
  return '﻿' + lines.join('\r\n');
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 站址与建设参数表 */
export function buildStationsCsv(stations: Station[]): string {
  const headers = [
    '站址ID', '站名', '纬度(°)', '经度(°)', '锁定',
    '天线口径(m)', '频段', '视场半径(°)', '最低仰角(°)',
  ];
  const rows = stations.map((s) => [
    s.id, s.name, s.lat, s.lon, s.locked ? '是' : '否',
    s.aperture, s.band, s.reachDeg.toFixed(2), s.minElevDeg.toFixed(2),
  ]);
  return toCsv(headers, rows);
}

/** 指向参数表：每站 × 每圈可见过境的方位/仰角/时刻 */
export function buildPointingCsv(stations: Station[], mission: MissionSpec): string {
  const headers = [
    '站址ID', '站名', '纬度(°)', '经度(°)', '锁定', '天线口径(m)', '频段',
    '视场半径(°)', '最低仰角(°)', '过境ID', '轨道',
    '方位角(°)', '仰角(°)', '指向时刻(s)',
  ];
  const rows: (string | number | boolean)[][] = [];
  for (const s of stations) {
    for (const pass of mission.passes) {
      const pt = pointingForPass(s, pass);
      if (!pt) continue;
      rows.push([
        s.id, s.name, s.lat, s.lon, s.locked ? '是' : '否',
        s.aperture, s.band, s.reachDeg.toFixed(2), s.minElevDeg.toFixed(2),
        pass.id, pass.orbit, pt.azimuthDeg, pt.elevationDeg, pt.atSec,
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** 导出全部：站址表 + 指向表两个文件 */
export function exportDraft(stations: Station[], mission: MissionSpec, tag: string): void {
  downloadCsv(`站址参数表_${tag}.csv`, buildStationsCsv(stations));
  // 指向表稍延迟，避免浏览器合并下载
  setTimeout(() => {
    downloadCsv(`指向参数表_${tag}.csv`, buildPointingCsv(stations, mission));
  }, 150);
}
