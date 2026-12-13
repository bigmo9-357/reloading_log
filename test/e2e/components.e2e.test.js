'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

const getAll = (page, store) => page.evaluate(async (s) => (await (await fetch('/api/records/' + s, { headers: { 'X-Reload-Log': '1' } })).json()), store);

test('component inventory: add items, pick them when building a lot and a step', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);

    // No inventory yet: the lot form says how to get drop-downs and shows none
    await page.click('#ob-sample'); await page.waitForTimeout(1200);
    await page.goto(srv.base + '/#/ammo'); await page.click('text=+ New ammo lot');
    await page.waitForSelector('.l-loadpowder');
    assert.strictEqual(await page.locator('.comp-pick').count(), 0, 'no drop-downs when the inventory is empty');
    assert.match(await page.textContent('.lot-load-details'), /Component Inventory/);
    await page.click('.modal .cancel');

    // Add components on the inventory page
    await page.goto(srv.base + '/#/components'); await page.waitForSelector('.comp-add');
    const add = async (kind, name, lot, qty, unit, maker) => {
      await page.click('.comp-add'); await page.waitForSelector('.c-name');
      await page.selectOption('.c-kind', kind);
      await page.fill('.c-name', name); await page.fill('.c-lot', lot); await page.fill('.c-qty', String(qty));
      if (unit) await page.selectOption('.c-unit', unit);
      if (maker) await page.fill('.c-maker', maker);
      await page.click('.modal .save'); await page.waitForSelector('.c-name', { state: 'detached' });
    };
    await add('powder', 'Test Powder A', 'P-111', 8, 'lb', 'Maker A');
    await add('powder', 'Test Powder A', 'P-222', 1, 'lb');       // same name, different lot
    await add('bullet', 'Test Bullet 168', 'B-9', 100, 'pcs');
    await add('primer', 'Test Primer SR', 'R-5', 1000, 'pcs');
    await add('brass', 'Test Brass', 'H-1', 50, 'pcs');
    await page.waitForSelector('.comp-table');
    assert.strictEqual(await page.locator('.comp-table tbody tr').count(), 5);
    // blank name is refused
    await page.click('.comp-add'); await page.click('.modal .save');
    assert.match(await page.textContent('.comp-err'), /name/i);
    await page.click('.modal .cancel');

    // Build a lot by picking from the lists; both the name and the lot number fill in
    await page.goto(srv.base + '/#/ammo'); await page.click('text=+ New ammo lot'); await page.waitForSelector('.l-pick-powder');
    await page.fill('.l-name', 'PICKED-1');
    const powderOpts = await page.$$eval('.l-pick-powder option', (o) => o.map((x) => x.textContent));
    assert.ok(powderOpts.includes('Test Powder A · lot P-111') && powderOpts.includes('Test Powder A · lot P-222'), 'same-name items are told apart by lot: ' + powderOpts);
    await page.selectOption('.l-pick-powder', { label: 'Test Powder A · lot P-222' });
    assert.strictEqual(await page.inputValue('.l-loadpowder'), 'Test Powder A');
    assert.strictEqual(await page.inputValue('.l-powder'), 'P-222');
    await page.selectOption('.l-pick-bullet', { index: 1 });
    await page.selectOption('.l-pick-primer', { index: 1 });
    await page.selectOption('.l-pick-brass', { index: 1 });
    assert.strictEqual(await page.inputValue('.l-loadbullet'), 'Test Bullet 168');
    assert.strictEqual(await page.inputValue('.l-primer'), 'R-5');
    await page.fill('.l-loadcharge', '40'); await page.fill('.l-rounds', '100');
    // typing over a picked name un-picks it (so the link never claims more than the text)
    await page.fill('.l-loadbrass', 'Something else');
    assert.strictEqual(await page.inputValue('.l-pick-brass'), '', 'editing the text clears the pick');
    await page.click('.modal .save'); await page.waitForTimeout(600);

    const comps = await getAll(page, 'components');
    const pA2 = comps.find((c) => c.lotNumber === 'P-222');
    const lots = await getAll(page, 'lots');
    const lot = lots.find((l) => l.name === 'PICKED-1');
    assert.strictEqual(lot.loadPowder, 'Test Powder A');
    assert.strictEqual(lot.powderLot, 'P-222');
    assert.strictEqual(lot.powderComponentId, pA2.id);
    assert.strictEqual(lot.bulletComponentId, comps.find((c) => c.kind === 'bullet').id);
    assert.strictEqual(lot.brassComponentId, null);
    assert.strictEqual(lot.loadBrass, 'Something else');

    // Inventory now shows estimated use: powder 40 gr x 100 = 4000 gr = 0.57 lb of 1 lb; bullets 100 of 100
    await page.goto(srv.base + '/#/components'); await page.waitForSelector('.comp-table');
    const rowText = async (needle) => page.locator('.comp-table tbody tr', { hasText: needle }).first().innerText();
    assert.match(await rowText('P-222'), /0\.57 lb/);
    assert.match(await rowText('P-222'), /0\.43 lb/);
    assert.match(await rowText('P-111'), /8\.00 lb/);
    assert.match(await rowText('B-9'), /100 pcs/);
    assert.match(await page.textContent('.comp-table'), /Test Brass/);

    // Editing the lot keeps its picks preselected
    await page.goto(srv.base + '/#/lot/' + lot.id); await page.click('text=Edit');
    await page.waitForSelector('.l-pick-powder');
    assert.strictEqual(await page.inputValue('.l-pick-powder'), pA2.id);
    await page.click('.modal .cancel');

    // Steps: primer and bullet lists in the step form
    const runs = await getAll(page, 'testRuns');
    await page.goto(srv.base + '/#/testrun/' + runs[0].id); await page.click('text=+ Add Step');
    await page.waitForSelector('.r-pick-primer');
    await page.selectOption('.r-pick-primer', { index: 1 });
    assert.strictEqual(await page.inputValue('.r-primer'), 'Test Primer SR');
    await page.click('.modal .cancel');

    // Retired items leave the lists, but stay in the inventory when asked for
    await page.goto(srv.base + '/#/components'); await page.waitForSelector('.comp-table');
    await page.locator('.comp-table tbody tr', { hasText: 'P-111' }).locator('.comp-edit').click();
    await page.check('.c-retired'); await page.click('.modal .save'); await page.waitForSelector('.c-name', { state: 'detached' });
    assert.strictEqual(await page.locator('.comp-table tbody tr', { hasText: 'P-111' }).count(), 0, 'retired hidden by default');
    await page.check('.comp-show-retired');
    assert.strictEqual(await page.locator('.comp-table tbody tr', { hasText: 'P-111' }).count(), 1);
    await page.goto(srv.base + '/#/ammo'); await page.click('text=+ New ammo lot'); await page.waitForSelector('.l-pick-powder');
    const after = await page.$$eval('.l-pick-powder option', (o) => o.map((x) => x.textContent));
    assert.ok(!after.some((t) => /P-111/.test(t)), 'retired item is not offered');
    await page.click('.modal .cancel');

    // Delete leaves the lot's own text alone
    await page.goto(srv.base + '/#/components'); await page.waitForSelector('.comp-table');
    await page.locator('.comp-table tbody tr', { hasText: 'P-222' }).locator('.comp-edit').click();
    await page.click('.comp-delete');
    await page.click('.confirm');
    await page.waitForTimeout(600);
    assert.ok(!(await getAll(page, 'components')).some((c) => c.lotNumber === 'P-222'));
    assert.strictEqual((await getAll(page, 'lots')).find((l) => l.name === 'PICKED-1').powderLot, 'P-222');
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});
