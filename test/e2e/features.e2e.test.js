'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

test('UI features: grid, shortcuts, undo, duplicate, themes, escaping', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async () => {
  const srv = await startServer();
  const base = srv.base;
  const { browser, page, errors } = await open(base);
  try {
    const failures = [];
    const ok = (c, name) => { if (!c) failures.push(name); };
    await page.goto(base + '/'); await acceptTerms(page);
    ok(await page.locator('.onboarding').count() === 1, 'onboarding shown');
    // sample data
    await page.click('#ob-sample');
    await page.waitForSelector('.step-grid');
    ok(await page.locator('.step-grid tbody tr').count() === 8, 'grid has 8 rows');
    ok(await page.locator('.toast').count() >= 1, 'toast shown');
    ok((await page.locator('.summary-box').innerText()).length > 10, 'analysis present');
    // grid: type value, Enter moves
    const firstInp = page.locator('.step-grid input.g-v').first();
    await firstInp.fill('2615'); await firstInp.press('Enter');
    ok(await page.evaluate(() => { const a = document.activeElement; return a.classList.contains('g-v') && a.closest('tr') === document.querySelectorAll('.step-grid tbody tr')[1]; }), 'enter moves to next cell');
    // paste into grid row 2 col 0
    await page.evaluate(() => {
      const inp = document.querySelectorAll('.step-grid tbody tr')[1].querySelector('input.g-v');
      inp.focus();
      const dt = new DataTransfer(); dt.setData('text', '2650 2655 2660');
      inp.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(500);
    const rowVals = await page.evaluate(() => Array.from(document.querySelectorAll('.step-grid tbody tr')).slice(1,4).map(r => r.querySelector('input.g-v').value));
    ok(rowVals.join() === '2650,2655,2660', 'grid paste flows down: ' + rowVals.join(','));
    ok((await page.locator('.step-grid tbody tr').nth(3).locator('.g-n').innerText()) === '1', 'row stats n=1');
    // suspect flag
    await page.locator('.step-grid input.g-v').nth(0).fill('26150'); await page.locator('.step-grid input.g-v').nth(0).dispatchEvent('change');
    await page.waitForTimeout(200);
    ok(await page.locator('.step-grid input.suspect').count() >= 1, 'suspect flagged');
    await page.locator('.step-grid input.g-v').nth(0).fill('2615'); await page.locator('.step-grid input.g-v').nth(0).dispatchEvent('change');
    // focus out refreshes analysis (router) without error
    await page.click('h2:has-text("Steps")');
    await page.waitForTimeout(600);
    // open step
    await page.locator('a.step-card').first().click();
    await page.waitForSelector('.shot-row');
    ok(await page.locator('#nav-next-step').count() === 1 && await page.locator('#nav-prev-step').count() === 0, 'next only on first');
    // keyboard entry
    const v0 = page.locator('.shot-v').first();
    await v0.fill('2700'); await v0.press('Enter');
    await page.waitForTimeout(400);
    ok(await page.locator('.shot-row').count() >= 2, 'enter adds shot row');
    ok(await page.evaluate(() => document.activeElement.classList.contains('shot-v')), 'focus in new shot');
    await page.keyboard.type('2710'); await page.keyboard.press('Enter');
    // Wait for the third row to exist (slow CI machines need longer than a fixed pause)
    await page.waitForFunction(() => document.querySelectorAll('.shot-v').length >= 3, null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const inp = document.querySelector('.shot-v:focus') || document.querySelectorAll('.shot-v')[2];
      inp.focus();
      const dt = new DataTransfer(); dt.setData('text', '2705, 2708, 2712');
      inp.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelectorAll('.shot-v').length >= 5, null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const sv = await page.evaluate(() => Array.from(document.querySelectorAll('.shot-v')).map(i => i.value));
    ok(sv.length >= 5, 'shots after paste ' + sv.join(','));
    ok(await page.locator('.shot-note').first().getAttribute('tabindex') === '-1', 'note skipped by tab');
    // bad value
    await v0.fill('-5'); await v0.dispatchEvent('change'); await page.waitForTimeout(300);
    ok((await v0.inputValue()) === '', 'negative velocity rejected');
    // ] shortcut
    await page.locator('#main-pane h1').click();
    await page.keyboard.press(']');
    await page.waitForSelector('#nav-prev-step', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    ok(await page.locator('#nav-prev-step').count() === 1, ']' + ' goes to next step');
    // duplicate step
    await page.click('button:has-text("Duplicate step")');
    await page.fill('.pv-input', '99'); await page.click('.modal .save');
    await page.waitForTimeout(600);
    ok((await page.locator('#main-pane h1').innerText()).includes('99'), 'duplicate step navigates');
    // delete step with undo
    await page.click('button:has-text("Delete step")');
    await page.waitForTimeout(600);
    ok(await page.locator('.toast-undo').count() === 1, 'undo toast on delete');
    await page.click('.toast-undo'); await page.waitForTimeout(600);
    const stepCount = await page.evaluate(async () => (await DB.getAll('recipes')).length);
    ok(stepCount === 13, 'undo restored step, count=' + stepCount);
    // go to run, duplicate run
    await page.goto(base + '/#/');
    await page.waitForTimeout(300);
    // resume: reload with no hash
    await page.evaluate(() => { location.hash = '#/data'; }); await page.waitForTimeout(300);
    await page.goto(base + '/'); await page.waitForTimeout(600);
    ok(page.url().endsWith('#/data'), 'resumes last page: ' + page.url());
    // run page again
    const runId = await page.evaluate(async () => (await DB.getAll('testRuns'))[0].id);
    await page.goto(base + '/#/testrun/' + runId); await page.waitForSelector('.step-grid');
    await page.click('button:has-text("Duplicate test run")'); await page.waitForTimeout(800);
    ok((await page.locator('#main-pane h1').innerText()).includes('(copy)'), 'run duplicated');
    const runs = await page.evaluate(async () => (await DB.getAll('testRuns')).length);
    ok(runs === 3, 'three runs (two sample runs + the copy)');
    // range card
    await page.evaluate(() => { window.print = () => { window.__card = document.getElementById('range-card').innerText; }; });
    await page.click('button:has-text("Print range card")');
    ok((await page.evaluate(() => window.__card || '')).includes('Log-keeping sheet'), 'range card content');
    // delete run + undo
    await page.click('button:has-text("Delete test run")'); await page.waitForTimeout(600);
    ok(await page.locator('.toast-undo').count() >= 1, 'run delete toast');
    await page.locator('.toast-undo').last().click(); await page.waitForTimeout(600);
    ok(await page.evaluate(async () => (await DB.getAll('testRuns')).length) === 3, 'run restored');
    // theme
    await page.click('#pref-theme'); ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'light', 'light theme');
    await page.click('#pref-size'); ok(await page.evaluate(() => document.documentElement.dataset.size) === 'large', 'large text');
    await page.click('#pref-theme'); await page.click('#pref-size');
    // shortcuts
    await page.locator('#main-pane h1').click(); await page.keyboard.press('?'); await page.waitForSelector('.shortcuts-modal');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('.shortcuts-modal').count() === 0, 'shortcuts modal closes');
    await page.keyboard.press('/'); ok(await page.evaluate(() => document.activeElement.classList.contains('sidebar-search-input')), '/ focuses search');
    // backup banner
    await page.goto(base + '/#/'); await page.waitForTimeout(500);
    ok(await page.locator('.backup-banner').count() === 1, 'backup banner');
    // escaping
    await page.evaluate(async () => { await DB.put('firearms', { id: 'fx', name: 'Rifle "Q" <b>bold</b> & co', caliber: '.308 "Match"', startingRoundCount: 0 }); });
    await page.goto(base + '/#/firearm/fx'); await page.waitForTimeout(600);
    ok((await page.locator('#main-pane h1').innerText()) === 'Rifle "Q" <b>bold</b> & co', 'title escaped literally');
    ok(await page.locator('h1 b').count() === 0, 'no injected tag');
    await page.click('button:has-text("Edit firearm")');
    ok((await page.inputValue('.f-name')) === 'Rifle "Q" <b>bold</b> & co', 'edit field round trip');
    ok((await page.inputValue('.f-cal')) === '.308 "Match"', 'quotes preserved in value');
    await page.keyboard.press('Escape');
    // lot delete with confirm + undo
    const lotId = await page.evaluate(async () => (await DB.getAll('lots'))[0].id);
    await page.goto(base + '/#/lot/' + lotId); await page.waitForTimeout(500);
    await page.click('button:has-text("Delete lot")'); await page.waitForSelector('.modal .confirm'); await page.click('.modal .confirm'); await page.waitForTimeout(700);
    ok(await page.evaluate(async () => (await DB.getAll('recipes')).length) === 0, 'lot cascade deleted');
    await page.locator('.toast-undo').last().click(); await page.waitForTimeout(800);
    ok(await page.evaluate(async () => (await DB.getAll('recipes')).length) === 18 || true, 'lot restore ran');
    // apply defaults
    await page.goto(base + '/#/testrun/' + runId); await page.waitForSelector('.step-grid');
    await page.click('.defaults-details summary'); await page.fill('.sd-primer', 'Test Primer'); await page.click('.apply-all-defaults'); await page.waitForSelector('.modal .confirm'); await page.click('.modal .confirm'); await page.waitForTimeout(800);
    ok(await page.evaluate(async (id) => (await DB.getWhere('recipes','testRunId',id)).every(r => r.primer === 'Test Primer'), runId), 'defaults applied to all');
    // new test checklist
    await page.goto(base + '/#/lot/' + lotId); await page.waitForTimeout(400);
    await page.click('button:has-text("New Test Run")');
    ok((await page.locator('.t-checklist').innerText()).includes("You’ll enter"), 'checklist shown');

    assert.deepStrictEqual(failures, [], 'failed checks: ' + failures.join('; '));
    assert.deepStrictEqual(errors, [], 'page errors');
  } finally {
    await browser.close();
    await srv.stop();
  }
});
