// Grid search: find slider-crank + rocker dimensions giving ~90 deg rocker sweep,
// full-revolution assembly (no NaN), and compare small vs large eccentricity.
const O = { x: 90, y: 200 };
const F = { x: 330, y: 200 };

function sweepFor(R, lcon, a) {
  const xp = (th) => O.x + R * Math.cos(th) + Math.sqrt(lcon * lcon - (R * Math.sin(th)) ** 2);
  const phiAt = (th) => {
    const dx = xp(th) - F.x, dy = 0;
    const K = (a * a - lcon * lcon + dx * dx + dy * dy) / 2;
    const rho = dx * dx + dy * dy;
    const disc = a * a * rho - K * K;
    if (disc < -1e-6) return null;
    const s = Math.sqrt(Math.max(0, disc));
    const phis = [
      Math.atan2(K * dy + dx * s, K * dx - dy * s),
      Math.atan2(K * dy - dx * s, K * dx + dy * s),
    ].filter((p) => Number.isFinite(p));
    if (!phis.length) return null;
    // pick branch pointing upward (end above pivot line)
    phis.sort((u, v) => Math.sin(u) - Math.sin(v));
    return phis[0];
  };
  let minP = Infinity, maxP = -Infinity;
  const xs = [];
  for (let d = 0; d <= 360; d += 2) {
    const p = phiAt((d * Math.PI) / 180);
    if (p === null) return null;
    minP = Math.min(minP, p); maxP = Math.max(maxP, p);
    xs.push(xp((d * Math.PI) / 180));
  }
  return {
    sweepDeg: ((maxP - minP) * 180) / Math.PI,
    stroke: Math.max(...xs) - Math.min(...xs),
    xmin: Math.min(...xs), xmax: Math.max(...xs),
  };
}

const candidates = [];
for (const lcon of [70, 90, 110, 130, 150]) {
  for (const a of [30, 40, 50, 60, 70, 80]) {
    const small = sweepFor(16, lcon, a);
    const large = sweepFor(32, lcon, a);
    if (!small || !large) continue;
    candidates.push({ lcon, a, small, large });
  }
}
// want large-e sweep near 90, small-e clearly smaller, both valid
candidates
  .sort((u, v) => Math.abs(v.large.sweepDeg - 90) - Math.abs(u.large.sweepDeg - 90))
  .slice(0, 8)
  .forEach((c) => console.log(
    `lcon=${c.lcon} a=${c.a} | small sweep=${c.small.sweepDeg.toFixed(1)} stroke=${c.small.stroke.toFixed(1)} x[${c.small.xmin.toFixed(0)},${c.small.xmax.toFixed(0)}]` +
    ` | large sweep=${c.large.sweepDeg.toFixed(1)} stroke=${c.large.stroke.toFixed(1)} x[${c.large.xmin.toFixed(0)},${c.large.xmax.toFixed(0)}]`
  ));
