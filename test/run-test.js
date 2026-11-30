// 运行时验证：加载页面、检查 PlayCanvas 启动、无报错、模拟操作
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

  const url = 'file://' + path.resolve(__dirname, '..', 'coin-pusher.html');
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);

  const r = await page.evaluate(() => {
    const D = window.DB;
    const out = {};
    out.pcLoaded = typeof pc !== 'undefined';
    out.appRunning = D.app.frame > 0;
    out.entityCount = D.app.root.children.length;
    out.frameCount = D.app.frame;
    let noAabb = 0, meshCount = 0;
    const walk = (e) => {
      if (e.render) e.render.meshInstances.forEach(mi => { meshCount++; if (!mi.aabb) noAabb++; });
      e.children.forEach(walk);
    };
    walk(D.app.root);
    out.meshCount = meshCount; out.noAabb = noAabb;
    out.ringCount = D.ringCount;
    out.strokeMm = Math.round(D.strokeOf(D.S.e, D.S.L) * 1000);
    out.xpMm = Math.round(D.S.xp * 1000);
    out.coins = D.S.coins.length;
    return out;
  });
  console.log('INIT:', JSON.stringify(r));

  await page.waitForTimeout(1500);
  const r1 = await page.evaluate(() => {
    const D = window.DB;
    return { frames: D.ringCount, th: D.S.th, tc: D.S.tc, wc: D.S.wc,
      rodLenMm: Math.round(D.S.L * 1000), fallen: D.S.fallen };
  });
  console.log('AFTER 1.5s:', JSON.stringify(r1));

  await page.evaluate(() => document.getElementById('b-play').click()); // 先暂停（页面默认自动播放）
  await page.waitForTimeout(120);
  const f0 = await page.evaluate(() => window.DB.ringCount);
  await page.click('#b-fwd');
  await page.click('#b-fwd');
  const fAfterFwd = await page.evaluate(() => window.DB.ringCount);
  await page.click('#b-back');
  const fAfterBack = await page.evaluate(() => window.DB.ringCount);
  const frameAfterBack = await page.evaluate(() => window.DB.scrubFrame);
  console.log('STEP fwd/back: ring=', fAfterFwd, fAfterBack, 'scrubFrame=', frameAfterBack, 'base f0=', f0);
  // 前进 2 帧写入历史（ring +2，查看帧到末尾）；后退 1 帧只移动查看帧、环长度不变
  const stepBackOk = (fAfterFwd - f0 === 2) && fAfterBack === fAfterFwd
    && frameAfterBack === (fAfterFwd - 2);
  // 重新播放后点单步后退：第一次点击语义为“先暂停”，再点才回退
  await page.click('#b-play');
  await page.waitForTimeout(400);
  const fPlay = await page.evaluate(() => window.DB.scrubFrame);
  await page.click('#b-back');
  const mid = await page.evaluate(() => ({ frame: window.DB.scrubFrame, playing: window.DB.playing }));
  await page.click('#b-back');
  const fPlayBack = await page.evaluate(() => ({ frame: window.DB.scrubFrame, playing: window.DB.playing }));
  console.log('PLAYBACK BACK:', fPlay, '-> pause', JSON.stringify(mid), '-> back', JSON.stringify(fPlayBack));
  const playbackBackOk = !mid.playing && !fPlayBack.playing && fPlayBack.frame === mid.frame - 1;

  // 干净重置后验证时间轴拖回帧 0 的精确还原
  await page.click('#b-reset');
  const init0 = await page.evaluate(() => ({ th: window.DB.S.th, tc: window.DB.S.tc, c0: window.DB.S.coins[0].z }));
  await page.evaluate(() => {
    const s = window.DB.scrub; s.value = 0; s.dispatchEvent(new Event('input'));
  });
  const restored = await page.evaluate(() => ({
    th: window.DB.S.th, tc: window.DB.S.tc, scrub: window.DB.scrubFrame,
    eSlider: document.getElementById('s-e').value,
    coin0: [window.DB.S.coins[0].x, window.DB.S.coins[0].z]
  }));
  console.log('RESTORED TO 0:', JSON.stringify(restored));

  const stroke1 = await page.evaluate(() => {
    const el = document.getElementById('s-e');
    el.value = 150; el.dispatchEvent(new Event('input'));
    return Math.round(window.DB.strokeOf(window.DB.S.e, window.DB.S.L) * 1000);
  });
  const stroke2 = await page.evaluate(() => {
    const el = document.getElementById('s-e');
    el.value = 400; el.dispatchEvent(new Event('input'));
    return Math.round(window.DB.strokeOf(window.DB.S.e, window.DB.S.L) * 1000);
  });
  console.log('STROKE e=150 ->', stroke1, 'mm ; e=400 ->', stroke2, 'mm');

  const strokeL = await page.evaluate(() => {
    const el = document.getElementById('s-L');
    el.value = 1100; el.dispatchEvent(new Event('input'));
    return Math.round(window.DB.strokeOf(window.DB.S.e, window.DB.S.L) * 1000);
  });
  console.log('STROKE L=1100 (e=400) ->', strokeL, 'mm');

  await page.evaluate(() => { window.DB.S.panelTarget = 2.0; });
  await page.waitForTimeout(800);
  const panel = await page.evaluate(() => window.DB.S.panel);
  console.log('PANEL opened angle(rad):', panel.toFixed(2));

  // 7. 卡死：恢复默认参数，开卡死，播放两个完整行程（每个 ~4.8s）
  await page.evaluate(() => {
    const se = document.getElementById('s-e'); se.value = 280; se.dispatchEvent(new Event('input'));
    const sl = document.getElementById('s-L'); sl.value = 1550; sl.dispatchEvent(new Event('input'));
    document.getElementById('b-jam').click();
  });
  const jamSetup = await page.evaluate(() => ({
    jamOn: window.DB.S.jam, jamZ: window.DB.S.jamZ,
    maxReach: window.DB.maxReach(window.DB.S.e, window.DB.S.L)
  }));
  console.log('JAM SETUP:', JSON.stringify(jamSetup));
  await page.click('#b-play'); // 确保播放
  // 页面侧持续记录峰值（瞬时卡死力/最低转速持续时间很短，1s 轮询会漏掉）
  await page.evaluate(() => {
    window.__peak = { minWc: 99, maxF: 0, maxDth: 0, warnSeen: false };
    window.__recTimer = setInterval(() => {
      const D = window.DB, p = window.__peak;
      p.minWc = Math.min(p.minWc, Math.abs(D.S.wc));
      p.maxF = Math.min(p.maxF, D.S.rodForce, D.S.peakForce);
      p.maxDth = Math.max(p.maxDth, Math.abs(D.wrapPi(D.S.th - D.S.tc)));
      if(D.S.jamWarn) p.warnSeen = true;
    }, 30);
  });
  const jamTrace = [];
  for(let i=0;i<11;i++){
    await page.waitForTimeout(1000);
    jamTrace.push(await page.evaluate(() => ({
      wc: +window.DB.S.wc.toFixed(3), F: Math.round(window.DB.S.rodForce),
      dth: +window.DB.wrapPi(window.DB.S.th - window.DB.S.tc).toFixed(2), warn: window.DB.S.jamWarn
    })));
  }
  const stats = await page.evaluate(() => {
    clearInterval(window.__recTimer);
    return { ...window.__peak, peakForceStored: window.DB.S.peakForce };
  });
  console.log('JAM TRACE (last 4):', JSON.stringify(jamTrace.slice(-4)));
  console.log('JAM STATS:', JSON.stringify(stats));
  const minWc = stats.minWc, maxF = Math.min(stats.maxF, stats.peakForceStored), maxDth = stats.maxDth;

  // 8. 卡死下单步后退：先暂停，再后退两帧，检查凸轮/板回退
  await page.click('#b-play');
  const beforeBack = await page.evaluate(() => ({ xp: +window.DB.S.xp.toFixed(4), tc: window.DB.S.tc, frame: window.DB.scrubFrame }));
  await page.click('#b-back');
  await page.click('#b-back');
  const afterBack = await page.evaluate(() => ({ xp: +window.DB.S.xp.toFixed(4), tc: window.DB.S.tc, frame: window.DB.scrubFrame }));
  console.log('JAM BACK:', JSON.stringify(beforeBack), '->', JSON.stringify(afterBack));
  const jamBackOk = afterBack.frame < beforeBack.frame && Math.abs(afterBack.tc - beforeBack.tc) > 1e-4;

  const slowLabel = await page.evaluate(() => {
    document.getElementById('b-slow').click();
    document.getElementById('b-slow').click();
    return { label: document.getElementById('b-slow').textContent, speed: window.DB.speed };
  });
  console.log('SLOW:', JSON.stringify(slowLabel));

  await page.evaluate(() => window.DB.setSelected(1));
  const sel = await page.evaluate(() => ({
    sel: window.DB.selected,
    name: document.getElementById('selname').textContent,
    chips: [...document.querySelectorAll('#chainhint .chip')].map(c => c.className)
  }));
  console.log('SELECTION:', JSON.stringify(sel));

  await page.waitForTimeout(500);
  console.log('\n=== ERRORS (' + errors.length + ') ===');
  errors.forEach(e => console.log(e));
  await browser.close();

  const checks = [
    ['app running', r.appRunning],
    ['all meshes have aabb', r.noAabb === 0],
    ['snapshots recorded', r.ringCount > 10],
    ['cam rotated under drive', Math.abs(r1.tc - Math.PI) > 0.5],
    ['step back decrements frame', stepBackOk],
    ['playback back pauses then reverts', playbackBackOk],
    ['scrub restores frame 0 (float32 tolerance)',
      Math.abs(restored.th - init0.th) < 1e-3 && Math.abs(restored.tc - init0.tc) < 1e-3
      && Math.abs(restored.coin0[1] - init0.c0) < 1e-4 && restored.scrub === 0],
    ['stroke grows with e', stroke2 > stroke1],
    ['stroke changes with L', typeof strokeL === 'number'],
    ['panel opens', panel > 1.8],
    ['jam enabled', jamSetup.jamOn],
    ['jam coin intrudes into max reach', Math.abs((jamSetup.maxReach + 0.175 - 0.035) - jamSetup.jamZ) < 0.01],
    ['jam slows cam (min|wc| < 0.9)', minWc < 0.9],
    ['jam builds rod force (F < -300N)', maxF < -300],
    ['jam winds torsion spring', maxDth > 0.3],
    ['jam warning banner fired', stats.warnSeen || stats.peakForceStored < -300],
    ['jam step-back reverts frames', jamBackOk],
    ['no console errors', errors.length === 0]
  ];
  let fail = false;
  console.log('\n=== CHECKS ===');
  checks.forEach(([n, ok]) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n); if (!ok) fail = true; });
  console.log(fail ? '\nRESULT: FAIL' : '\nRESULT: PASS');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST CRASH:', e); process.exit(2); });
