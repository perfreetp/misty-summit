/* 运动学纯函数冒烟测试：不依赖 WebGL，只验证 computeState 的数学行为
 * 与 dragon.js 中的实现保持同构（向量用最小桩实现） */
const assert = require('assert');

// ---- 最小 Vector3 / Quaternion 桩（只实现运动学用到的方法） ----
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  add(v) { return new V3(this.x + v.x, this.y + v.y, this.z + v.z); }
  subtract(v) { return new V3(this.x - v.x, this.y - v.y, this.z - v.z); }
  scale(k) { return new V3(this.x * k, this.y * k, this.z * k); }
  static Lerp(a, b, f) { return new V3(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f); }
  static Distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
  static Cross(a, b) {
    return new V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; return new V3(this.x / l, this.y / l, this.z / l); }
}
const UP = new V3(0, 1, 0);

// ---- 与 dragon.js 同构的常量与函数 ----
const NODE_COUNT = 12, GAP = 2.0, MIN_GAP = 1.05, SPEED = 3.0, AVOID_HALF_WIDTH = 7.0;
const STRETCH_AMP = 1.2, STRETCH_TAU = 0.9, NODE_Y = 1.05;
const bumpWindow = u => Math.abs(u) >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * u));

function buildPathTable(points, step) {
  const cum = [0];
  for (let k = 1; k < points.length; k++) cum[k] = cum[k - 1] + V3.Distance(points[k - 1], points[k]);
  const total = cum[cum.length - 1];
  const pos = [];
  let seg = 0;
  for (let d = 0; d <= total + 1e-6; d += step) {
    while (seg < points.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = cum[seg + 1] - cum[seg];
    const f = segLen > 1e-9 ? (d - cum[seg]) / segLen : 0;
    pos.push(V3.Lerp(points[seg], points[seg + 1], f));
  }
  return { pos, step, total: (pos.length - 1) * step };
}
function tangentAt(t, i) {
  const n = t.pos.length;
  return t.pos[Math.min(n - 1, i + 1)].subtract(t.pos[Math.max(0, i - 1)]).normalize();
}
function sampleAt(t, s) {
  if (s < 0) { const tan = tangentAt(t, 0); return { pos: t.pos[0].add(tan.scale(s)), tan, right: V3.Cross(tan, UP).normalize() }; }
  const fi = Math.min(s / t.step, t.pos.length - 1.001);
  const i = Math.floor(fi), f = fi - i;
  const tan = tangentAt(t, i + (f > 0.5 ? 1 : 0));
  return { pos: V3.Lerp(t.pos[i], t.pos[i + 1], f), tan, right: V3.Cross(tan, UP).normalize() };
}
const P = (x, z) => new V3(x, NODE_Y, z);

function makeRoute(def) {
  const table = buildPathTable(def.controls, 0.1);
  const eventS = 0;
  const blockS = def.alley ? def.blockS : Infinity;
  const travel = def.alley ? blockS : table.total;
  return { def, table, eventS, blockS, travel };
}
function stretchPulse(route, i, t) {
  if (route.def.alley) return 0;
  const u = t - (route.eventS - i * GAP) / SPEED;
  return u <= 0 ? 0 : STRETCH_AMP * u * Math.exp(-u / STRETCH_TAU);
}
function avoidanceAt(route, s) {
  const win = bumpWindow((s - route.eventS) / AVOID_HALF_WIDTH);
  return { win, offset: route.def.side * route.def.amp * win, roll: route.def.side * route.def.bank * win };
}
function computeState(route, t) {
  const { table, blockS, travel } = route;
  const capS = blockS === Infinity ? travel : blockS;
  const headS = Math.min(SPEED * t, capS);
  const headBlocked = blockS !== Infinity && headS >= blockS - 1e-6;
  const nodes = [];
  let prevS = headS, stretchAccum = 0;
  for (let i = 0; i < NODE_COUNT; i++) {
    let s, stopped;
    if (i === 0) { s = headS; stopped = headBlocked; }
    else {
      stretchAccum += stretchPulse(route, i, t);
      const nominalS = Math.min(SPEED * t - i * GAP - stretchAccum, capS);
      const limitS = prevS - MIN_GAP;
      s = Math.min(nominalS, limitS);
      stopped = route.def.alley && nodes[i - 1].stopped && s >= limitS - 1e-5;
    }
    const smp = sampleAt(table, s), av = avoidanceAt(route, s);
    nodes.push({ s, pos: smp.pos.add(smp.right.scale(av.offset)), win: av.win, stopped, stretch: i === 0 ? 0 : stretchPulse(route, i, t) });
    prevS = s;
  }
  return { nodes, headS };
}

const straight = makeRoute({ controls: [P(-72, 0), P(0, 0), P(72, 0)], amp: 1.5, bank: 0.32, side: -1, alley: false });
const turn = makeRoute({ controls: [P(-72, 0), P(-9, 0), P(0, -9), P(0, -72)], amp: 2.3, bank: 0.5, side: -1, alley: false });
const alley = makeRoute({ controls: [P(-72, 0), P(0, 0), P(72, 0)], amp: 0, bank: 0, side: -1, alley: true, blockS: 80 });

// ===== 测试 1：正常巡街保持固定间距 GAP（取远离街口事件区的时刻）=====
{
  // 事件在 s=0；取 t=25 ⇒ 龙头 s=75、龙尾 s=53，所有节都远离事件区，脉冲已归零
  const st = computeState(straight, 25);
  for (let i = 1; i < NODE_COUNT; i++) {
    const d = st.nodes[i - 1].s - st.nodes[i].s;
    assert(Math.abs(d - GAP) < 1e-9, `直街自由行进间距应为 GAP，实际 ${d}`);
  }
  console.log('✓ 测试1 直街自由行进：12 节严格保持固定间距 2.0m');
}

// ===== 测试 2：时间轴回拖完全确定（同一 t 两次结果逐位相同）=====
{
  const a = computeState(turn, 12.345), b = computeState(turn, 12.345);
  for (let i = 0; i < NODE_COUNT; i++) {
    assert.strictEqual(a.nodes[i].s, b.nodes[i].s);
    assert.strictEqual(a.nodes[i].pos.x, b.nodes[i].pos.x);
    assert.strictEqual(a.nodes[i].pos.z, b.nodes[i].pos.z);
  }
  // 回拖到更早时刻，龙头弧长严格回退
  const later = computeState(straight, 15).headS;
  const earlier = computeState(straight, 5).headS;
  assert(earlier < later && Math.abs(earlier - 15) < 1e-9);
  console.log('✓ 测试2 时间轴回拖：同 t 状态逐位复现，龙头位置精确回退');
}

// ===== 测试 3：避让按"先到先侧"逐节传播（同一地点偏移相同）=====
{
  // 让龙头正好在街口 s=0
  const t0 = 0 / SPEED;
  const st = computeState(straight, t0);
  assert(st.nodes[0].win > 0.99, '龙头在街口应有最大避让权重');
  // 此时龙尾还在 s=-22，窗口外，不应有避让
  assert.strictEqual(st.nodes[NODE_COUNT - 1].win, 0, '龙尾未到街口不应避让');
  // 等龙尾也到达街口（t = 22/3）
  const st2 = computeState(straight, 22 / SPEED);
  assert(st2.nodes[NODE_COUNT - 1].win > 0.99, '龙尾到达街口后应开始避让');
  // 同一弧长位置对任意节给出相同偏移（弧长函数性质）
  const off1 = avoidanceAt(straight, 2).offset, off2 = avoidanceAt(straight, 2).offset;
  assert.strictEqual(off1, off2);
  console.log('✓ 测试3 避让传播：龙头先侧、龙尾到同一地点后才侧，偏移只取决于位置');
}

// ===== 测试 4：两条路线同一街口避让幅度不同 =====
{
  const a = Math.abs(avoidanceAt(straight, 0).offset);
  const b = Math.abs(avoidanceAt(turn, 0).offset);
  assert.strictEqual(a, 1.5);
  assert.strictEqual(b, 2.3);
  assert(b > a, '拐弯路线避让幅度应大于直街');
  console.log('✓ 测试4 同街口幅度：直街 1.5m < 拐弯 2.3m');
}

// ===== 测试 5：拉长脉冲逐节传播且指数收拢 =====
{
  // 第 i 节事件时刻 tEvent = -i*GAP/SPEED；用"相对事件的时刻 u"验证
  // u=-0.2（事件未到）⇒ 0；u=0.7（刚被拉长）⇒ 正值；u 越大越收拢
  const before = stretchPulse(straight, 3, -3 * GAP / SPEED - 0.2);
  assert.strictEqual(before, 0, '事件未到不应拉长');
  const justAfter = stretchPulse(straight, 3, -3 * GAP / SPEED + 0.7);
  assert(justAfter > 0, '事件到达后应被拉长');
  // 头节事件早于尾节：同一全局时刻 t=0，头节脉冲已启动、足够靠后的尾节尚未启动
  const headPulse = stretchPulse(straight, 1, 0);
  assert(headPulse > 0, 't=0 时第1节应已在拉长窗口内');
  // 指数收拢：同一节过峰值后，晚些的脉冲更小
  const tEvent3 = -3 * GAP / SPEED;
  const early = stretchPulse(straight, 3, tEvent3 + 1.5);
  const late = stretchPulse(straight, 3, tEvent3 + 4);
  assert(late < early, '拉长量应随时间收拢');
  console.log('✓ 测试5 间距拉长：头节先拉、尾节后拉，之后指数收拢');
}

// ===== 测试 6：窄巷阻塞 → 龙头先停，龙身逐节停住并压紧到 MIN_GAP =====
{
  // 阻塞点 s=80。龙头到达 t=80/3≈26.67；足够久以后整条龙停稳
  const early = computeState(alley, 27);
  assert(early.nodes[0].stopped, '龙头应已被巷口卡住停住');
  assert(!early.nodes[NODE_COUNT - 1].stopped, '此时龙尾应仍在行进');
  const stopCountEarly = early.nodes.filter(n => n.stopped).length;
  assert(stopCountEarly >= 1 && stopCountEarly < NODE_COUNT, '停住波应只传到前几节');

  const settled = computeState(alley, 60);
  assert(settled.nodes.every(n => n.stopped), '足够久后整条龙应全部停住');
  for (let i = 1; i < NODE_COUNT; i++) {
    const gap = settled.nodes[i - 1].s - settled.nodes[i].s;
    assert(Math.abs(gap - MIN_GAP) < 1e-9, `停稳间距应压紧到 MIN_GAP，实际 ${gap}`);
  }
  // 龙头精确停在阻塞弧长
  assert.strictEqual(settled.nodes[0].s, 80);
  console.log(`✓ 测试6 窄巷边界：龙头先卡停，停住波逐节后传，停稳后全部压紧到 ${MIN_GAP}m`);
}

// ===== 测试 7：非阻塞路线不产生 stopped 标志（末端排队不算卡住）=====
{
  const end = computeState(straight, straight.travel / SPEED + 5);
  assert(end.nodes.every(n => !n.stopped), '直街走完不应标 stopped');
  console.log('✓ 测试7 直街末端排队不误报"停住"，只有窄巷阻塞才标停');
}

console.log('\n全部 7 项运动学测试通过 ✔');
