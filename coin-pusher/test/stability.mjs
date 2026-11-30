import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'file://' + path.join(root, 'index.html').replace(/\\/g, '/');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => typeof frames !== 'undefined', null, { timeout: 15000 });

function probe(label) {
  return page.evaluate(() => {
    const ys = coins.map(c => c.body.position.y);
    const speeds = coins.map(c => c.body.velocity.length());
    const tilted = coins.filter(c => {
      const q = c.body.quaternion;
      const upY = 1 - 2 * (q.x * q.x + q.z * q.z); // 币面法向的世界Y分量,<0.85 才算真正翻倒
      return upY < 0.85;
    }).length;
    return {
      t: +(frameIdx * RECORD_DT).toFixed(2),
      yMin: +Math.min(...ys).toFixed(3), yMax: +Math.max(...ys).toFixed(3),
      vMax: +Math.max(...speeds).toFixed(3),
      vMean: +(speeds.reduce((a, b) => a + b, 0) / speeds.length).toFixed(3),
      tilted, active: coins.filter(c => c.active).length,
      countA, countB, frames: frames.length,
    };
  }).then(r => console.log(label, JSON.stringify(r)));
}

await probe('t~1s   ');
await page.waitForTimeout(8000);
await probe('t~9s   ');
await page.evaluate(() => document.getElementById('speedSeg').querySelector('button[data-sp="2"]').click());
await page.waitForTimeout(15000); // 再推 30 仿真秒
await probe('t~39s  ');
await page.waitForTimeout(15000); // 再推 30 仿真秒
await probe('t~69s  ');
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
