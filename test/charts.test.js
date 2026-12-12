'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Charts = require('../js/charts.js');
const C = Charts.calc;
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

const step = (x, avg, sd, es, min, max, n = 5) => ({ x, velocityStats: { avg, sd, es, min, max, n } });

test('velocityPoints sorts by x and skips steps with no velocity', () => {
  const pts = C.velocityPoints([step(40, 2700, 8, 20, 2690, 2710), { x: 38 }, step(39, 2650, 5, 12, 2644, 2656)]);
  assert.deepStrictEqual(pts.map((p) => p.x), [39, 40]);
});

test('velocityDeltas: change and slope per unit between neighbours', () => {
  const d = C.velocityDeltas([{ x: 40, avg: 2700 }, { x: 40.5, avg: 2725 }, { x: 41, avg: 2727 }]);
  assert.deepStrictEqual(d.map((p) => p.slope), [50, 4]);
  assert.deepStrictEqual(d.map((p) => p.dv), [25, 2]);
  near(d[0].x, 40.25);
  assert.strictEqual(C.velocityDeltas([{ x: 1, avg: 1 }, { x: 1, avg: 2 }]).length, 0, 'same x is skipped, not divided by zero');
});

test('shotSeries: order, exclusion, SD uses n-1', () => {
  const shots = [{ order: 2, velocity: 2704 }, { order: 0, velocity: 2700 }, { order: 1, velocity: 2710, excluded: true }, { order: 3, velocity: 2708 }, { order: 4, velocity: null }];
  const { points, stats } = C.shotSeries(shots);
  assert.deepStrictEqual(points.map((p) => p.v), [2700, 2710, 2704, 2708]);
  assert.strictEqual(points[1].excluded, true);
  // used = 2700, 2704, 2708: mean 2704, sd = 4 (n-1)
  assert.strictEqual(stats.n, 3); assert.strictEqual(stats.avg, 2704); assert.strictEqual(stats.sd, 4); assert.strictEqual(stats.es, 8);
  assert.strictEqual(C.shotSeries([]).stats, null);
});

test('runningES grows, ignores excluded, starts at the 2nd shot', () => {
  const { points } = C.shotSeries([{ order: 0, velocity: 100 }, { order: 1, velocity: 105 }, { order: 2, velocity: 999, excluded: true }, { order: 3, velocity: 98 }, { order: 4, velocity: 103 }]);
  assert.deepStrictEqual(C.runningES(points), [{ k: 2, es: 5 }, { k: 3, es: 7 }, { k: 4, es: 7 }]);
});

test('poiOffsets: relative to mean, up is positive, y flipped from image space', () => {
  const g = (x, y) => ({ x: 1, groupSize: { centroidUnits: { x, y }, shotCount: 3 } });
  const steps = [{ ...g(10, 20), x: 1 }, { ...g(12, 18), x: 2 }, { ...g(11, 19), x: 3 }];
  const { points } = C.poiOffsets(steps);
  assert.deepStrictEqual(points.map((p) => p.dx), [-1, 1, 0]);
  assert.deepStrictEqual(points.map((p) => p.dy), [-1, 1, 0]); // image y 20 (lower) -> negative
  near(points.reduce((a, p) => a + p.dx, 0), 0); near(points.reduce((a, p) => a + p.dy, 0), 0);
});

test('linearFit: exact line, flat line, and degenerate x', () => {
  const f = C.linearFit([{ x: 20, y: 2451 }, { x: 70, y: 2500 }, { x: 120, y: 2549 }]);
  near(f.slope, 0.98, 1e-3); assert.strictEqual(f.r2, 1);
  assert.strictEqual(C.linearFit([{ x: 1, y: 5 }, { x: 1, y: 6 }]), null);
  assert.strictEqual(C.linearFit([{ x: 1, y: 5 }]), null);
  assert.strictEqual(C.linearFit([{ x: 1, y: 5 }, { x: 2, y: 5 }]).r2, 1);
});

test('tempPoints skips excluded shots', () => {
  const p = C.tempPoints([{ x: 30, velocityStats: { avg: 2500 }, shots: [{ velocity: 2499 }, { velocity: 1, excluded: true }] }]);
  assert.deepStrictEqual(p.shots, [{ x: 30, y: 2499 }]); assert.deepStrictEqual(p.avgs, [{ x: 30, y: 2500 }]);
});

test('view catalogue: every test offers only known views; defaults are offered; no ranking words', () => {
  const TT = require('../js/testTypes.js');
  const known = new Set(['velStep', 'velDelta', 'shotString', 'runningES', 'groupVsX', 'poi', 'sharedY', 'temp']);
  for (const k of Object.keys(TT)) {
    const vs = Charts.views(k);
    assert.ok(vs.length >= 3, k);
    vs.forEach((v) => assert.ok(v && known.has(v.key), `${k} offers ${v && v.key}`));
  }
  assert.ok(Charts.views('tempSensitivity').some((v) => v.key === 'temp'));
  assert.ok(!Charts.views('ocw').some((v) => v.key === 'temp'));
  const src = require('fs').readFileSync(require.resolve('../js/charts.js'), 'utf8');
  assert.ok(!/\b(safe load|recommended load|optimal load|best load|best node|ideal)\b/i.test(src), 'descriptive wording only');
});
