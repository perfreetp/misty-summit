// Short output crank arm: stroke / arm_length sets the angular sweep (~radians).
const O = { x: 90, y: 200 };
const F = { x: 300, y: 200 };

function sweepFor(R, lcon, a) {
  const xp = (th) => O.x + R * Math.cos(th) + Math.sqrt(lcon * lcon - (R * Math.sin(th)) ** 2);
  const phiAt = (th) => {
    const dx = xp(th) - F.x;
    const K = (a * a - lcon * lcon + dx * dx) / 2;
    const disc = a * a * dx * dx - K * K;
    if (disc < -1e-6) return null;
    const s = Math.sqrt(Math.max(0, disc));
    const phis = [
      Math.atan2(s, K),           // upper half (canvas y up => negative handled later)
      Math.atan2(-s, K),
    ].filter(Number.isFinite);
    if (!phis.length) return null;
    // want pin above the shaft line: return negative-y branch
    return -Math.abs(phis[0]);
  };
  let minP = Infinity, maxP = -Infinity; const xs = [];
  for (let d = 0; d <= 360; d += 1) {
    const p = phiAt((d * Math.PI) / 180);
    if (p === null) return null;
    minP = Math.min(minP, p); maxP = Math.max(maxP, p);
    xs.push(xp((d * Math.PI) / 180));
  }
  // verify continuity (no branch flips)
  let prev = phiAt(0), maxJump = 0;
  for (let d = 1; d <= 360; d++) {
    const p = phiAt((d * Math.PI) / 180);
    maxJump = Math.max(maxJump, Math.abs(p - prev)); prev = p;
  }
  return {
    sweepDeg: ((maxP - minP) * 180) / Math.PI,
    stroke: Math.max(...xs) - Math.min(...xs),
    xmin: Math.min(...xs), xmax: Math.max(...xs), maxJumpDeg: maxJump * 180 / Math.PI,
  };
}

const out = [];
for (const lcon of [60, 75, 90, 105]) {
  for (const a of [24, 28, 32, 36, 40, 44]) {
    const small = sweepFor(16, lcon, a);
    const large = sweepFor(32, lcon, a);
    if (!small || !large) continue;
    if (small.maxJumpDeg > 5 || large.maxJumpDeg > 5) continue;
    out.push({ lcon, a, small, large });
  }
}
out.sort((u, v) => Math.abs(v.large.sweepDeg - 90) - Math.abs(u.large.sweepDeg - 90));
out.slice(0, 10).forEach((c) => console.log(
  `lcon=${c.lcon} a=${c.a} | small: sweep=${c.small.sweepDeg.toFixed(1)} stroke=${c.small.stroke.toFixed(1)} x[${c.small.xmin.toFixed(0)},${c.small.xmax.toFixed(0)}]` +
  ` | large: sweep=${c.large.sweepDeg.toFixed(1)} stroke=${c.large.stroke.toFixed(1)} x[${c.large.xmin.toFixed(0)},${c.large.xmax.toFixed(0)}]`
));
