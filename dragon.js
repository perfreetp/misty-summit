/* =====================================================================
 * 元宵龙灯巡街 —— Babylon.js 三维场景
 *
 * 设计核心：全部运动状态都是时间 t 的纯函数 computeState(t)
 *   1. 龙头沿 Catmull-Rom 样条按弧长匀速前进（唯一主动节点）
 *   2. 龙身递归跟随：s_i = s_{i-1} - (固定间距 L + 避让拉长量)
 *      间距约束 + 样条采样 ⇒ 转弯自然甩出弧线，不会硬折
 *   3. 避让偏移是路径弧长 s 的函数 ⇒ 谁先到街口谁先侧，后到的跟着侧
 *   4. 拉长量是时间脉冲，指数收拢，同样由头向尾逐节传播
 *   5. 窄巷模式给龙头一个弧长阻塞点，约束递归自动产生逐节停住/压紧
 *   6. 时间轴回拖 = 换个 t 重新计算，所有状态天然精确复现
 * ===================================================================== */
(function () {
  'use strict';
  const B = BABYLON;

  /* ---------------- 确定性随机（场景布置可复现） ---------------- */
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = mulberry32(20260214); // 元宵节固定种子

  /* ---------------- 全局常量 ---------------- */
  const NODE_COUNT = 12;          // 1 龙头 + 10 龙身 + 1 龙尾
  const GAP = 2.0;                // 固定间距 L（米）
  const MIN_GAP = 1.05;           // 窄巷停车时的最小压紧间距
  const SPEED = 3.0;              // 巡街速度 m/s
  const AVOID_HALF_WIDTH = 7.0;   // 街口避让影响区半宽（沿弧长）
  const STRETCH_AMP = 1.2;        // 间距拉长脉冲系数（峰值拉长约 0.4m）
  const STRETCH_TAU = 0.9;        // 拉长后指数收拢时间常数（秒）
  const NODE_Y = 1.05;            // 龙身悬挂高度

  /* ================= 一、Babylon 引擎与场景 ================= */
  const canvas = document.getElementById('renderCanvas');
  const engine = new B.Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true });
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.043, 0.027, 0.075, 1);
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogColor = new B.Color3(0.07, 0.05, 0.11);
  scene.fogDensity = 0.012;

  const camera = new B.ArcRotateCamera('cam', -Math.PI / 2, 0.85, 34,
    new B.Vector3(0, 1, 0), scene);
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 8;
  camera.upperRadiusLimit = 120;
  camera.upperBetaLimit = Math.PI / 2 - 0.04;
  camera.wheelDeltaPercentage = 0.012;
  camera.fov = 0.95;

  const hemi = new B.HemisphericLight('hemi', new B.Vector3(0, 1, 0), scene);
  hemi.intensity = 0.55;
  hemi.diffuse = new B.Color3(0.75, 0.72, 0.95);
  hemi.groundColor = new B.Color3(0.18, 0.1, 0.16);

  const glow = new B.GlowLayer('glow', scene);
  glow.intensity = 0.9;

  /* ================= 二、材质工厂 ================= */
  function stdMat(name, diffuse, emissive, specular) {
    const m = new B.StandardMaterial(name, scene);
    m.diffuseColor = B.Color3.FromHexString(diffuse);
    if (emissive) m.emissiveColor = B.Color3.FromHexString(emissive);
    m.specularColor = B.Color3.FromHexString(specular || '#111111');
    return m;
  }
  const matStone   = stdMat('stone',   '#454c57', null, '#222428');
  const matWalk    = stdMat('walk',    '#5a5360', null, '#26222a');
  const matWood    = stdMat('wood',    '#6b4630', null, '#1a0f08');
  const matRed     = stdMat('red',     '#a5231f', '#5a0f0d', '#220808');
  const matDeepRed = stdMat('deepRed', '#7c1a18', '#3d0b0a', '#180606');
  const matGold    = stdMat('gold',    '#d9a441', '#7a5314', '#3a2c08');
  const matBamboo  = stdMat('bamboo',  '#8a6b3f', '#2a1f0e', '#1a1208');
  const matWall    = stdMat('wall',    '#3d3446', null, '#15101a');
  const matGate    = stdMat('gate',    '#5a2a24', '#240b08', '#180606');

  /* ================= 三、静态街道世界 ================= */
  /* ---------- 青石板地面（DynamicTexture 画石板缝） ---------- */
  function makeGroundTexture() {
    const tex = new B.DynamicTexture('groundTex', { width: 1024, height: 1024 }, scene, false);
    const ctx = tex.getContext();
    ctx.fillStyle = '#39414b';
    ctx.fillRect(0, 0, 1024, 1024);
    // 错缝青石板
    const tileH = 64, tileW = 128;
    for (let row = 0; row < 1024 / tileH; row++) {
      const off = (row % 2) * tileW / 2;
      for (let col = -1; col < 9; col++) {
        const x = col * tileW + off;
        const shade = 48 + Math.floor(rnd() * 26);
        ctx.fillStyle = `rgb(${shade - 8},${shade - 2},${shade + 8})`;
        ctx.fillRect(x + 2, row * tileH + 2, tileW - 4, tileH - 4);
      }
    }
    ctx.strokeStyle = 'rgba(15,18,24,.85)';
    ctx.lineWidth = 3;
    for (let row = 0; row <= 1024 / tileH; row++) {
      ctx.beginPath(); ctx.moveTo(0, row * tileH); ctx.lineTo(1024, row * tileH); ctx.stroke();
    }
    tex.update();
    tex.uScale = 24; tex.vScale = 24;
    return tex;
  }
  const groundTex = makeGroundTexture();
  matStone.diffuseTexture = groundTex;

  const mainStreet = B.MeshBuilder.CreateGround('mainStreet', { width: 160, height: 16 }, scene);
  mainStreet.position.z = 0;
  mainStreet.material = matStone;
  const crossStreet = B.MeshBuilder.CreateGround('crossStreet', { width: 16, height: 160 }, scene);
  crossStreet.position.x = 0;
  crossStreet.material = matStone;

  // 人行道台基
  function sidewalk(name, x, z, w, d) {
    const m = B.MeshBuilder.CreateBox(name, { width: w, depth: d, height: 0.12 }, scene);
    m.position.set(x, 0.06, z);
    m.material = matWalk;
    return m;
  }
  sidewalk('walkN1', 0, 9.6, 160, 3.0);
  sidewalk('walkS1', 0, -9.6, 160, 3.0);
  sidewalk('walkE1', 9.6, 0, 3.0, 160);
  sidewalk('walkW1', -9.6, 0, 3.0, 160);

  /* ---------- 建筑立面纹理 ---------- */
  function makeFacadeTexture(seed) {
    const r = mulberry32(seed);
    const tex = new B.DynamicTexture('facade' + seed, { width: 512, height: 512 }, scene, false);
    const ctx = tex.getContext();
    ctx.fillStyle = '#2c2433';
    ctx.fillRect(0, 0, 512, 512);
    // 木柱
    ctx.fillStyle = '#46303a';
    for (let x = 0; x < 512; x += 128) ctx.fillRect(x, 0, 14, 512);
    // 花窗（部分亮灯）
    for (let y = 60; y < 470; y += 140) {
      for (let x = 28; x < 480; x += 128) {
        const lit = r() > 0.45;
        ctx.fillStyle = lit ? '#f2b957' : '#17121d';
        ctx.fillRect(x, y, 76, 86);
        ctx.strokeStyle = '#5a3d22';
        ctx.lineWidth = 5;
        ctx.strokeRect(x, y, 76, 86);
        ctx.beginPath();
        ctx.moveTo(x + 38, y); ctx.lineTo(x + 38, y + 86);
        ctx.moveTo(x, y + 43); ctx.lineTo(x + 76, y + 43);
        ctx.stroke();
      }
    }
    tex.update();
    return tex;
  }
  const facadeMats = [1, 2, 3].map(s => {
    const m = new B.StandardMaterial('facadeMat' + s, scene);
    const t = makeFacadeTexture(s * 777);
    m.diffuseTexture = t;
    m.emissiveTexture = t;
    m.emissiveColor = new B.Color3(0.55, 0.42, 0.25);
    m.specularColor = B.Color3.Black();
    return m;
  });

  function building(x, z, w, d, h, rot, matIdx) {
    const b = B.MeshBuilder.CreateBox('bld', { width: w, depth: d, height: h }, scene);
    b.position.set(x, h / 2 + 0.12, z);
    b.rotation.y = rot || 0;
    b.material = facadeMats[matIdx % 3];
  }
  for (let i = 0; i < 7; i++) {
    const x = -66 + i * 22;
    if (Math.abs(x) > 13) {
      building(x, 14.5, 14, 8, 9 + rnd() * 5, 0, i);
      building(x, -14.5, 14, 8, 9 + rnd() * 5, Math.PI, i + 1);
    }
  }
  for (let i = 0; i < 6; i++) {
    const z = -22 - i * 20;
    building(14.5, z, 8, 13, 9 + rnd() * 5, -Math.PI / 2, i);
    building(-14.5, z, 8, 13, 9 + rnd() * 5, Math.PI / 2, i + 1);
  }

  /* ---------- 摊位 ---------- */
  const canopyColors = ['#b03a2e', '#c87b2a', '#8a5a9e', '#2e7d6b'];
  function stall(x, z, rot, colorHex, encroaching) {
    const root = new B.TransformNode('stall', scene);
    root.position.set(x, 0, z);
    root.rotation.y = rot || 0;
    const table = B.MeshBuilder.CreateBox('table', { width: 2.6, depth: 1.4, height: 0.18 }, scene);
    table.parent = root; table.position.y = 0.95; table.material = matWood;
    const legGeo = [
      [-1.1, -0.55], [1.1, -0.55], [-1.1, 0.55], [1.1, 0.55]
    ];
    legGeo.forEach(([lx, lz]) => {
      const leg = B.MeshBuilder.CreateBox('leg', { width: 0.12, depth: 0.12, height: 0.9 }, scene);
      leg.parent = root; leg.position.set(lx, 0.45, lz); leg.material = matWood;
    });
    const canopyMat = stdMat('canopy' + x + z, colorHex, null, '#1a0a0a');
    const canopy = B.MeshBuilder.CreateCylinder('canopy',
      { diameterTop: 0.4, diameterBottom: 3.2, height: 0.9, tessellation: 4 }, scene);
    canopy.parent = root; canopy.position.y = 2.55; canopy.rotation.y = Math.PI / 4;
    canopy.material = canopyMat;
    const pole = B.MeshBuilder.CreateCylinder('pole', { diameter: 0.09, height: 2.2 }, scene);
    pole.parent = root; pole.position.y = 1.55; pole.material = matBamboo;
    const lantern = B.MeshBuilder.CreateSphere('slantern', { diameter: 0.55, segments: 10 }, scene);
    lantern.parent = root; lantern.position.set(0.9, 1.85, 0.55); lantern.material = matRed;
    // 摊上的货筐
    const goods = B.MeshBuilder.CreateCylinder('goods', { diameter: 0.7, height: 0.4, tessellation: 10 }, scene);
    goods.parent = root; goods.position.set(-0.5, 1.22, 0);
    goods.material = encroaching ? matGold : matBamboo;
    return root;
  }
  stall(-30, 5.2, 0, canopyColors[0]);
  stall(-16, -5.2, Math.PI, canopyColors[1]);
  stall(14, 5.2, 0, canopyColors[2]);
  stall(28, -5.2, Math.PI, canopyColors[3]);
  stall(5.2, -26, -Math.PI / 2, canopyColors[0]);
  stall(-5.2, -42, Math.PI / 2, canopyColors[2]);
  // 街口斜向占道摊位 —— 龙灯避让的直接原因
  const encroacher = stall(3.6, 3.7, Math.PI / 4, '#b03a2e', true);

  /* ---------- 看灯人群（thin instances，一次绘制） ---------- */
  function makeCrowdTemplate() {
    const body = B.MeshBuilder.CreateCylinder('body', { height: 1.1, diameterTop: 0.42, diameterBottom: 0.5, tessellation: 8 }, scene);
    body.position.y = 0.75;
    const head = B.MeshBuilder.CreateSphere('head', { diameter: 0.36, segments: 8 }, scene);
    head.position.y = 1.48;
    // 合并成一个普通 mesh，直接作为 thin instance 载体
    return B.Mesh.MergeMeshes([body, head], true, true);
  }
  const crowdCarrier = makeCrowdTemplate();
  const crowdSpots = [];
  for (let x = -60; x <= 60; x += 4) {
    if (Math.abs(x) > 11) {
      crowdSpots.push([x + rnd() * 1.6, 6.6 + rnd() * 1.8, rnd() * Math.PI * 2]);
      crowdSpots.push([x + rnd() * 1.6, -6.6 - rnd() * 1.8, rnd() * Math.PI * 2]);
    }
  }
  for (let z = -16; z >= -66; z -= 4) {
    crowdSpots.push([6.6 + rnd() * 1.8, z + rnd() * 1.6, rnd() * Math.PI * 2]);
    crowdSpots.push([-6.6 - rnd() * 1.8, z + rnd() * 1.6, rnd() * Math.PI * 2]);
  }
  const crowdMat = new B.StandardMaterial('crowdMat', scene);
  crowdMat.diffuseColor = new B.Color3(0.8, 0.75, 0.7);
  crowdMat.specularColor = B.Color3.Black();
  crowdCarrier.material = crowdMat;
  const crowdMatrix = new Float32Array(crowdSpots.length * 16);
  const crowdColor = new Float32Array(crowdSpots.length * 4);
  const clothing = ['#c94f4f', '#3e6ea8', '#d9a441', '#5d8f5a', '#7d5ba6', '#c97b4a', '#4a9d9d'];
  crowdSpots.forEach(([x, z, rot], i) => {
    const sc = 0.85 + rnd() * 0.35;
    const m = B.Matrix.Compose(new B.Vector3(sc, sc, sc),
      B.Quaternion.FromEulerAngles(0, rot, 0), new B.Vector3(x, 0.12, z));
    m.copyToArray(crowdMatrix, i * 16);
    const c = B.Color3.FromHexString(clothing[Math.floor(rnd() * clothing.length)]);
    crowdColor.set([c.r, c.g, c.b, 1], i * 4);
  });
  // 载体留在原点并隐藏本体（visibility=0 不影响 thin instances），实例矩阵均为世界坐标
  crowdCarrier.visibility = 0;
  crowdCarrier.thinInstanceSetBuffer('matrix', crowdMatrix);
  crowdCarrier.thinInstanceSetBuffer('color', crowdColor);

  /* ---------- 街灯牌楼与挂灯 ---------- */
  function gantry(x) {
    const poleL = B.MeshBuilder.CreateCylinder('gp', { diameter: 0.16, height: 4.6 }, scene);
    poleL.position.set(x, 2.3, 6.2); poleL.material = matWood;
    const poleR = poleL.createInstance('gp2'); poleR.position.z = -6.2;
    const bar = B.MeshBuilder.CreateCylinder('gb', { diameter: 0.14, height: 12.6 }, scene);
    bar.position.set(x, 4.5, 0); bar.rotation.z = Math.PI / 2; bar.material = matWood;
    [-3, 0, 3].forEach(dz => {
      const lamp = B.MeshBuilder.CreateSphere('glamp', { diameter: 0.7, segments: 10 }, scene);
      lamp.position.set(x, 4.05, dz); lamp.material = matRed;
    });
  }
  gantry(-24); gantry(24); gantry(0);
  // 街口两盏真实点光源（控制灯光数量保流畅）
  [[-24, 0], [0, 0]].forEach(([x, z]) => {
    const pl = new B.PointLight('streetLight', new B.Vector3(x, 3.8, z), scene);
    pl.diffuse = new B.Color3(1, 0.65, 0.3);
    pl.intensity = 26;
    pl.range = 16;
  });

  /* ---------- 街口横幅 ---------- */
  function makeBanner() {
    const tex = new B.DynamicTexture('bannerTex', { width: 1024, height: 256 }, scene, false);
    const ctx = tex.getContext();
    ctx.fillStyle = '#7c1a18'; ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 10; ctx.strokeRect(12, 12, 1000, 232);
    ctx.fillStyle = '#f4c46a';
    ctx.font = 'bold 130px "Microsoft YaHei", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('元宵佳節 · 龍燈巡街', 512, 132);
    tex.update();
    const m = new B.StandardMaterial('bannerMat', scene);
    m.diffuseTexture = tex; m.emissiveTexture = tex;
    m.emissiveColor = new B.Color3(0.5, 0.35, 0.18);
    m.specularColor = B.Color3.Black();
    const plane = B.MeshBuilder.CreatePlane('banner', { width: 9, height: 2.2 }, scene);
    plane.position.set(0, 5.6, 6.3);
    plane.material = m;
    return plane;
  }
  makeBanner();

  /* ---------- 月亮与星空 ---------- */
  const moon = B.MeshBuilder.CreateSphere('moon', { diameter: 6, segments: 16 }, scene);
  moon.position.set(-42, 46, -60);
  moon.material = stdMat('moon', '#e8e4d4', '#9a9684', '#000000');
  const starCount = 160;
  const starCarrier = B.MeshBuilder.CreateSphere('stars', { diameter: 0.35, segments: 6 }, scene);
  starCarrier.material = stdMat('starMat', '#ffffff', '#cfd6ff', '#000000');
  const starMat = new Float32Array(starCount * 16);
  for (let i = 0; i < starCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = 55 + rnd() * 35;
    const y = 28 + rnd() * 38;
    const m = B.Matrix.Translation(Math.cos(ang) * rad, y, Math.sin(ang) * rad - 10);
    m.copyToArray(starMat, i * 16);
  }
  starCarrier.visibility = 0;   // 只渲染 thin instances，载体本体隐藏
  starCarrier.thinInstanceSetBuffer('matrix', starMat);

  /* ---------- 窄巷巷口（仅③号路线显示） ---------- */
  const gateRoot = new B.TransformNode('alleyGate', scene);
  gateRoot.setEnabled(false);
  const GATE_X = 18;
  const GATE_HALF = 0.85;                 // 净宽 1.7m
  function gatePart(geo, pos) {
    geo.parent = gateRoot; geo.position = pos; geo.material = matGate; return geo;
  }
  gatePart(B.MeshBuilder.CreateBox('pillar', { width: 0.8, depth: 2.4, height: 4.2 }, scene),
    new B.Vector3(GATE_X + GATE_HALF + 0.4, 2.1, 0));
  gatePart(B.MeshBuilder.CreateBox('pillar2', { width: 0.8, depth: 2.4, height: 4.2 }, scene),
    new B.Vector3(GATE_X - GATE_HALF - 0.4, 2.1, 0));
  gatePart(B.MeshBuilder.CreateBox('lintel', { width: 3.3, depth: 2.6, height: 0.7 }, scene),
    new B.Vector3(GATE_X, 4.45, 0));
  // 巷墙
  const wallN = B.MeshBuilder.CreateBox('wallN', { width: 40, depth: 0.6, height: 5 }, scene);
  wallN.parent = gateRoot; wallN.position.set(GATE_X + 20, 2.5, 2.2); wallN.material = matWall;
  const wallS = wallN.createInstance('wallS'); wallS.position.z = -2.2;
  // 巷口尺寸提示牌
  const gateTex = new B.DynamicTexture('gateTex', { width: 512, height: 160 }, scene, false);
  const gctx = gateTex.getContext();
  gctx.fillStyle = '#f4e3bd'; gctx.fillRect(0, 0, 512, 160);
  gctx.fillStyle = '#7c1a18'; gctx.font = 'bold 62px "Microsoft YaHei", serif';
  gctx.textAlign = 'center'; gctx.textBaseline = 'middle';
  gctx.fillText('窄巷淨寬 1.7m', 256, 80);
  gateTex.update();
  const gateSignMat = new B.StandardMaterial('gateSignMat', scene);
  gateSignMat.diffuseTexture = gateTex; gateSignMat.emissiveTexture = gateTex;
  gateSignMat.emissiveColor = new B.Color3(0.45, 0.35, 0.2);
  gateSignMat.specularColor = B.Color3.Black();
  const gateSign = B.MeshBuilder.CreatePlane('gateSign', { width: 2.8, height: 0.85 }, scene);
  gateSign.parent = gateRoot;
  gateSign.position.set(GATE_X, 4.45, 1.36);
  gateSign.material = gateSignMat;

  /* ================= 四、龙灯本体 ================= */
  // 每节一个父节点 mesh（球体），龙头/龙尾装饰作为子节点，整体随父节点位姿变换
  const nodeMeshes = [];
  const connectorMeshes = [];

  function makeLanternBody(i, isTail) {
    const root = B.MeshBuilder.CreateSphere('node' + i, { diameter: 1.35, segments: 16 }, scene);
    root.scaling = new B.Vector3(1, 0.92, 1);
    const skin = i % 2 === 0 ? matRed : matDeepRed;
    root.material = skin;
    // 金色箍环
    [-0.42, 0.42].forEach(z => {
      const ring = B.MeshBuilder.CreateTorus('ring', { diameter: 1.36, thickness: 0.07, tessellation: 14 }, scene);
      ring.parent = root; ring.position.z = z; ring.material = matGold;
    });
    // 流苏
    const tassel = B.MeshBuilder.CreateCylinder('tassel', { diameterTop: 0.05, diameterBottom: 0.12, height: 0.55 }, scene);
    tassel.parent = root; tassel.position.y = -0.85; tassel.material = matGold;
    if (isTail) {
      const fin = B.MeshBuilder.CreateCylinder('tailfin',
        { diameterTop: 0.05, diameterBottom: 0.9, height: 1.5, tessellation: 4 }, scene);
      fin.parent = root; fin.position.z = -0.95; fin.rotation.x = Math.PI / 2;
      fin.material = matGold;
    }
    return root;
  }

  function makeDragonHead() {
    const root = B.MeshBuilder.CreateSphere('head', { diameter: 1.8, segments: 18 }, scene);
    root.scaling = new B.Vector3(1, 0.95, 1.15);   // 含角宽约 1.9m > 巷口 1.7m
    root.material = matDeepRed;
    // 吻部
    const snout = B.MeshBuilder.CreateBox('snout', { width: 1.25, height: 0.62, depth: 0.9 }, scene);
    snout.parent = root; snout.position.set(0, -0.12, 1.05); snout.material = matRed;
    // 双目（发光）
    [-0.48, 0.48].forEach(x => {
      const eye = B.MeshBuilder.CreateSphere('eye', { diameter: 0.26, segments: 10 }, scene);
      eye.parent = root; eye.position.set(x, 0.32, 0.78);
      eye.material = stdMat('eye' + x, '#ffe9a8', '#ffcf5a', '#000000');
    });
    // 龙角
    [-0.42, 0.42].forEach(x => {
      const horn = B.MeshBuilder.CreateCylinder('horn', { diameterTop: 0.04, diameterBottom: 0.16, height: 0.95 }, scene);
      horn.parent = root; horn.position.set(x, 0.95, -0.15);
      horn.rotation.x = -0.45; horn.material = matGold;
    });
    // 红色脊鬃
    for (let k = 0; k < 4; k++) {
      const crest = B.MeshBuilder.CreateSphere('crest', { diameter: 0.3, segments: 8 }, scene);
      crest.parent = root;
      crest.position.set(0, 0.78 - k * 0.06, 0.35 - k * 0.42);
      crest.material = matRed;
    }
    // 龙须
    [-0.5, 0.5].forEach(x => {
      const whisker = B.MeshBuilder.CreateCylinder('whisker', { diameter: 0.03, height: 1.3 }, scene);
      whisker.parent = root;
      whisker.position.set(x, -0.2, 1.35);
      whisker.rotation.x = Math.PI / 2 - 0.25;
      whisker.material = matGold;
    });
    // 下颚灯笼球
    const chin = B.MeshBuilder.CreateSphere('chin', { diameter: 0.5, segments: 10 }, scene);
    chin.parent = root; chin.position.set(0, -0.62, 0.55); chin.material = matRed;
    return root;
  }

  for (let i = 0; i < NODE_COUNT; i++) {
    const mesh = i === 0 ? makeDragonHead() : makeLanternBody(i, i === NODE_COUNT - 1);
    nodeMeshes.push(mesh);
  }
  for (let i = 1; i < NODE_COUNT; i++) {
    const conn = B.MeshBuilder.CreateCylinder('conn' + i, { diameter: 0.11, height: 1, tessellation: 8 }, scene);
    conn.material = matBamboo;
    connectorMeshes.push(conn);
  }
  // 龙头随灯（场景中第三盏真实点光源）
  const headLight = new B.PointLight('headLight', new B.Vector3(0, 0.5, 0.5), scene);
  headLight.diffuse = new B.Color3(1, 0.55, 0.25);
  headLight.intensity = 30;
  headLight.range = 14;
  headLight.parent = nodeMeshes[0];

  /* ================= 五、路径弧长表与纯函数运动学 ================= */
  // Catmull-Rom 控制点 → 稠密等弧长采样表
  function buildPathTable(controlPoints, step) {
    const curve = B.Curve3.CreateCatmullRomSpline(controlPoints, controlPoints.length * 40, false);
    const raw = curve.getPoints();
    const cum = [0];
    for (let k = 1; k < raw.length; k++) cum[k] = cum[k - 1] + B.Vector3.Distance(raw[k - 1], raw[k]);
    const total = cum[cum.length - 1];
    const pos = [];
    let seg = 0;
    for (let d = 0; d <= total + 1e-6; d += step) {
      while (seg < raw.length - 2 && cum[seg + 1] < d) seg++;
      const segLen = cum[seg + 1] - cum[seg];
      const f = segLen > 1e-9 ? (d - cum[seg]) / segLen : 0;
      pos.push(B.Vector3.Lerp(raw[seg], raw[seg + 1], f));
    }
    return { pos, step, total: (pos.length - 1) * step };
  }

  const UP = new B.Vector3(0, 1, 0);
  function tangentAt(table, i) {
    const n = table.pos.length;
    const a = table.pos[Math.max(0, i - 1)];
    const b = table.pos[Math.min(n - 1, i + 1)];
    return b.subtract(a).normalize();
  }

  // 弧长 s → 位置 / 切线 / 右法向；s<0 时沿起点切线向后外推（队伍尚未完全入场）
  function sampleAt(table, s) {
    if (s < 0) {
      const tan = tangentAt(table, 0);
      return {
        pos: table.pos[0].add(tan.scale(s)),
        tan,
        right: B.Vector3.Cross(tan, UP).normalize()
      };
    }
    const fi = Math.min(s / table.step, table.pos.length - 1.001);
    const i = Math.floor(fi), f = fi - i;
    const p = B.Vector3.Lerp(table.pos[i], table.pos[i + 1], f);
    const tan = tangentAt(table, i + (f > 0.5 ? 1 : 0));
    return { pos: p, tan, right: B.Vector3.Cross(tan, UP).normalize() };
  }

  // 街口避让的余弦窗剖面（弧长函数：同一地点对所有节给出同一偏移）
  function bumpWindow(u) {
    if (Math.abs(u) >= 1) return 0;
    return 0.5 * (1 + Math.cos(Math.PI * u));
  }

  /* ---- 三条路线配置 ---- */
  const P = (x, z) => new B.Vector3(x, NODE_Y, z);
  const routeDefs = {
    straight: {
      label: '直街路线',
      controls: [P(-72, 0), P(-40, 0), P(0, 0), P(40, 0), P(72, 0)],
      amp: 1.5, bank: 0.32, side: -1,        // 向 -z 侧身，避开 +z 占道摊位
      alley: false
    },
    turn: {
      label: '拐弯路线',
      controls: [P(-72, 0), P(-30, 0), P(-9, 0), P(0, -9), P(0, -30), P(0, -72)],
      amp: 2.3, bank: 0.5, side: -1,         // 同一街口，拐弯离心 ⇒ 幅度更大
      alley: false
    },
    alley: {
      label: '窄巷边界',
      controls: [P(-72, 0), P(-30, 0), P(0, 0), P(30, 0), P(72, 0)],
      amp: 0, bank: 0, side: -1,
      alley: true
    }
  };

  let route = null;       // 当前路线运行时对象
  let routeKey = 'straight';

  function nearestS(table, x, z) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < table.pos.length; i++) {
      const p = table.pos[i];
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestD) { bestD = d; best = i * table.step; }
    }
    return best;
  }

  function loadRoute(key) {
    routeKey = key;
    const def = routeDefs[key];
    const table = buildPathTable(def.controls, 0.1);
    const eventS = nearestS(table, 0, 0);           // 两条巡街路线共用的街口
    let blockS = Infinity;
    if (def.alley) {
      // 龙头前沿（球半径 0.9）贴住门柱内面时即卡住
      const gateFaceX = GATE_X - GATE_HALF;
      blockS = nearestS(table, gateFaceX - 0.9, 0);
    }
    const travel = def.alley ? blockS : table.total;
    const duration = (travel + NODE_COUNT * GAP) / SPEED + 1.5;
    route = { def, table, eventS, blockS, travel, duration };
    gateRoot.setEnabled(def.alley);
    encroacher.setEnabled(!def.alley);
  }

  // 某节在 t 时刻的间距拉长量（脉冲：到达街口后被拉长，指数曲线收拢）
  function stretchPulse(nodeIndex, t) {
    if (route.def.alley) return 0;
    const tEvent = (route.eventS - nodeIndex * GAP) / SPEED;
    const u = t - tEvent;
    if (u <= 0) return 0;
    return STRETCH_AMP * u * Math.exp(-u / STRETCH_TAU);
  }

  // 弧长 s 处的侧向避让偏移与侧倾角
  function avoidanceAt(s) {
    const u = (s - route.eventS) / AVOID_HALF_WIDTH;
    const win = bumpWindow(u);
    return {
      win,
      offset: route.def.side * route.def.amp * win,
      roll: route.def.side * route.def.bank * win
    };
  }

  /*
   * 核心纯函数：给定时间 t，算出全部龙节的位姿与状态
   * 没有任何内部累积状态 —— 时间轴回拖只是换 t 重算
   */
  function computeState(t) {
    const { table, blockS, travel } = route;
    const capS = blockS === Infinity ? travel : blockS;   // 龙头弧长上限
    const headS = Math.min(SPEED * t, capS);
    const headBlocked = blockS !== Infinity && headS >= blockS - 1e-6;
    const nodes = [];
    let prevS = headS;
    let stretchAccum = 0;
    for (let i = 0; i < NODE_COUNT; i++) {
      let s, stopped;
      if (i === 0) {
        s = headS;
        stopped = headBlocked;
      } else {
        // 自身名义位置：无约束时与龙头严格保持 i*GAP，避让期叠加逐节传播的拉长量
        stretchAccum += stretchPulse(i, t);
        const nominalS = Math.min(SPEED * t - i * GAP - stretchAccum, capS);
        // 硬约束：不能比前一节的 MIN_GAP 更近 —— 巷口阻塞时由此产生逐节压紧停车波
        const limitS = prevS - MIN_GAP;
        s = Math.min(nominalS, limitS);
        // 只有阻塞场景（窄巷）的链式停住才算"停住"，路线末端排队不标停
        stopped = route.def.alley && nodes[i - 1].stopped && s >= limitS - 1e-5;
      }
      const smp = sampleAt(table, s);
      const av = avoidanceAt(s);
      // 侧向偏移对弧长的导数，并入朝向，避免侧移时龙身与路径切线打架
      const eps = 0.05;
      const dOff = (avoidanceAt(s + eps).offset - avoidanceAt(s - eps).offset) / (2 * eps);
      const dir = smp.tan.add(smp.right.scale(dOff)).normalize();
      const yaw = Math.atan2(dir.x, dir.z);
      const bob = 0.06 * Math.sin(t * 2.2 + i * 0.55);
      const pos = smp.pos.add(smp.right.scale(av.offset)).add(UP.scale(bob));
      nodes.push({ s, pos, yaw, roll: av.roll, win: av.win, stretch: i === 0 ? 0 : stretchPulse(i, t), stopped });
      prevS = s;
    }
    return { nodes, headS, headBlocked };
  }

  /* ================= 六、渲染循环与 UI 绑定 ================= */
  let simTime = 0;
  let playing = true;
  let topView = false;
  let lastUI = 0;
  const camTarget = new B.Vector3(0, 1, 0);
  const qTmp = new B.Quaternion();
  const connDir = new B.Vector3();
  const connMid = new B.Vector3();
  const connQuat = new B.Quaternion();

  // 状态指示灯
  const chipGrid = document.getElementById('chipGrid');
  const chips = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const d = document.createElement('div');
    d.className = 'chip';
    const label = i === 0 ? '龙头' : (i === NODE_COUNT - 1 ? '龙尾' : '第' + i + '节');
    d.innerHTML = '<span class="nm">' + label + '</span>';
    chipGrid.appendChild(d);
    chips.push(d);
  }

  const logEl = document.getElementById('liveLog');
  const logs = [];
  function pushLog(msg) {
    logs.unshift('t=' + simTime.toFixed(1) + 's · ' + msg);
    if (logs.length > 2) logs.pop();
    logEl.innerHTML = logs.join('<br>');
  }

  function applyState(state) {
    for (let i = 0; i < NODE_COUNT; i++) {
      const n = state.nodes[i];
      const mesh = nodeMeshes[i];
      mesh.position.copyFrom(n.pos);
      B.Quaternion.RotationYawPitchRollToRef(n.yaw, 0, n.roll, qTmp);
      mesh.rotationQuaternion = qTmp.clone();
      if (i > 0) {
        const conn = connectorMeshes[i - 1];
        const a = state.nodes[i - 1].pos;
        connDir.copyFrom(n.pos).subtractInPlace(a);
        const len = connDir.length();
        connMid.copyFrom(a).addInPlace(n.pos).scaleInPlace(0.5);
        conn.position.copyFrom(connMid);
        conn.scaling.set(1, len, 1);
        B.Quaternion.FromUnitVectorsToRef(UP, connDir.normalize(), connQuat);
        conn.rotationQuaternion = connQuat.clone();
      }
    }
  }

  // 事件检测（跨阈值即记日志，seek 后阈值标志自动重置）
  let evFlags = { headAvoid: false, tailAvoid: false, headBlock: false, midBlock: false, allStop: false, finish: false };
  function detectEvents(state) {
    const head = state.nodes[0], tail = state.nodes[NODE_COUNT - 1];
    if (!route.def.alley) {
      if (!evFlags.headAvoid && head.s >= route.eventS) {
        evFlags.headAvoid = true;
        pushLog('龙头先到街口，率先侧身避让，第1节间距开始拉长');
      }
      if (!evFlags.tailAvoid && tail.s >= route.eventS) {
        evFlags.tailAvoid = true;
        pushLog('避让波传到龙尾，末节开始侧倾，拉长量逐节收拢中');
      }
      if (!evFlags.finish && head.s >= route.travel - 0.01) {
        evFlags.finish = true;
        pushLog('龙头走完路线，龙身依次出场，巡街结束');
      }
    } else {
      if (!evFlags.headBlock && head.stopped) {
        evFlags.headBlock = true;
        pushLog('龙头宽1.8m 卡在净宽1.7m 巷口，龙头首先停住');
      }
      const stoppedCount = state.nodes.filter(n => n.stopped).length;
      if (evFlags.headBlock && !evFlags.midBlock && stoppedCount >= 6) {
        evFlags.midBlock = true;
        pushLog('停住波由头向尾传到第6节，间距逐节压紧');
      }
      if (!evFlags.allStop && stoppedCount === NODE_COUNT) {
        evFlags.allStop = true;
        pushLog('整条龙停稳，间距压到最小 ' + MIN_GAP.toFixed(2) + 'm，队伍保持静止');
      }
    }
  }

  function updateChips(state) {
    let firstAvoid = -1, firstStretch = -1, firstStop = -1;
    for (let i = 0; i < NODE_COUNT; i++) {
      const n = state.nodes[i];
      const chip = chips[i];
      chip.classList.toggle('stop', n.stopped);
      chip.classList.toggle('avoid', n.win > 0.06);
      chip.classList.toggle('stretch', n.stretch > 0.08);
      if (firstAvoid < 0 && n.win > 0.06) firstAvoid = i;
      if (firstStretch < 0 && n.stretch > 0.08) firstStretch = i;
      if (firstStop < 0 && n.stopped) firstStop = i;
    }
    const name = i => i < 0 ? '—' : (i === 0 ? '龙头' : (i === NODE_COUNT - 1 ? '龙尾' : '第' + i + '节'));
    document.getElementById('firstMove').innerHTML =
      '最先侧身：<b>' + name(firstAvoid) + '</b><br>' +
      '最先拉长：<b>' + name(firstStretch) + '</b><br>' +
      '最先停住：<b>' + name(firstStop) + '</b>';
  }

  /* ---- 时间轴与按钮 ---- */
  const scrub = document.getElementById('scrub');
  const timeLabel = document.getElementById('timeLabel');
  const durLabel = document.getElementById('durLabel');
  const ampText = document.getElementById('ampText');
  const btnPlay = document.getElementById('btnPlay');

  function setRouteButtons() {
    document.getElementById('btnStraight').classList.toggle('active', routeKey === 'straight');
    document.getElementById('btnTurn').classList.toggle('active', routeKey === 'turn');
    document.getElementById('btnAlley').classList.toggle('active', routeKey === 'alley');
  }

  function refreshRouteUI() {
    const def = route.def;
    if (def.alley) {
      ampText.innerHTML = '巷口净宽 <b>1.7m</b> ＜ 龙头宽 <b>1.8m</b>：龙头被卡死，龙身由头向尾逐节停住、逐节压紧。';
    } else if (routeKey === 'straight') {
      ampText.innerHTML = '同一街口避让幅度：侧移 <b>1.5m</b>，侧倾 <b>18°</b>，偏移方向 -z（避开斜向占道摊位）。';
    } else {
      ampText.innerHTML = '同一街口避让幅度：侧移 <b>2.3m</b>，侧倾 <b>29°</b>。同一条街口，拐弯路线因过弯离心明显更大。';
    }
    durLabel.textContent = '全程 ' + route.duration.toFixed(1) + ' s';
    scrub.value = 0;
    simTime = 0;
    evFlags = { headAvoid: false, tailAvoid: false, headBlock: false, midBlock: false, allStop: false, finish: false };
    logs.length = 0;
    logEl.textContent = '等待出灯…';
    setRouteButtons();
  }

  function switchRoute(key) {
    loadRoute(key);
    refreshRouteUI();
    playing = true;
    btnPlay.textContent = '⏸ 暂停';
  }

  document.getElementById('btnStraight').onclick = () => switchRoute('straight');
  document.getElementById('btnTurn').onclick = () => switchRoute('turn');
  document.getElementById('btnAlley').onclick = () => switchRoute('alley');
  btnPlay.onclick = () => {
    playing = !playing;
    btnPlay.textContent = playing ? '⏸ 暂停' : '▶ 播放';
  };
  document.getElementById('btnRestart').onclick = () => {
    simTime = 0; scrub.value = 0;
    evFlags = { headAvoid: false, tailAvoid: false, headBlock: false, midBlock: false, allStop: false, finish: false };
    logs.length = 0; logEl.textContent = '等待出灯…';
    playing = true; btnPlay.textContent = '⏸ 暂停';
  };
  document.getElementById('btnFollow').onclick = function () {
    topView = false;
    this.classList.add('active');
    document.getElementById('btnTop').classList.remove('active');
  };
  document.getElementById('btnTop').onclick = function () {
    topView = true;
    this.classList.add('active');
    document.getElementById('btnFollow').classList.remove('active');
  };
  scrub.addEventListener('input', () => {
    simTime = (scrub.value / 1000) * route.duration;  // 回拖：直接换 t，状态全部由纯函数重算
  });

  /* ---- 主循环 ---- */
  loadRoute('straight');
  refreshRouteUI();

  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    if (playing) {
      simTime += dt;
      if (simTime >= route.duration) { simTime = route.duration; playing = false; btnPlay.textContent = '▶ 播放'; }
    }
    const state = computeState(simTime);
    applyState(state);
    detectEvents(state);

    // 镜头：跟随模式只平移目标点（保留用户的旋转与缩放）；俯瞰模式拉高拉正
    if (topView) {
      camera.alpha = -Math.PI / 2;
      camera.beta = 0.1;
      camera.radius = 85;
      camTarget.copyFrom(state.nodes[0].pos);
      camTarget.y = 0;
    } else {
      camTarget.copyFrom(state.nodes[0].pos);
      camTarget.y = 1.2;
    }
    // 直接更新 target，避免 setTarget 重算半径、冲掉用户的滚轮缩放
    camera.target.copyFrom(camTarget);

    // UI（节流刷新）
    scrub.value = Math.round((simTime / route.duration) * 1000);
    timeLabel.textContent = 't = ' + simTime.toFixed(1) + ' s';
    const now = performance.now();
    if (now - lastUI > 100) {
      lastUI = now;
      updateChips(state);
    }
    scene.render();
  });

  window.addEventListener('resize', () => engine.resize());
})();
