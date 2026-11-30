// Dimension the slider-crank + rocker four-bar linkage.
// Coordinates: x right, y down. Motor shaft O, translating follower moves along +x.
const geom = (R, lcon) => {
  const O = { x: 90, y: 200 };
  const yF = 200;                 // follower line y
  const F = { x: 430, y: 200 };   // rocker pivot / barrier root shaft
  const a = 120;                  // rocker input arm length
  // theta cam angle; follower position xp(theta)
  const xp = (theta) => O.x + R * Math.cos(theta) +
    Math.sqrt(lcon * lcon - (R * Math.sin(theta)) ** 2);
  // rocker angle phi via circle intersection (input pin P, |FP|=a, |PPin|=lcon)
  const phiAt = (theta, branch) => {
    const px = xp(theta), py = yF;
    const dx = px - F.x, dy = py - F.y;
    const K = (a * a - lcon * lcon + dx * dx + dy * dy) / 2;
    const rho = dx * dx + dy * dy;
    const disc = (a * a * rho) - K * K;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    const phis = [
      Math.atan2(K * dy + dx * s, K * dx - dy * s),
      Math.atan2(K * dy - dx * s, K * dx + dy * s),
    ];
    // choose branch whose end is "upper" (negative y offset) consistently
    const scored = phis.map((p) => ({ p, endY: F.y + a * Math.sin(p) }));
    scored.sort((u, v) => u.endY - v.endY);
    return branch === 'upper' ? scored[0].p : scored[1].p;
  };
  return { O, F, xp, phiAt };
};

for (const [R, label] of [[18, 'small-e 18'], [34, 'large-e 34']]) {
  const g = geom(R, 130);
  let minPhi = Infinity, maxPhi = -Infinity, bad = 0;
  const rows = [];
  for (let deg = 0; deg <= 360; deg += 5) {
    const t = (deg * Math.PI) / 180;
    const p = g.phiAt(t, 'upper');
    if (p === null) { bad++; continue; }
    minPhi = Math.min(minPhi, p); maxPhi = Math.max(maxPhi, p);
    rows.push({ deg, xp: g.xp(t), phiDeg: (p * 180) / Math.PI });
  }
  const sweep = (maxPhi - minPhi) * 180 / Math.PI;
  console.log(`--- ${label}: sweep=${sweep.toFixed(1)} deg, bad=${bad}, phi range [${(minPhi*180/Math.PI).toFixed(1)}, ${(maxPhi*180/Math.PI).toFixed(1)}]`);
  // lift speed: d(phi)/d(theta) at theta=90 (fastest region)
  const d = (t) => { const h = 1e-4; return (g.phiAt(t + h, 'upper') - g.phiAt(t - h, 'upper')) / (2 * h); };
  for (const tdeg of [0, 45, 90, 135, 180]) {
    const t = tdeg * Math.PI / 180;
    console.log(`  theta=${tdeg}  xp=${g.xp(t).toFixed(1)}  phi=${(g.phiAt(t,'upper')*180/Math.PI).toFixed(1)}  dphi/dtheta=${d(t).toFixed(3)}`);
  }
}
