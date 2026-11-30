// Interaction test: real mouse drag on crank, click on rod, then verify canvas reacted.
const base='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const t=await (await fetch(base+'/json/new?'+encodeURIComponent('file:///D:/ccfb/runs/44682/workspace/index.html'),{method:'PUT'})).json();
  const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pend=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
  await new Promise(r=>ws.onopen=r);
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
  await sleep(2000);

  // locate crank handle center on small canvas (page coords)
  const locExpr=`(()=>{
    const cv=document.getElementById('cvsSmall').getBoundingClientRect();
    const g=canvases.small.getObjects().find(o=>o.data&&o.data.crank);
    return JSON.stringify({cvx:cv.left,cvy:cv.top,gx:g.left+g.radius,gy:g.top+g.radius});
  })()`;
  let r=await send('Runtime.evaluate',{expression:locExpr,returnByValue:true});
  const loc=JSON.parse(r.result.result.value);
  const hx=loc.cvx+loc.gx, hy=loc.cvy+loc.gy;
  const th0=(await send('Runtime.evaluate',{expression:'state.theta',returnByValue:true})).result.result.value;

  // drag from handle to a point at angle ~120deg around shaft
  const shaftExpr=`(()=>{const c=document.getElementById('cvsSmall').getBoundingClientRect();
    return JSON.stringify({x:c.left+P.Ox,y:c.top+P.Oy});})()`;
  r=await send('Runtime.evaluate',{expression:shaftExpr,returnByValue:true});
  const sh=JSON.parse(r.result.result.value);
  const target={x:sh.x+60*Math.cos(2.1), y:sh.y+60*Math.sin(2.1)};
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:hx,y:hy,buttons:0});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:hx,y:hy,button:'left',buttons:1,clickCount:1});
  for(let i=1;i<=8;i++){
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',
      x:hx+(target.x-hx)*i/8, y:hy+(target.y-hy)*i/8, buttons:1});
    await sleep(20);
  }
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:target.x,y:target.y,button:'left',buttons:0,clickCount:1});
  await sleep(200);
  const th1=(await send('Runtime.evaluate',{expression:'state.theta',returnByValue:true})).result.result.value;
  console.log('crank drag: theta', th0.toFixed(3), '->', th1.toFixed(3),
    Math.abs(th1-th0)>0.5?'PASS (crank follows mouse)':'FAIL');

  // click on rod: showRod should toggle on, object count increase
  const before=(await send('Runtime.evaluate',{expression:'canvases.small.getObjects().length',returnByValue:true})).result.result.value;
  // click on rod pin (actual rendered circle center, not the transparent hit-rect corner)
  const rodExpr=`(()=>{const c=document.getElementById('cvsSmall').getBoundingClientRect();
    const pin=canvases.small.getObjects().find(o=>o.data&&o.data.rod&&o.type==='circle');
    return JSON.stringify({x:c.left+pin.left+pin.radius,y:c.top+pin.top+pin.radius});})()`;
  r=await send('Runtime.evaluate',{expression:rodExpr,returnByValue:true});
  const rp=JSON.parse(r.result.result.value);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:rp.x,y:rp.y,button:'left',buttons:1,clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:rp.x,y:rp.y,button:'left',buttons:0,clickCount:1});
  await sleep(150);
  const shown=(await send('Runtime.evaluate',{expression:'state.showRod.small',returnByValue:true})).result.result.value;
  const after=(await send('Runtime.evaluate',{expression:'canvases.small.getObjects().length',returnByValue:true})).result.result.value;
  console.log('rod click: showRod =', shown, 'objects', before, '->', after,
    (shown===true && after>before)?'PASS':'FAIL');

  // history recorded by the drag
  const hn=(await send('Runtime.evaluate',{expression:'hist.length',returnByValue:true})).result.result.value;
  console.log('history frames from drag:', hn, hn>0?'PASS':'FAIL');

  // clean profile by default: showRod false initially was (already toggled); check large panel still clean
  const cleanLarge=(await send('Runtime.evaluate',{expression:'state.showRod.large',returnByValue:true})).result.result.value;
  console.log('other panel stays clean (showRod.large=false):', cleanLarge===false?'PASS':'FAIL');
  fetch(base+'/json/close/'+t.id).catch(()=>{}); process.exit(0);
})().catch(e=>{console.error('DRIVER ERROR',e);process.exit(1);});
