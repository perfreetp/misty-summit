// 视觉截图：初始机壳 / 开侧板 / 选中高亮 / 卡死
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'coin-pusher.html'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(__dirname, 'shot-1-closed.png') });

  // 打开侧板
  await page.evaluate(() => { window.DB.S.panelTarget = 2.0; });
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.DB.setSelected(1)); // 选中凸轮
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(__dirname, 'shot-2-open-select.png') });

  // 转到推板前推、币堆受推的时刻
  await page.evaluate(() => window.DB.setSelected(3)); // 选中推板
  await page.waitForTimeout(2600);
  await page.screenshot({ path: path.join(__dirname, 'shot-3-push.png') });

  // 卡死
  await page.evaluate(() => document.getElementById('b-jam').click());
  await page.waitForTimeout(5200);
  await page.screenshot({ path: path.join(__dirname, 'shot-4-jam.png') });

  // 拖时间轴回退
  await page.evaluate(() => {
    const s = window.DB.scrub; s.value = Math.floor(s.max * 0.5); s.dispatchEvent(new Event('input'));
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(__dirname, 'shot-5-scrub.png') });

  console.log('errors:', errs.length, errs.join('; '));
  await browser.close();
})();
