'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

test('lot labels: form fields, dialog, preview, print job, multi-lot, skip', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.goto(srv.base + '/#/ammo'); await page.waitForSelector('.ammo-filters');
    // create a lot through the form, including the new label fields
    await page.click('button:has-text("New ammo lot")'); await page.waitForSelector('.l-name');
    await page.fill('.l-name', '24-0817-A'); await page.fill('.l-caliber', '6.5 Creedmoor'); await page.fill('.l-loadbullet', 'Sample 140 gr ELD');
    await page.fill('.l-loadpowder', 'Powder X'); await page.fill('.l-loadcharge', '41.5'); await page.fill('.l-loadprimer', 'Primer Y');
    await page.fill('.l-loadbrass', 'Brass Z'); await page.fill('.l-loadheadstamp', 'LC 23'); await page.fill('.l-firings', '2');
    await page.fill('.l-loadcoal', '2.81'); await page.fill('.l-loadcbto', '2.22'); await page.fill('.l-loadother', 'neck sized');
    await page.click('.modal .save'); await page.waitForTimeout(700);
    const stored = await page.evaluate(async () => (await DB.getAll('lots'))[0]);
    assert.strictEqual(stored.loadHeadstamp, 'LC 23'); assert.strictEqual(stored.loadCbto, 2.22);
    assert.ok((await page.locator('.load-table').innerText()).includes('LC 23'), 'headstamp shows on the lot page');

    // print from the lot page
    await page.evaluate(() => { window.print = () => { const s = document.getElementById('label-sheet'); window.__job = { text: s.innerText, pages: s.querySelectorAll('.ls-page').length, labels: s.querySelectorAll('.lb').length, pageCss: document.getElementById('label-page-style').textContent, bodyClass: document.body.classList.contains('print-labels') }; }; });
    await page.click('button:has-text("Print label")'); await page.waitForSelector('.label-dialog .lb-preview');
    const prev = await page.locator('.lb-preview').innerText();
    for (const want of ['6.5 Creedmoor', '24-0817-A', '2026-', 'Sample 140 gr ELD', 'Powder X', '41.5 gr', 'Primer Y', 'HS LC 23', 'Brass Z', '2× fired before', 'COAL 2.810 in', 'CBTO 2.220 in', 'neck sized', 'Handload']) assert.ok(prev.includes(want), 'preview has ' + want + ' in: ' + prev);
    assert.ok(!/\b(safe|recommended|optimal)\b/i.test(prev), 'no advice wording');
    await page.click('.label-dialog .save'); await page.waitForTimeout(200);
    const job = await page.evaluate(() => window.__job);
    assert.strictEqual(job.labels, 1); assert.strictEqual(job.pages, 1); assert.ok(job.bodyClass); assert.ok(/size: 8\.5in 11in; margin: 0/.test(job.pageCss));
    assert.ok(job.text.includes('Powder X'));
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.label-modal')), false, 'dialog closed');

    // blank lot -> write-in lines, nothing invented
    await page.evaluate(async () => { await DB.put('lots', { id: 'blank1', name: 'B-1', firearmId: null }); });
    await page.goto(srv.base + '/#/lot/blank1'); await page.waitForSelector('button:has-text("Print label")');
    await page.click('button:has-text("Print label")'); await page.waitForSelector('.lb-preview');
    assert.ok(await page.locator('.lb-preview .lb-blank').count() >= 7, 'blank fields render write-in lines');
    await page.click('.label-dialog .cancel');

    // many lots from the inventory: select, copies, skip, small size
    await page.evaluate(async () => { for (let i = 0; i < 11; i++) await DB.put('lots', { id: 'm' + i, name: 'M-' + String(i).padStart(2, '0'), caliber: '9mm', loadPowder: 'P', loadCharge: 4 + i / 10 }); });
    await page.goto(srv.base + '/#/ammo'); await page.waitForSelector('.ammo-table');
    assert.ok(await page.locator('button:has-text("Print labels")').isDisabled(), 'disabled with nothing ticked');
    await page.click('.sel-all'); await page.waitForTimeout(100);
    assert.ok((await page.locator('button:has-text("Print labels (")').innerText()).includes('(13)'), 'all 13 selected');
    await page.click('.sel-row >> nth=0'); await page.waitForTimeout(100);
    assert.ok((await page.locator('button:has-text("Print labels (")').innerText()).includes('(12)'), 'one unticked');
    await page.click('button:has-text("Print labels (")'); await page.waitForSelector('.label-dialog');
    assert.ok((await page.locator('.lb-count').innerText()).includes('12 labels on 2 pages'), await page.locator('.lb-count').innerText());
    await page.fill('.lb-skip', '4'); await page.waitForTimeout(100);
    assert.ok((await page.locator('.lb-count').innerText()).includes('12 labels on 2 pages'));
    await page.fill('.lb-skip', '9'); await page.waitForTimeout(100);
    assert.ok((await page.locator('.lb-count').innerText()).includes('12 labels on 3 pages'), 'skip 9 pushes the last labels onto a third page');
    await page.selectOption('.lb-size', '1x2.625'); await page.waitForTimeout(100);
    assert.strictEqual(await page.locator('.lb-rem-wrap').isVisible(), false, 'reminder option hidden for the small size');
    assert.ok((await page.locator('.lb-count').innerText()).includes('12 labels on 1 page'));
    await page.fill('.lb-copies', '3'); await page.waitForTimeout(100);
    assert.ok((await page.locator('.lb-count').innerText()).includes('36 labels on 2 pages'), await page.locator('.lb-count').innerText());
    await page.click('.label-dialog .save'); await page.waitForTimeout(200);
    const job2 = await page.evaluate(() => window.__job);
    assert.strictEqual(job2.labels, 36); assert.strictEqual(job2.pages, 2);
    // choices are remembered
    await page.click('button:has-text("Print labels (")'); await page.waitForSelector('.label-dialog');
    assert.strictEqual(await page.inputValue('.lb-size'), '1x2.625'); assert.strictEqual(await page.inputValue('.lb-copies'), '3');
    await page.keyboard.press('Escape');
    assert.deepStrictEqual(errors.filter((e) => !/favicon/i.test(e)), [], 'no console errors');
  } finally { await browser.close(); await srv.stop(); }
});
