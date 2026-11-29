// 2D 主视图 option 构建:田块 map series + 渠系 lines + 高亮联动
const MU = 666.67; // 1亩 ≈ 666.67㎡

export const LEVEL_STYLE = {
  '干渠': { color: '#1a5fa8', width: 4 },
  '支渠': { color: '#2e86c1', width: 2.5 },
  '毛渠': { color: '#7fb8dd', width: 1.5 },
  '农渠': { color: '#a8d4ea', width: 1 }
};

export function mu(area) {
  return (area / MU).toFixed(2);
}

/** 田块填充/描边样式 */
function plotStyle(p, flags, state) {
  const { selectedId, inSelection, channelMode } = state;
  if (channelMode) {
    const connected = p.outletId != null;
    return {
      areaColor: connected ? '#a9dfbf' : '#f0b27a',
      borderColor: connected ? '#4e9a6a' : '#ca6f1e',
      borderWidth: 0.6
    };
  }
  let areaColor = '#9ccb86', borderColor = '#5b8c4a', borderWidth = 0.5;
  if (flags?.narrow) { areaColor = '#e74c3c'; borderColor = '#a93226'; }
  if (flags?.bund) { borderColor = '#c0392b'; borderWidth = 2.5; }
  if (inSelection) { areaColor = '#5dade2'; }
  if (selectedId === p.id) { areaColor = '#f7dc6f'; borderColor = '#b7950b'; borderWidth = 2.5; }
  return { areaColor, borderColor, borderWidth };
}

/** 构建田块 series data(每次状态变化整体重建,配合 progressive 渲染) */
export function buildPlotData(ds, flagsMap, state) {
  return ds.plots.map((p) => {
    const st = plotStyle(p, flagsMap.get(p.id), state);
    return {
      name: p.name,
      value: [p.centroid[0], p.centroid[1], p.area],
      plotId: p.id,
      itemStyle: {
        areaColor: st.areaColor,
        borderColor: st.borderColor,
        borderWidth: st.borderWidth
      },
      label: { show: state.showLabels && p.area > 400 }
    };
  });
}

/** 渠系 lines series data */
export function buildChannelData(ds, { channelMode = false } = {}) {
  return ds.channels.map((ch) => {
    const st = LEVEL_STYLE[ch.level] || LEVEL_STYLE['支渠'];
    return {
      name: ch.name,
      coords: ch.path,
      channelId: ch.id,
      lineStyle: {
        color: st.color,
        width: channelMode ? st.width + 0.5 : st.width,
        opacity: channelMode ? 1 : 0.9,
        curveness: 0
      }
    };
  });
}

/** 放水口 scatter data */
export function buildOutletData(ds, { onlyUnconnected = false } = {}) {
  return ds.outlets.map((o) => ({
    name: o.id,
    value: o.point,
    outletId: o.id,
    plotId: o.plotId
  }));
}

/**
 * 完整 2D option
 * @param {object} ds 数据集
 * @param {Map} flagsMap plotFlags
 * @param {object} state { selectedId, selection:Set, showLabels, channelMode, linkPath, roam }
 */
export function buildMapOption(ds, flagsMap, state) {
  const channelMode = state.channelMode;
  const byId = new Map(ds.plots.map((p) => [p.id, p]));
  const plotData = buildPlotData(ds, flagsMap, {
    selectedId: state.selectedId,
    inSelection: null,
    channelMode,
    showLabels: state.showLabels
  }).map((d) => {
    if (state.selection?.has(d.plotId)) {
      d.itemStyle = { ...d.itemStyle, areaColor: '#5dade2', borderColor: '#2e86c1' };
    }
    return d;
  });

  const series = [
    {
      id: 'plots',
      name: '田块',
      type: 'map',
      map: 'slope',
      geoIndex: 0,
      data: plotData,
      progressive: 400,
      animation: false,
      label: {
        show: state.showLabels,
        fontSize: 9,
        color: '#333',
        formatter: (p) => {
          const plot = byId.get(p.data?.plotId);
          return plot ? `${plot.name}\n${mu(plot.area)}亩` : '';
        }
      },
      labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
      emphasis: { label: { show: false }, itemStyle: { areaColor: '#f0e68c' } },
      select: { disabled: true }
    },
    {
      id: 'channels',
      name: '渠系',
      type: 'lines',
      coordinateSystem: 'geo',
      polyline: true,
      data: buildChannelData(ds, { channelMode }),
      silent: !channelMode,
      z: 3,
      effect: channelMode
        ? { show: true, symbol: 'arrow', symbolSize: 5, period: 5, trailLength: 0.2, color: '#0b3d66' }
        : { show: false }
    },
    {
      id: 'outlets',
      name: '放水口',
      type: 'scatter',
      coordinateSystem: 'geo',
      data: buildOutletData(ds),
      symbolSize: channelMode ? 6 : 3,
      itemStyle: { color: '#e67e22', borderColor: '#fff', borderWidth: 0.5 },
      silent: true,
      z: 4
    }
  ];

  // 选中田块的放水口→毛渠→支渠→干渠 联动高亮路径
  if (state.linkPath?.length) {
    series.push({
      id: 'link',
      name: '供水路径',
      type: 'lines',
      coordinateSystem: 'geo',
      polyline: true,
      data: [{ coords: state.linkPath }],
      lineStyle: { color: '#e74c3c', width: 4, opacity: 0.95 },
      effect: { show: true, symbol: 'arrow', symbolSize: 7, period: 3, trailLength: 0.3, color: '#c0392b' },
      silent: true,
      z: 6
    });
  }

  return {
    backgroundColor: '#f4f6f0',
    geo: {
      map: 'slope',
      roam: state.roam === false ? false : true,
      aspectScale: 1,
      layoutCenter: ['50%', '50%'],
      layoutSize: '100%',
      silent: true,
      itemStyle: { areaColor: '#eee', borderColor: '#999', borderWidth: 0.5 },
      scaleLimit: { min: 0.5, max: 60 }
    },
    series
  };
}

/** 计算选中田块的供水路径坐标序列(放水口→毛渠→支渠→干渠→水源) */
export function computeLinkPath(ds, plotId) {
  const plot = ds.plots.find((p) => p.id === plotId);
  if (!plot?.outletId) return null;
  const outlet = ds.outlets.find((o) => o.id === plot.outletId);
  if (!outlet) return null;
  const byId = new Map(ds.channels.map((c) => [c.id, c]));
  const pts = [plot.centroid, outlet.point];
  let ch = byId.get(outlet.channelId);
  let guard = 0;
  while (ch && guard++ < 10) {
    // 沿渠线追加(毛渠→支渠方向即 path 逆序到起点)
    for (let i = ch.path.length - 1; i >= 0; i--) pts.push(ch.path[i]);
    ch = ch.parent ? byId.get(ch.parent) : null;
  }
  return pts;
}
