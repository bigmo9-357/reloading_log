// stats.js — pure math. No I/O. Every function takes plain data and returns plain data
// so it can be unit-tested independently of the UI.

const Stats = {};
// Words and numbers shown to the user follow their chosen units (see units.js). The math itself
// always runs on the stored values (fps, grains, inches, degrees F) so the results never depend on the display unit.
const _statsUnits = () => (typeof Units !== 'undefined' ? Units : require('./units.js'));

Stats.velocityStats = function (shots) {
  // shots: array of { velocity, excluded }
  const v = shots.filter((s) => !s.excluded && typeof s.velocity === 'number').map((s) => s.velocity);
  if (v.length === 0) return null;
  const n = v.length;
  const avg = v.reduce((a, b) => a + b, 0) / n;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const es = max - min; // extreme spread
  const variance = n > 1 ? v.reduce((a, b) => a + (b - avg) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  return { n, avg: round(avg, 1), min, max, es, sd: round(sd, 1) };
};

function round(n, d) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

Stats.groupSizeFromPoints = function (points, scalePxPerUnit) {
  // points: [{x,y}] in pixel space. Returns extreme spread (center-to-center of the
  // two furthest holes) and mean radius from centroid, both in real-world units.
  if (!points || points.length < 2 || !scalePxPerUnit) return null;
  let maxDist = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = dist(points[i], points[j]);
      if (d > maxDist) maxDist = d;
    }
  }
  const cx = points.reduce((a, p) => a + p.x, 0) / points.length;
  const cy = points.reduce((a, p) => a + p.y, 0) / points.length;
  const meanRadius = points.reduce((a, p) => a + dist(p, { x: cx, y: cy }), 0) / points.length;
  return {
    extremeSpread: round(maxDist / scalePxPerUnit, 3),
    meanRadius: round(meanRadius / scalePxPerUnit, 3),
    centroidPx: { x: cx, y: cy },
    shotCount: points.length,
  };
};

function dist(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

// --- Per-test analysis. Every function returns { steps: [...], summary, flatRegion? }
// Language is deliberately descriptive ("flat region", "data cluster") — never "best load"
// or "safe" — see disclaimers in app.js.

Stats.analyzeVelocityFlatSpot = function (steps, type) {
  // steps: [{ x, velocityStats }] sorted by x. Look for the run of consecutive steps
  // with the smallest slope of avg velocity AND low local SD — a classic "node" search.
  const usable = steps.filter((s) => s.velocityStats);
  if (usable.length < 3) return { steps, summary: 'Not enough charge steps with velocity data yet.' };

  let best = null;
  const windowSize = Math.min(3, usable.length);
  for (let i = 0; i <= usable.length - windowSize; i++) {
    const win = usable.slice(i, i + windowSize);
    const dx = win[win.length - 1].x - win[0].x;
    const dv = win[win.length - 1].velocityStats.avg - win[0].velocityStats.avg;
    const slope = dx !== 0 ? Math.abs(dv / dx) : Infinity;
    const avgSD = win.reduce((a, s) => a + s.velocityStats.sd, 0) / win.length;
    const score = slope + avgSD * 0.5; // lower is flatter & more consistent
    if (!best || score < best.score) {
      best = { score, from: win[0].x, to: win[win.length - 1].x, slope: round(slope, 1), avgSD: round(avgSD, 1) };
    }
  }
  return {
    steps,
    flatRegion: best,
    summary: best
      ? (() => {
        const U = _statsUnits();
        return `Flattest velocity region found between ${U.xShow(type, best.from)} and ${U.xShow(type, best.to)} (avg slope ${U.showRate('velocity', U.xQuantity(type), best.slope, 1)} ${U.label('velocity')} per unit charge, avg SD ${U.showDelta('velocity', best.avgSD)} ${U.label('velocity')}).`;
      })()
      : 'No clear flat region found in the data collected so far.',
  };
};

Stats.analyzeGroupSizeVsX = function (steps, type) {
  const usable = steps.filter((s) => s.groupSize);
  if (usable.length === 0) return { steps, summary: 'No group-size data recorded yet.' };
  const smallest = usable.reduce((a, b) => (b.groupSize.extremeSpread < a.groupSize.extremeSpread ? b : a));
  return {
    steps,
    smallestGroup: smallest,
    summary: `Smallest recorded group is at ${_statsUnits().xShow(type, smallest.x)} (${smallest.groupSize.extremeSpread} ${smallest.unit || 'in'} extreme spread). Review the full chart — smallest single group isn't always the most repeatable node.`,
  };
};

Stats.analyzePOIConvergence = function (steps, type) {
  const usable = steps.filter((s) => s.groupSize && s.groupSize.centroidPx);
  if (usable.length < 3) return { steps, summary: 'Need at least 3 charge steps with analyzed target photos.' };
  // Compare centroid drift between consecutive steps (in calibrated units, using each step's own scale)
  let minDrift = null;
  for (let i = 0; i < usable.length - 2; i++) {
    const a = usable[i], b = usable[i + 1], c = usable[i + 2];
    const driftAB = a.groupSize.centroidUnits && b.groupSize.centroidUnits
      ? dist(a.groupSize.centroidUnits, b.groupSize.centroidUnits) : null;
    const driftBC = b.groupSize.centroidUnits && c.groupSize.centroidUnits
      ? dist(b.groupSize.centroidUnits, c.groupSize.centroidUnits) : null;
    if (driftAB == null || driftBC == null) continue;
    const totalDrift = driftAB + driftBC;
    if (!minDrift || totalDrift < minDrift.totalDrift) {
      minDrift = { from: a.x, to: c.x, totalDrift: round(totalDrift, 3) };
    }
  }
  return {
    steps,
    stableRegion: minDrift,
    summary: minDrift
      ? `Point-of-impact stays most consistent between ${_statsUnits().xShow(type, minDrift.from)} and ${_statsUnits().xShow(type, minDrift.to)} (combined centroid drift ${minDrift.totalDrift} ${usable[0].unit || 'in'}).`
      : 'Not enough calibrated photo data yet to compare point-of-impact drift.',
  };
};

Stats.analyzeVerticalDispersion = function (steps, type) {
  const usable = steps.filter((s) => s.unitPoint).sort((a, b) => a.x - b.x);
  if (usable.length < 3) return { steps, summary: 'Need at least 3 charge steps with a marked point on the shared target.' };
  const windowSize = Math.min(3, usable.length);
  let best = null;
  for (let i = 0; i <= usable.length - windowSize; i++) {
    const win = usable.slice(i, i + windowSize);
    const ys = win.map((w) => w.unitPoint.y);
    const vertSpread = Math.max(...ys) - Math.min(...ys);
    if (!best || vertSpread < best.vertSpread) {
      best = { vertSpread: round(vertSpread, 3), from: win[0].x, to: win[win.length - 1].x };
    }
  }
  return {
    steps,
    tightestVertical: best,
    summary: best
      ? `Smallest vertical spread found between ${_statsUnits().xShow(type, best.from)} and ${_statsUnits().xShow(type, best.to)} (${best.vertSpread} vertical spread). Charges producing the tightest vertical clustering, independent of horizontal spread, support the suspected node.`
      : 'Not enough marked points yet to compare vertical dispersion.',
  };
};

Stats.analyzeClusterOnSharedTarget = function (steps, type) {
  const usable = steps.filter((s) => s.unitPoint).sort((a, b) => a.x - b.x);
  if (usable.length < 3) return { steps, summary: 'Need at least 3 charge steps with a marked point on the shared target.' };
  const windowSize = Math.min(3, usable.length);
  let best = null;
  for (let i = 0; i <= usable.length - windowSize; i++) {
    const win = usable.slice(i, i + windowSize);
    let maxD = 0;
    for (let a = 0; a < win.length; a++) {
      for (let b = a + 1; b < win.length; b++) {
        const d = dist(win[a].unitPoint, win[b].unitPoint);
        if (d > maxD) maxD = d;
      }
    }
    if (!best || maxD < best.maxSpread) {
      best = { maxSpread: round(maxD, 3), from: win[0].x, to: win[win.length - 1].x };
    }
  }
  return {
    steps,
    tightCluster: best,
    summary: best
      ? `Tightest cluster of impacts found between ${_statsUnits().xShow(type, best.from)} and ${_statsUnits().xShow(type, best.to)} (max spread within that group: ${best.maxSpread}). Charges whose impacts land closest together support a shared node in that region.`
      : 'Not enough marked points yet to compare clustering.',
  };
};

Stats.analyzeVelocityVsTemp = function (steps) {
  const usable = steps.filter((s) => s.velocityStats);
  if (usable.length < 2) return { steps, summary: 'Need at least two temperature steps with velocity data.' };
  const sorted = [...usable].sort((a, b) => a.x - b.x);
  const first = sorted[0], last = sorted[sorted.length - 1];
  const dV = last.velocityStats.avg - first.velocityStats.avg;
  const dT = last.x - first.x;
  const rate = dT !== 0 ? round(dV / dT, 2) : null;
  return {
    steps,
    summary: rate != null
      ? (() => {
        const U = _statsUnits();
        return `Velocity changed by approximately ${U.showRate('velocity', 'temp', rate, 2)} ${U.label('velocity')} per ${U.label('temp')} across the tested range (${U.show('temp', first.x)}${U.label('temp')} to ${U.show('temp', last.x)}${U.label('temp')}).`;
      })()
      : 'Not enough temperature range in the data to compute a rate.',
  };
};

Stats.runAnalysis = function (testTypeKey, steps) {
  const type = TEST_TYPES[testTypeKey];
  if (!type) return { steps, summary: '' };
  switch (type.analysis) {
    case 'velocityFlatSpot': return Stats.analyzeVelocityFlatSpot(steps, type);
    case 'groupSizeVsX': return Stats.analyzeGroupSizeVsX(steps, type);
    case 'poiConvergence': return Stats.analyzePOIConvergence(steps, type);
    case 'verticalDispersion': return Stats.analyzeVerticalDispersion(steps, type);
    case 'clusterOnSharedTarget': return Stats.analyzeClusterOnSharedTarget(steps, type);
    case 'velocityVsTemp': return Stats.analyzeVelocityVsTemp(steps);
    default: return { steps, summary: 'No automated analysis for a custom log — review your data manually.' };
  }
};

if (typeof window !== 'undefined') window.Stats = Stats;
if (typeof module !== 'undefined') module.exports = Stats;
