# 站网布局草案生成与覆盖试算系统

面向测控站网规划的草案生成工具：按任务轨道与测控需求在球面候选区程序化布设站址，
试算不同站间距下的接力覆盖与空隙，支持手调锁定、种子复现与参数表导出。

技术栈：**原生 TypeScript + Web Components（Custom Elements + Shadow DOM）+ three.js + Vite**，无前端框架。

## 启动

```bash
npm install
npm run dev      # 开发服务器（默认 http://localhost:5173）
npm test         # 26 项单元/端到端测试
npm run build    # 类型检查 + 生产构建到 dist/
```

## 功能与代码对照

| # | 功能点 | 实现位置 |
|---|--------|----------|
| 1 | 任务过境时刻/频段载入、球面覆盖网格 | `core/mission.ts`、`core/grid.ts` |
| 2 | 给定站数/站间距程序化撒站、避开地形遮蔽方位 | `core/placement.ts`、`core/terrain.ts` |
| 3 | 按天线口径生成视场扇形并叠加球面 | `core/placement.ts#antennaSpec`、`components/globe-view.ts#addFovCaps` |
| 4 | 批量试算不同站间距的覆盖空隙（孔洞+时长） | `core/trials.ts`、`core/coverage.ts` |
| 5 | 站间距滑杆联动重排，手调站保留不动 | `state/store.ts#setSpacing`、`components/param-panel.ts` |
| 6 | 改站数时锁站位置锁住，只重生成未锁站 | `core/placement.ts#placeStations` |
| 7 | 同种子完全复现、换种子对比 | `core/rng.ts`、`state/store.ts` 快照 |
| 8 | 点空隙高亮断点相邻两站与对应弧段 | `core/coverage.ts#nearestStations`、`globe-view.ts#addGapArc` |
| 9 | 导出站址与指向参数表（CSV） | `core/export.ts` |

## 确定性设计（同种子两次生成完全一致）

- `core/rng.ts`：mulberry32 PRNG，种子经 fnv-1a 哈希，纯函数无隐式状态。
- 每个站槽位使用**独立随机流** `` `${seed}::slot::${i}` ``，因此锁定部分槽位后，
  其余槽位的取值与全量生成互不干扰；同输入重算逐点相等（见测试「槽位独立随机流」）。
- 地形为确定性球面谐波噪声，预计算为格网场后双线性插值（`core/terrain.ts`）。
- 任务过境、批量试算、覆盖判定全部为纯函数，测试覆盖字节级复现断言。

## 锁定语义

- 在球面上**直接拖动站址即自动锁定**（落位插小旗 🔒），也可在站址清单手动锁定/解锁。
- 任何参数改动（滑杆、口径、频段、站数、候选区）只重生成未锁槽位，锁站坐标原样保留。
- 站数缩减时锁站不丢失：超界槽位压缩装入最前空闲槽位（store 保证站数 ≥ 锁站数）。
- 快照保存完整参数与站址（含锁定态），恢复即复现同一草案。

## 目录结构

```
src/
  core/        纯逻辑层（无 DOM 依赖，可独立单测）
    rng.ts       种子随机数
    geo.ts       球面几何
    terrain.ts   程序化地形与方位遮蔽
    mission.ts   轨道过境生成
    grid.ts      覆盖网格
    placement.ts 站址布设与天线视场
    coverage.ts  覆盖/空隙/断点/指向计算
    trials.ts    批量试算
    export.ts    CSV 导出
  state/store.ts  集中式事件状态仓库
  components/   原生 Web Components
    globe-view.ts    three.js 球面主视图
    param-panel.ts   参数面板（滑杆/种子/候选区）
    station-panel.ts 站址清单与锁定
    gap-list.ts      空隙清单
    trial-panel.ts   批量试算表
    snapshot-panel.ts 快照复现
tests/         vitest 测试（core 确定性 + store 端到端流水线）
```

## 说明与简化

- 地形为程序化合成场（无真实 DEM），用于演示遮蔽方位对选址的约束；接入真实
  高程数据时只需替换 `TerrainField` 的数据源，接口不变。
- 卫星几何采用 800km 等效 LEO 高度的球面模型，视场角由天线口径与频段按
  最低仰角约束解析推导。
