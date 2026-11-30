// Minimal CDP driver: load page, collect console errors, run __selftest, screenshot.
const base = 'http://127.0.0.1:9222';
const url = 'file:///D:/ccfb/runs/44682/workspace/index.html';

async function newTarget(){
  for(let i=0;i<3;i++){
    try{
      const r = await fetch(base + '/json/new?' + encodeURIComponent(url), {method:'PUT'});
      if(r.ok) return r.json();
    }catch(_){}
    await sleep(600);
  }
  throw new Error('could not create debug target');
}
const sleep = ms => new Promise(res => setTimeout(res, ms));

(async()=>{
  const t = await newTarget();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if(m.id && pending.has(m.id)){ pending.get(m.id)(m); pending.delete(m.id); }
    if(m.method === 'Runtime.consoleAPICalled' && m.params.type==='error')
      errors.push(m.params.args.map(a=>a.value||a.description).join(' '));
    if(m.method === 'Runtime.exceptionThrown')
      errors.push('EXCEPTION: '+(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  };
  await new Promise(r => ws.onopen = r);
  const send = (method, params={}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({id:mid, method, params}));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',
    {width:1280, height:1700, deviceScaleFactor:1, mobile:false});
  await send('Page.navigate', {url});
  await sleep(3500);   // let Fabric initialize and render

  // sanity: fabric present
  const fab = await send('Runtime.evaluate', {expression:'typeof fabric', returnByValue:true});
  console.log('fabric:', fab.result.result.value);

  const ev = await send('Runtime.evaluate', {
    expression:'JSON.stringify(window.__selftest())', returnByValue:true, awaitPromise:true});
  if(ev.result.exceptionDetails){
    console.log('EVAL ERROR:', JSON.stringify(ev.result.exceptionDetails, null, 1));
  } else {
    const r = JSON.parse(ev.result.result.value);
    console.log('SELFTEST', r.pass ? 'PASS' : 'FAIL');
    for(const s of r.steps)
      console.log(`  ${s.ok?'PASS':'FAIL'}  ${s.name}${s.detail!==undefined?('  ['+s.detail+']'):''}`);
  }
  console.log('console/page errors:', errors.length ? errors : 'none');

  // drive a few UI states for screenshots
  for(const [expr, name] of [
    ['setTheta(Math.PI/2)', 'shot-mid'],
    ['setTheta(0); state.manual.large=20; state.manual.small=12; renderAll()', 'shot-jam'],
    ['state.manual.large=0; state.manual.small=0; state.showRod.small=true; state.showRod.large=true; setTheta(2.2)', 'shot-rod'],
  ]){
    await send('Runtime.evaluate', {expression:expr});
    await sleep(250);
    const shot = await send('Page.captureScreenshot',
      {format:'png', captureBeyondViewport:true, clip:{x:0,y:0,width:1280,height:1650,scale:1}});
    const fs = await import('node:fs');
    fs.writeFileSync('tools/'+name+'.png', Buffer.from(shot.result.data,'base64'));
    console.log('saved tools/'+name+'.png');
  }
  ws.close();
  fetch(base+'/json/close/'+t.id).catch(()=>{});
  process.exit(0);
})().catch(e=>{ console.error('DRIVER ERROR', e); process.exit(1); });
