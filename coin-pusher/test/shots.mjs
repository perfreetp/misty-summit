import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'file://' + path.join(root, 'index.html').replace(/\\/g, '/');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto(url);
await page.waitForFunction(() => typeof frames !== 'undefined');

// 初始堆叠
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(root, 'test', 'v1-initial.png') });

// 运行几秒后
await page.waitForTimeout(4000);
await page.screenshot({ path: path.join(root, 'test', 'v2-running.png') });

// 开支撑关系
await page.click('#supBtn');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'test', 'v3-support.png') });
await page.click('#supBtn');

// 改灯光角度(低角度长阴影)
await page.evaluate(() => {
  el = 0.28; az = 0.3; updateLamp();
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(root, 'test', 'v4-lowlight.png') });

// 拖回早期帧
await page.evaluate(() => {
  const s = document.getElementById('tlSlider');
  s.value = 3; s.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(root, 'test', 'v5-scrubbed.png') });

// 外壳调更透明
await page.evaluate(() => {
  const op = document.getElementById('op'); op.value = 35; op.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'test', 'v6-shell.png') });

console.log('shots done');
await browser.close();
