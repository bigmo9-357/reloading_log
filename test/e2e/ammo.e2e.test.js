'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

test('Ammo inventory: lots without firearms, filters, use log', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async () => {
  const srv = await startServer();
  const base = srv.base;
  const { browser, page, errors } = await open(base);
  try {
    const failures = []; const ok = (c, n) => { if (!c) failures.push(n); };
    await page.goto(base + '/'); await acceptTerms(page);
    await page.click('a[href="#/ammo"]'); await page.waitForSelector('.ammo-filters');
    ok(await page.locator('.empty').count() === 1, 'empty ammo page');
    // create lot with no firearm
    const mk = async (name, powder, bullet, rounds, cal, loc) => {
      await page.goto(base + '/#/ammo'); await page.waitForTimeout(400);
      await page.click('button:has-text("New ammo lot")'); await page.waitForSelector('.l-name');
      await page.fill('.l-name', name); await page.fill('.l-caliber', cal); await page.fill('.l-loadpowder', powder);
      await page.fill('.l-loadcharge', '40.5'); await page.fill('.l-loadbullet', bullet); await page.fill('.l-rounds', String(rounds)); await page.fill('.l-location', loc);
      await page.click('.modal .save'); await page.waitForTimeout(700);
    };
    await mk('24-0817-A', 'Powder X', 'Bullet 1', 100, '6.5 CM', 'can 3');
    ok((await page.locator('#main-pane h1').innerText()) === '24-0817-A', 'lands on new lot page');
    ok((await page.locator('.load-table').innerText()).includes('Powder X'), 'load panel shows');
    ok((await page.locator('.rounds-panel').innerText()).includes('on hand 100'), 'on hand 100');
    ok(await page.locator('.tree-label:has-text("Ammo (no firearm)")').count() === 1, 'tree orphan group');
    ok((await page.locator('.breadcrumb').innerText()).includes('Ammo inventory'), 'breadcrumb ammo');
    // log use
    await page.click('button:has-text("Log rounds used")'); await page.fill('.u-count', '20'); await page.fill('.u-note', 'range day'); await page.click('.modal .save'); await page.waitForTimeout(600);
    ok((await page.locator('.rounds-panel').innerText()).includes('on hand 80'), 'on hand 80 after use');
    // test run under orphan lot, add shots
    await page.click('button:has-text("New Test Run")'); await page.click('.modal .save'); await page.waitForTimeout(1000);
    await page.goto(base + '/#/ammo'); await page.waitForTimeout(400);
    await mk('24-0901-B', 'Powder X', 'Bullet 2', 50, '6.5 CM', 'can 4');
    await mk('24-1001-C', 'Powder Y', 'Bullet 3', 30, '.308', 'shelf');
    await page.goto(base + '/#/ammo'); await page.waitForTimeout(500);
    ok(await page.locator('.ammo-table tbody tr').count() === 3, '3 rows');
    await page.fill('.ammo-q', 'powder x'); await page.waitForTimeout(200);
    ok(await page.locator('.ammo-table tbody tr').count() === 2, 'filter by powder');
    await page.fill('.ammo-q', ''); await page.selectOption('.ammo-cal', '.308'); ok(await page.locator('.ammo-table tbody tr').count() === 1, 'caliber filter');
    await page.selectOption('.ammo-cal', ''); await page.click('a.xref:has-text("Bullet 2")'); await page.waitForTimeout(200);
    ok(await page.locator('.ammo-table tbody tr').count() === 1, 'xref click filters');
    await page.fill('.ammo-q', ''); await page.click('th[data-k="roundsLoaded"]'); await page.waitForTimeout(200);
    ok((await page.locator('.ammo-table tbody tr').first().innerText()).includes('24-1001-C'), 'sort asc by loaded');
    ok((await page.locator('.ammo-count').innerText()).includes('rounds on hand'), 'count line');
    // related lots on lot A
    await page.click('a:has-text("24-0817-A")'); await page.waitForTimeout(600);
    ok((await page.locator('.related-lots').innerText()).includes('24-0901-B'), 'related lots shares powder');
    // search finds by powder
    await page.fill('.sidebar-search-input', 'Powder Y'); await page.waitForTimeout(500);
    ok((await page.locator('.sidebar-search-results').innerText()).includes('24-1001-C'), 'sidebar search by load field');
    // attach to firearm via edit
    await page.evaluate(async () => { await DB.put('firearms', { id: 'f1', name: 'Rifle One', caliber: '6.5 CM', startingRoundCount: 0 }); });
    await page.click('button:has-text("Edit lot")'); await page.selectOption('.l-firearm', 'f1'); await page.click('.modal .save'); await page.waitForTimeout(700);
    ok((await page.locator('.breadcrumb').innerText()).includes('Rifle One'), 'now under firearm');
    // delete orphan lot undo
    await page.goto(base + '/#/lot/' + await page.evaluate(async () => (await DB.getAll('lots')).find(l => l.name === '24-1001-C').id)); await page.waitForTimeout(500);
    await page.click('button:has-text("Delete lot")'); await page.click('.modal .confirm'); await page.waitForTimeout(700);
    ok(page.url().endsWith('#/ammo'), 'delete returns to ammo');
    await page.locator('.toast-undo').last().click(); await page.waitForTimeout(600);
    ok(await page.evaluate(async () => (await DB.getAll('lots')).length) === 3, 'undo restored lot');
    await page.goto(base + '/#/ammo'); await page.waitForTimeout(500);

    assert.deepStrictEqual(failures, [], 'failed checks: ' + failures.join('; '));
    assert.deepStrictEqual(errors, [], 'page errors');
  } finally {
    await browser.close();
    await srv.stop();
  }
});
