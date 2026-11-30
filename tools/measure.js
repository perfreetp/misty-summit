const base='http://127.0.0.1:9222';
(async()=>{
  const t=await (await fetch(base+'/json/new?'+encodeURIComponent('file:///D:/ccfb/runs/44682/workspace/index.html'),{method:'PUT'})).json();
  const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pend=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
  await new Promise(r=>ws.onopen=r);
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Runtime.enable'); await new Promise(r=>setTimeout(r,2500));
  const expr=`JSON.stringify({
    innerW:innerWidth, dpr:devicePixelRatio,
    host:document.querySelector('.canvas-host').getBoundingClientRect(),
    cv:document.getElementById('cvsSmall').getBoundingClientRect(),
    fvpt:canvases.small.viewportTransform, fdim:{w:canvases.small.getWidth(),h:canvases.small.getHeight()},
    grp: (()=>{const g=canvases.small.getObjects().find(o=>o.type==='group'); return g?{left:g.left,top:g.top,angle:g.angle,scaleX:g.scaleX,scaleY:g.scaleY,oX:g.originX,oY:g.originY}:null;})()
  })`;
  const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true});
  console.log(r.result.result.value);
  fetch(base+'/json/close/'+t.id).catch(()=>{}); process.exit(0);
})();
