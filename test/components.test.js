'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Components, COMP_KINDS } = require('../js/components.js');
const { normalizeImport, wrapExport, SCHEMA_VERSION } = require('../server/schema');

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('powder use = charge x rounds, in the unit the stock was entered in', () => {
  const comp = { id: 'p1', kind: 'powder', name: 'X', quantity: 8, unit: 'lb' };
  const lots = [
    { id: 'a', powderComponentId: 'p1', loadCharge: 40, roundsLoaded: 100 },  // 4000 gr
    { id: 'b', powderComponentId: 'p1', loadCharge: 41.5, roundsLoaded: 50 }, // 2075 gr
    { id: 'c', powderComponentId: 'other', loadCharge: 99, roundsLoaded: 999 },
  ];
  const e = Components.estimateUsed(comp, lots);
  near(e.used, 6075 / 7000);
  near(e.remaining, 8 - 6075 / 7000);
  assert.strictEqual(e.lots, 2);
  assert.strictEqual(e.incomplete, 0);
  near(Components.estimateUsed({ ...comp, unit: 'kg' }, lots).used, 6075 / 15432.358352941, 1e-9);
  near(Components.estimateUsed({ ...comp, unit: 'g' }, lots).used, 6075 / 15.432358352941, 1e-6);
});

test('lots missing a charge or a round count are flagged, not guessed', () => {
  const comp = { id: 'p1', kind: 'powder', quantity: 1, unit: 'lb' };
  const e = Components.estimateUsed(comp, [{ powderComponentId: 'p1', loadCharge: 40 }, { powderComponentId: 'p1', roundsLoaded: 10 }, { powderComponentId: 'p1', loadCharge: 40, roundsLoaded: 7000 / 40 }]);
  assert.strictEqual(e.incomplete, 2);
  near(e.used, 1);
});

test('bullets and primers count rounds loaded; brass is never used up', () => {
  const lots = [{ bulletComponentId: 'b', primerComponentId: 'p', brassComponentId: 'c', roundsLoaded: 20 }, { bulletComponentId: 'b', roundsLoaded: 30 }];
  assert.strictEqual(Components.estimateUsed({ id: 'b', kind: 'bullet', quantity: 100, unit: 'pcs' }, lots).remaining, 50);
  assert.strictEqual(Components.estimateUsed({ id: 'p', kind: 'primer', quantity: 100, unit: 'pcs' }, lots).used, 20);
  const brass = Components.estimateUsed({ id: 'c', kind: 'brass', quantity: 100, unit: 'pcs' }, lots);
  assert.strictEqual(brass.counted, false);
  assert.strictEqual(brass.remaining, null);
});

test('no quantity entered means no "left" figure; nothing linked means nothing used', () => {
  const e = Components.estimateUsed({ id: 'x', kind: 'primer', unit: 'pcs' }, [{ primerComponentId: 'x', roundsLoaded: 5 }]);
  assert.strictEqual(e.used, 5); assert.strictEqual(e.remaining, null);
  assert.strictEqual(Components.estimateUsed({ id: 'y', kind: 'primer', quantity: 10, unit: 'pcs' }, []).remaining, 10);
});

test('drop-down text and quantity formatting', () => {
  assert.strictEqual(Components.optionLabel({ name: 'Varget', lotNumber: '3041' }), 'Varget · lot 3041');
  assert.strictEqual(Components.optionLabel({ name: 'Varget' }), 'Varget');
  assert.strictEqual(Components.fmtQty(1000, 'pcs'), '1000 pcs');
  assert.strictEqual(Components.fmtQty(0.8679, 'lb'), '0.87 lb');
  assert.strictEqual(Components.fmtQty(null, 'lb'), '—');
});

test('each kind names the lot fields it fills', () => {
  assert.deepStrictEqual(COMP_KINDS.map((k) => k.lotField), ['powderLot', 'bulletLot', 'primerLot', 'brassLot']);
});

test('exports carry components; older exports without them still import', () => {
  assert.strictEqual(SCHEMA_VERSION, 3);
  const data = { firearms: [], lots: [], testRuns: [], recipes: [], shots: [], sources: [], components: [{ id: 'c1', kind: 'powder', name: 'X' }] };
  const r = normalizeImport(JSON.parse(JSON.stringify(wrapExport(data, '9'))));
  assert.ok(r.ok); assert.strictEqual(r.data.components.length, 1);
  const old = normalizeImport({ app: 'reload-log', schemaVersion: 2, data: { firearms: [{ id: 'f' , name: 'R'}] } });
  assert.ok(old.ok); assert.deepStrictEqual(old.data.components, []);
});
