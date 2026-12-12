'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { normalizeImport, wrapExport, SCHEMA_VERSION } = require('../server/schema');

const good = () => ({
  firearms: [{ id: 'f1', name: 'Rifle' }],
  lots: [{ id: 'l1', firearmId: 'f1', name: 'Lot' }],
  testRuns: [{ id: 't1', lotId: 'l1', testType: 'satterlee' }],
  recipes: [{ id: 'r1', testRunId: 't1', x: 40.5 }],
  shots: [{ id: 's1', recipeId: 'r1', velocity: 2700 }],
  sources: [],
});

test('accepts a legacy browser-only dump', () => {
  const r = normalizeImport(good());
  assert.ok(r.ok); assert.strictEqual(r.fromVersion, 1); assert.strictEqual(r.data.shots.length, 1);
});
test('accepts its own export envelope and round-trips', () => {
  const env = wrapExport(good(), '9.9.9');
  const r = normalizeImport(JSON.parse(JSON.stringify(env)));
  assert.ok(r.ok); assert.strictEqual(r.fromVersion, SCHEMA_VERSION); assert.deepStrictEqual(r.data.lots, good().lots);
});
test('ignores the old "meta" section silently and warns on unknown ones', () => {
  const d = good(); d.meta = [{ id: 'linkedFolder' }]; d.surprise = [];
  const r = normalizeImport(d);
  assert.ok(r.ok); assert.ok(r.warnings.some((w) => /surprise/.test(w))); assert.ok(!r.warnings.some((w) => /meta/.test(w)));
});
test('rejects data from a newer schema version', () => {
  const r = normalizeImport({ app: 'reload-log', schemaVersion: SCHEMA_VERSION + 1, data: good() });
  assert.ok(!r.ok); assert.match(r.errors[0], /newer version/);
});
test('rejects things that are not exports', () => {
  for (const bad of [null, 5, 'x', [], {}, { hello: 'world' }]) assert.ok(!normalizeImport(bad).ok);
});
test('rejects duplicate ids, missing ids, bad velocities and bad step values', () => {
  const d = good(); d.shots.push({ id: 's1', recipeId: 'r1', velocity: 2701 });
  assert.match(normalizeImport(d).errors.join(' '), /duplicate/);
  const e = good(); e.lots.push({ name: 'no id' });
  assert.match(normalizeImport(e).errors.join(' '), /id/);
  const f = good(); f.shots[0].velocity = '2700';
  assert.match(normalizeImport(f).errors.join(' '), /velocity/);
  const g = good(); g.shots[0].velocity = Infinity;
  assert.ok(!normalizeImport(JSON.parse(JSON.stringify(g, (k, v) => (v === Infinity ? 'x' : v)))).ok);
  const h = good(); h.recipes[0].x = 'forty';
  assert.match(normalizeImport(h).errors.join(' '), /number/);
});
test('reports (but keeps) records whose parent is missing', () => {
  const d = good(); d.shots.push({ id: 's2', recipeId: 'gone', velocity: 1 });
  const r = normalizeImport(d);
  assert.ok(r.ok); assert.ok(r.warnings.some((w) => /missing recipes/.test(w))); assert.strictEqual(r.data.shots.length, 2);
});
test('a store that is not a list is an error', () => {
  const d = good(); d.lots = { id: 'x' };
  assert.ok(!normalizeImport(d).ok);
});
