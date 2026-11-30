// Validate the same kinematics used in index.html (mirrored, no DOM).
const P = { Ox:92, Oy:200, Fx:300, Fy:200, lcon:105, arm:44, springX0:150, springFree:72 };
const state = { theta:0, k:10, manual:{small:0,large:0} };
const cfgs=[{key:'small',e:16},{key:'large',e:32}];

function camFollowerX(e,theta){
  return P.Ox + e*Math.cos(theta)+Math.sqrt(P.lcon**2-(e*Math.sin(theta))**2);
}
function followerX(c){return camFollowerX(c.e,state.theta)+state.manual[c.key];}
function rockerPhi(xp){
  const dx=xp-P.Fx, dy=0;
  const K=(P.arm**2-P.lcon**2+dx*dx+dy*dy)/2;
  const rho=dx*dx+dy*dy, disc=P.arm**2*rho-K*K, s=Math.sqrt(Math.max(0,disc));
  const p1=Math.atan2(K*dy+dx*s,K*dx-dy*s);
  const p2=Math.atan2(K*dy-dx*s,K*dx+dy*s);
  return Math.sin(p1)<Math.sin(p2)?p1:p2;
}
const phi0={}; cfgs.forEach(c=>phi0[c.key]=rockerPhi(camFollowerX(c.e,0)));

function pose(c){
  const xCam=camFollowerX(c.e,state.theta), xp=followerX(c);
  const phi=rockerPhi(xp), alpha=-(phi-phi0[c.key]);
  const Ax=P.Fx+P.arm*Math.cos(phi), Ay=P.Fy+P.arm*Math.sin(phi);
  const blockX=xp-6, sLen=Math.max(20,blockX-P.springX0);
  const comp=Math.max(0,P.springFree-sLen), Fs=state.k*comp;
  const h=1e-4;
  const dxp=(camFollowerX(c.e,state.theta+h)-camFollowerX(c.e,state.theta-h))/(2*h);
  const dphi=(rockerPhi(camFollowerX(c.e,state.theta+h))-rockerPhi(camFollowerX(c.e,state.theta-h)))/(2*h);
  // verify lengths
  const lenPA=Math.hypot(xp-P.Oy*0-Ax, P.Oy-Ay); // pin P is (xp,200)
  const lenFA=Math.hypot(Ax-P.Fx,Ay-P.Fy);
  return {alphaDeg:alpha*180/Math.PI, comp, Fs, lift:(-dphi*180/Math.PI),
    torque:Math.abs(Fs*dxp), lenPA, lenFA, xCam, xp, Ax, Ay};
}

console.log('=== full revolution sanity ===');
for(const c of cfgs){
  let amax=0, compMin=1e9, compMax=-1e9, tmax=0, badLen=0;
  for(let d=0;d<=360;d++){
    state.theta=d*Math.PI/180;
    const p=pose(c);
    amax=Math.max(amax,p.alphaDeg);
    compMin=Math.min(compMin,p.comp); compMax=Math.max(compMax,p.comp);
    tmax=Math.max(tmax,p.torque);
    if(Math.abs(p.lenPA-P.lcon)>1e-6||Math.abs(p.lenFA-P.arm)>1e-6) badLen++;
  }
  console.log(`${c.key}: maxAlpha=${amax.toFixed(1)}° comp[${compMin.toFixed(1)},${compMax.toFixed(1)}] maxTorque=${tmax.toFixed(1)} badLengths=${badLen}`);
}

console.log('=== manual over-center (theta=0, push past dead point) ===');
state.theta=0;
for(const c of cfgs){
  state.manual[c.key]=0; const p0=pose(c);
  state.manual[c.key]=24; const p1=pose(c);
  console.log(`${c.key}: alpha ${p0.alphaDeg.toFixed(1)} -> ${p1.alphaDeg.toFixed(1)} (barrier forced down), `+
    `xp gap=${(p1.xp-p1.xCam).toFixed(1)} comp ${p0.comp.toFixed(1)}->${p1.comp.toFixed(1)}`);
  state.manual[c.key]=0;
}

console.log('=== linkage stays on canvas (x range, y range) ===');
for(const c of cfgs){
  let xmin=1e9,xmax=-1e9,ymin=1e9,ymax=-1e9;
  for(let d=0;d<=360;d++){
    state.theta=d*Math.PI/180; const p=pose(c);
    xmin=Math.min(xmin,p.Ax,p.xp); xmax=Math.max(xmax,p.Ax,p.xp);
    ymin=Math.min(ymin,p.Ay); ymax=Math.max(ymax,p.Ay);
  }
  console.log(`${c.key}: x[${xmin.toFixed(0)},${xmax.toFixed(0)}] y[${ymin.toFixed(0)},${ymax.toFixed(0)}] (canvas 560x380)`);
}
