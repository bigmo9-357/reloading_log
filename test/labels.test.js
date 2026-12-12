'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Labels = require('../js/labels.js');

const lot = { name: '24-0817-A', caliber: '6.5 Creedmoor', dateLoaded: '2026-12-01', loadBullet: 'Sample 140 gr ELD', loadPowder: 'Powder X', loadCharge: 41.5, loadPrimer: 'Primer Y', loadHeadstamp: 'LC 23', loadBrass: 'Brass Z', brassFiringCount: 2, loadCoal: 2.81, loadCbto: 2.22, loadOther: 'neck sized' };

test('model carries every requested field, formatted', () => {
  const m = Labels.model(lot);
  assert.strictEqual(m.caliber, '6.5 Creedmoor'); assert.strictEqual(m.lot, '24-0817-A'); assert.strictEqual(m.date, '2026-12-01');
  assert.strictEqual(m.bullet, 'Sample 140 gr ELD');
  assert.strictEqual(m.powder, 'Powder X · 41.5 gr');
  assert.strictEqual(m.primer, 'Primer Y');
  assert.strictEqual(m.brass, 'HS LC 23 · Brass Z · 2× fired before');
  assert.strictEqual(m.dims, 'COAL 2.810 in · CBTO 2.220 in');
  assert.strictEqual(m.notes, 'neck sized');
});

test('model: empty lot gives empty strings (write-in lines), zero values are kept, junk is ignored', () => {
  const m = Labels.model({});
  Object.values(m).forEach((v) => assert.strictEqual(v, ''));
  assert.strictEqual(Labels.model({ brassFiringCount: 0 }).brass, '0× fired before', 'new brass (0 firings) still prints');
  assert.strictEqual(Labels.model({ loadCharge: 0 }).powder, '0 gr');
  assert.strictEqual(Labels.model({ loadCharge: NaN, loadCoal: 'abc', brassFiringCount: null }).powder, '');
  assert.strictEqual(Labels.model({ loadPowder: 'P' }).powder, 'P', 'powder without a charge');
  assert.strictEqual(Labels.model({ loadCharge: 40 }).powder, '40 gr', 'charge without a powder name');
  assert.strictEqual(Labels.model({ loadCbto: 2.2 }).dims, 'CBTO 2.200 in');
  assert.doesNotThrow(() => Labels.model(null));
});

test('layout: copies, skip, paging per size', () => {
  const lots = Array.from({ length: 12 }, (_, i) => ({ name: 'L' + i }));
  let r = Labels.layout(lots, { size: '2x4' });
  assert.strictEqual(r.per, 10); assert.strictEqual(r.pages.length, 2); assert.strictEqual(r.pages[0].length, 10); assert.strictEqual(r.pages[1].length, 2);
  r = Labels.layout(lots, { size: '2x4', skip: 3 });
  assert.deepStrictEqual(r.pages[0].slice(0, 4).map((c) => c && c.name), [null, null, null, 'L0']);
  assert.strictEqual(r.pages.flat().filter(Boolean).length, 12, 'skipping never drops a label');
  r = Labels.layout([lots[0]], { size: '1x2.625', copies: 31 });
  assert.strictEqual(r.per, 30); assert.strictEqual(r.pages.length, 2);
  assert.strictEqual(Labels.layout([lots[0]], { copies: 0 }).pages.flat().length, 1, 'copies floors at 1');
  assert.strictEqual(Labels.layout([lots[0]], { copies: 9999 }).pages.flat().filter(Boolean).length, 100, 'copies capped');
  assert.strictEqual(Labels.layout([lots[0]], { skip: 99 }).pages[0].filter((c) => !c).length, 9, 'skip leaves room for the label');
  assert.strictEqual(Labels.layout([lots[0]], { size: 'nope' }).per, 10, 'unknown size falls back');
});

test('geometry fits US Letter and wording is plain', () => {
  for (const [k, s] of Object.entries(Labels.SIZES)) {
    const wTotal = s.left + s.cols * s.w + (s.cols - 1) * s.gx, hTotal = s.top + s.rows * s.h + (s.rows - 1) * s.gy;
    assert.ok(wTotal <= 8.5 + 1e-9, `${k} width ${wTotal}`); assert.ok(hTotal <= 11 + 1e-9, `${k} height ${hTotal}`);
  }
  assert.ok(!/\b(safe|recommended|optimal|max(imum)?)\b/i.test(Labels.REMINDER));
});
