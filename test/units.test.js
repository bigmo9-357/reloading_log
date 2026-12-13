'use strict';
// Units: conversion, round trips, and "stored data never changes with the display unit".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
global.Units = require('../js/units.js');
global.TEST_TYPES = require('../js/testTypes.js');
const Stats = require('../js/stats.js');
const Labels = require('../js/labels.js');
const U = Units;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const reset = () => U.use(U.PRESETS.us);

test('US units are the identity', () => {
  reset();
  assert.strictEqual(U.toDisplay('velocity', 2700), 2700);
  assert.strictEqual(U.fromDisplay('weight', 41.5), 41.5);
  assert.strictEqual(U.text('velocity', 2700), '2700 fps');
  assert.strictEqual(U.input('length', 2.8), '2.8');
  assert.strictEqual(U.input('length', null), '');
});

test('metric conversions match known values', () => {
  U.use(U.PRESETS.metric);
  near(U.toDisplay('velocity', 2700), 822.96);
  near(U.toDisplay('weight', 100), 6.479891);
  near(U.toDisplay('length', 2.8), 71.12);
  near(U.toDisplay('temp', 32), 0);
  near(U.toDisplay('temp', 212), 100);
  near(U.toDisplay('altitude', 1000), 304.8);
  assert.strictEqual(U.text('velocity', 2700), '823 m/s');
  assert.strictEqual(U.label('temp'), '°C');
  reset();
});

test('a temperature DIFFERENCE has no offset, and a rate converts both sides', () => {
  U.use(U.PRESETS.metric);
  near(U.deltaToDisplay('temp', 18), 10);
  // 1 fps per degree F = 0.3048 m/s per 5/9 degC = 0.54864 m/s per degC
  near(U.rateToDisplay('velocity', 'temp', 1), 0.54864);
  reset();
});

test('typed values round-trip to the same stored value (no drift over repeated edits)', () => {
  U.use(U.PRESETS.metric);
  for (const stored of [2700, 2713.4, 40.5, 2.8, 2.355, 70, -10, 0, 31.9]) {
    for (const q of ['velocity', 'weight', 'length', 'temp', 'altitude']) {
      let v = stored;
      for (let i = 0; i < 20; i++) v = U.fromDisplay(q, U.toDisplay(q, v));
      near(v, stored, 1e-3);
    }
  }
  assert.strictEqual(U.read('temp', '0'), 32, '0 degC is a real value, not "blank"');
  assert.strictEqual(U.read('velocity', ''), null);
  assert.strictEqual(U.read('velocity', 'abc'), null);
  assert.strictEqual(U.read('velocity', '823,5'), U.fromDisplay('velocity', 823.5), 'decimal comma accepted');
  reset();
});

test('unknown or damaged saved preferences fall back to US units', () => {
  U.use({ velocity: 'furlongs', weight: 'g', temp: 7 });
  assert.deepStrictEqual(U.prefs, { velocity: 'fps', weight: 'g', length: 'in', temp: 'F', altitude: 'ft' });
  U.use(null);
  assert.ok(U.isDefault());
});

test('test-type axis labels and quantities follow the setting', () => {
  reset();
  assert.strictEqual(TEST_TYPES.satterlee.xAxis.label, 'Charge Weight (gr)');
  U.use(U.PRESETS.metric);
  assert.strictEqual(TEST_TYPES.satterlee.xAxis.label, 'Charge Weight (g)');
  assert.strictEqual(U.xQuantity(TEST_TYPES.satterlee), 'weight');
  for (const [key, t] of Object.entries(TEST_TYPES)) assert.ok(['weight', 'length', 'temp'].includes(t.xAxis.quantity), `${key} has an x quantity`);
  reset();
});

test('analysis results do not depend on the display unit', () => {
  const steps = [10, 10.5, 11, 11.5, 12].map((x, i) => ({
    x, shots: [2600 + i * 40, 2604 + i * 40, 2598 + i * 40].map((velocity) => ({ velocity })),
  })).map((s) => ({ ...s, velocityStats: Stats.velocityStats(s.shots) }));
  reset();
  const us = Stats.runAnalysis('satterlee', steps);
  U.use(U.PRESETS.metric);
  const metric = Stats.runAnalysis('satterlee', steps);
  assert.deepStrictEqual(metric.flatRegion, us.flatRegion, 'same region found in either unit');
  assert.notStrictEqual(metric.summary, us.summary, 'but the words are in the chosen unit');
  assert.match(metric.summary, /m\/s/);
  assert.doesNotMatch(metric.summary, /\bfps\b/);
  reset();
});

test('lot labels print in the chosen units', () => {
  reset();
  assert.strictEqual(Labels.model({ loadPowder: 'X', loadCharge: 40 }).powder, 'X · 40 gr');
  U.use(U.PRESETS.metric);
  assert.match(Labels.model({ loadPowder: 'X', loadCharge: 40 }).powder, /2\.592 g$/);
  assert.match(Labels.model({ loadCoal: 2.8 }).dims, /COAL 71\.12 mm/);
  reset();
});

test('chronograph numbers are read in the unit the file names, else the unit on screen', () => {
  reset();
  near(U.storedVelocity(823, 'mps'), 2700.1312, 1e-3);
  assert.strictEqual(U.storedVelocity(2700, 'fps'), 2700);
  U.use(U.PRESETS.metric);
  near(U.storedVelocity(823, null), 2700.1312, 1e-3);
  assert.strictEqual(U.storedVelocity(2700, 'fps'), 2700, 'a file that says fps stays fps in metric mode');
  reset();
});

// Guard against new hardcoded units creeping back into screens. Stored-unit labels are fine in the
// places listed below (data model comments, the units module itself, and the Settings "stored as" column).
test('no hardcoded display units left in the screens', () => {
  const dir = path.join(__dirname, '..', 'js');
  const skip = new Set(['units.js', 'settings.js']);
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && !skip.has(n))) {
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      const code = line.replace(/\/\/.*$/, '');
      if (/['"`>(][^'"`]*\((fps|gr|in|\\u00b0F|°F)\)/.test(code) || /\bfps\b(?!['"`]?\s*:)/.test(code.replace(/\$\{[^}]*\}/g, '')) && /['"`]/.test(code) && !/Units|unitHint|\/fps\||column labeled/.test(code)) {
        bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 110)}`);
      }
    });
  }
  assert.deepStrictEqual(bad, [], 'hardcoded unit text:\n' + bad.join('\n'));
});
