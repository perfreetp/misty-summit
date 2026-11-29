// 3D 坡面视图 option 构建(echarts-gl):DEM surface + 田块边界 lines3D + 渠系 lines3D
import { sampleDEM } from '../data/geometry.js';

/** 构建 3D option;zx 为高程夸大系数 */
export function buildTerrainOption(ds, flagsMap, { zx = 3, selectedId = null } = {}) {
  const { dem, bounds } = ds;

  // surface 数据:[x, y, z*zx]
  const surface = [];
  for (let r = 0; r < dem.rows; r++) {
    for (let c = 0; c < dem.cols; c++) {
      surface.push([dem.x0 + c * dem.dx, dem.y0 + r * dem.dy, dem.grid[r][c] * zx]);
    }
  }

  // 田块边界:lines3D polyline,z 取 DEM 采样 + 坎高可视化偏移
  const borders = [];
  for (const p of ds.plots) {
    const flags = flagsMap.get(p.id);
    const selected = p.id === selectedId;
    const coords = p.ring.map(([x, y]) => [x, y, sampleDEM(dem, x, y) * zx + 0.4]);
    let color = '#3d6b35', width = 1;
    if (flags?.narrow) { color = '#ff3b30'; width = 1.6; }
    if (flags?.bund) { color = '#ff8c1a'; width = 2.5; }
    if (selected) { color = '#ffe600'; width = 4; }
    borders.push({ coords, lineStyle: { color, width } });
  }

  // 渠系
  const channels = ds.channels.map((ch) => ({
    coords: ch.path.map(([x, y]) => [x, y, sampleDEM(dem, x, y) * zx + 0.6]),
    lineStyle: {
      color: ch.level === '干渠' ? '#1a5fa8' : ch.level === '支渠' ? '#2e86c1' : '#7fb8dd',
      width: ch.level === '干渠' ? 4 : ch.level === '支渠' ? 2.5 : 1.5
    }
  }));

  const zMax = Math.max(...surface.map((s) => s[2])) * 1.05;

  return {
    backgroundColor: '#eef2f5',
    xAxis3D: { type: 'value', min: bounds.x0, max: bounds.x1, name: 'X(m)', axisLabel: { fontSize: 9 } },
    yAxis3D: { type: 'value', min: bounds.y0, max: bounds.y1, name: 'Y(m)', axisLabel: { fontSize: 9 } },
    zAxis3D: { type: 'value', min: 0, max: zMax, name: '高程(m)', axisLabel: { fontSize: 9 } },
    grid3D: {
      boxWidth: 200,
      boxDepth: 110,
      boxHeight: 60,
      viewControl: {
        // 按住拖动即旋转视角,滚轮缩放
        alpha: 22,
        beta: 40,
        distance: 260,
        minDistance: 60,
        maxDistance: 600,
        rotateSensitivity: 1.5,
        zoomSensitivity: 1.2,
        panSensitivity: 1
      },
      light: { main: { intensity: 1.1, shadow: true }, ambient: { intensity: 0.35 } }
    },
    series: [
      {
        id: 'dem',
        type: 'surface',
        data: surface,
        shading: 'color',
        itemStyle: { color: '#b8c98a' },
        silent: true
      },
      {
        id: 'borders',
        type: 'lines3D',
        data: borders,
        silent: true
      },
      {
        id: 'channels3d',
        type: 'lines3D',
        data: channels,
        silent: true
      }
    ]
  };
}
