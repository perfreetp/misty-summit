import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'file://' + path.join(root, 'index.html').replace(/\\/g, '/');
const browser = await chromium.launch({ headless: true });

async function freshPage() {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => typeof frames !== 'undefined' && frames.length > 120, null, { timeout: 20000 });
  return { p, errs };
}

// 两个独立页面跑到同一帧,快照应逐位一致(确定性)
const a = await freshPage(), b = await freshPage();
const fa = await a.p.evaluate(() => Array.from(frames[120]));
const fb = await b.p.evaluate(() => Array.from(frames[120]));
let maxDiff = 0;
for (let i = 0; i < fa.length; i++) maxDiff = Math.max(maxDiff, Math.abs(fa[i] - fb[i]));
console.log('determinism: two pages frame120 maxDiff =', maxDiff, maxDiff === 0 ? 'PASS' : 'FAIL');

// 时间轴回溯:记录帧80,拖到别处再拖回,必须完全还原
const probe = await a.p.evaluate(() => Array.from(frames[80]).slice(0, 8));
await a.p.evaluate(() => {
  const s = document.getElementById('tlSlider');
  s.value = 80; s.dispatchEvent(new Event('input', { bubbles: true }));
});
await a.p.waitForTimeout(200);
const restored = await a.p.evaluate(() => {
  const f = frames[frameIdx];
  return { idx: frameIdx, len: frames.length, head: Array.from(f).slice(0, 8) };
});
const scrubOk = restored.idx === 80 && restored.len === 81 &&
  restored.head.every((v, i) => Math.abs(v - probe[i]) < 1e-9);
console.log('scrub restore:', scrubOk ? 'PASS' : 'FAIL', JSON.stringify(restored).slice(0, 90));

// 灯光拖动:切灯光模式拖拽,方位角改变且阴影方向随之变化
const az0 = await a.p.evaluate(() => az);
await a.p.click('#modeSeg button[data-mode="light"]');
const box = await a.p.locator('#scene').boundingBox();
await a.p.mouse.move(box.x + 700, box.y + 400);
await a.p.mouse.down();
await a.p.mouse.move(box.x + 540, box.y + 470, { steps: 8 });
await a.p.mouse.up();
const az1 = await a.p.evaluate(() => az);
const dirChanged = await a.p.evaluate(() => {
  const d = dirLight.direction;
  return Math.abs(d.x) + Math.abs(d.z);
});
console.log('lamp drag az:', az0.toFixed(2), '->', az1.toFixed(2),
  Math.abs(az1 - az0) > 0.01 && dirChanged > 0 ? 'PASS' : 'FAIL');

// 支撑关系开关
await a.p.click('#supBtn');
const sup = await a.p.evaluate(() => showSupport);
console.log('support viz toggle:', sup ? 'PASS' : 'FAIL');

console.log('page errors:', [...a.errs, ...b.errs].length ? [...a.errs, ...b.errs] : 'none');
await browser.close();
const ok = maxDiff === 0 && scrubOk && Math.abs(az1 - az0) > 0.01 && sup && [...a.errs, ...b.errs].length === 0;
console.log(ok ? 'CORE PASS' : 'CORE FAIL');
process.exit(ok ? 0 : 1);
