'use strict';
// Reference checks for the statistics. Expected values were worked out by hand (shown in
// comments) so a code change that alters the math fails here instead of silently shipping.
const test = require('node:test');
const assert = require('node:assert');
global.TEST_TYPES = require('../js/testTypes.js'); // stats.js reads this browser global
const Stats = require('../js/stats.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('velocityStats: five-shot string', () => {
  // mean 2700; deviations -0,+10,-10,+5,-5 -> squares 0,100,100,25,25 = 250; sample variance 250/4 = 62.5; SD = 7.9057 -> 7.9
  const r = Stats.velocityStats([2700, 2710, 2690, 2705, 2695].map((velocity) => ({ velocity })));
  assert.deepStrictEqual(r, { n: 5, avg: 2700, min: 2690, max: 2710, es: 20, sd: 7.9 });
});

test('velocityStats: excluded shots are ignored', () => {
  // remaining 2700,2710,2690,2705: mean 2701.25 (rounded 2701.3); squares 1.5625+76.5625+126.5625+14.0625 = 218.75; /3 = 72.9167; SD 8.539 -> 8.5
  const shots = [2700, 2710, 2690, 2705, 2695].map((velocity, i) => ({ velocity, excluded: i === 4 }));
  const r = Stats.velocityStats(shots);
  assert.strictEqual(r.n, 4); assert.strictEqual(r.avg, 2701.3); assert.strictEqual(r.sd, 8.5); assert.strictEqual(r.es, 20);
});

test('velocityStats: sample SD uses n-1, not n', () => {
  // two shots 2000 and 2010: sample SD = sqrt(50) = 7.07 -> 7.1 (population SD would be 5.0)
  assert.strictEqual(Stats.velocityStats([{ velocity: 2000 }, { velocity: 2010 }]).sd, 7.1);
});

test('velocityStats: edge cases', () => {
  assert.strictEqual(Stats.velocityStats([]), null);
  assert.strictEqual(Stats.velocityStats([{ velocity: null }, { velocity: undefined }]), null);
  const one = Stats.velocityStats([{ velocity: 2650 }]);
  assert.deepStrictEqual(one, { n: 1, avg: 2650, min: 2650, max: 2650, es: 0, sd: 0 });
});

test('groupSizeFromPoints: two holes', () => {
  // (0,0) and (30,40): distance 50 px; 10 px per unit -> ES 5; centroid (15,20), each 25 px away -> mean radius 2.5
  const r = Stats.groupSizeFromPoints([{ x: 0, y: 0 }, { x: 30, y: 40 }], 10);
  assert.strictEqual(r.extremeSpread, 5); assert.strictEqual(r.meanRadius, 2.5); assert.strictEqual(r.shotCount, 2);
});

test('groupSizeFromPoints: three holes', () => {
  // (0,0),(3,0),(0,4): longest pair (3,0)-(0,4) = 5. centroid (1, 4/3). distances 1.6667, 2.4037, 2.8480 -> mean 2.3061
  const r = Stats.groupSizeFromPoints([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 4 }], 1);
  assert.strictEqual(r.extremeSpread, 5); close(r.meanRadius, 2.3061, 0.001);
});

test('groupSizeFromPoints: refuses incomplete input', () => {
  assert.strictEqual(Stats.groupSizeFromPoints([{ x: 1, y: 1 }], 10), null);
  assert.strictEqual(Stats.groupSizeFromPoints([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0), null);
  assert.strictEqual(Stats.groupSizeFromPoints(null, 10), null);
});

const step = (x, avg, sd = 5) => ({ x, velocityStats: { n: 3, avg, sd, min: avg - sd, max: avg + sd, es: 2 * sd } });

test('flat-spot finder picks the lowest-slope window', () => {
  // windows of 3 steps; slopes (fps per unit charge): 100, 52, 4, 48 -> the 11..12 window wins
  const steps = [step(10, 2600), step(10.5, 2650), step(11, 2700), step(11.5, 2702), step(12, 2704), step(12.5, 2750)];
  const r = Stats.analyzeVelocityFlatSpot(steps);
  assert.strictEqual(r.flatRegion.from, 11); assert.strictEqual(r.flatRegion.to, 12); assert.strictEqual(r.flatRegion.slope, 4);
});

test('flat-spot finder needs at least three usable steps', () => {
  const r = Stats.analyzeVelocityFlatSpot([step(10, 2600), step(11, 2700)]);
  assert.match(r.summary, /Not enough/);
});

test('analysis wording stays descriptive (no safety or best-load claims)', () => {
  const forbidden = /\b(safe|safest|recommend\w*|optimal|best load|ideal)\b/i;
  const steps = [step(10, 2600), step(10.5, 2650), step(11, 2700), step(11.5, 2702), step(12, 2704), step(12.5, 2750)];
  const withGroups = steps.map((s, i) => ({ ...s, groupSize: { extremeSpread: 1 + i * 0.1, centroidPx: { x: i, y: 0 }, centroidUnits: { x: i * 0.1, y: 0 } }, unitPoint: { x: 0.1 * i, y: 0.2 } }));
  const tests = require('../js/testTypes.js');
  for (const [key, t] of Object.entries(tests)) {
    const r = Stats.runAnalysis(key, withGroups);
    assert.ok(r && typeof r.summary === 'string', `${key} returns a summary`);
    assert.doesNotMatch(r.summary, forbidden, `${key} summary: ${r.summary}`);
    assert.doesNotMatch(t.blurb, forbidden, `${key} blurb`);
  }
});
