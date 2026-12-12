'use strict';
// Regenerates the README / website screenshots from the bundled sample data.
// Needs Playwright (npm install --no-save playwright). Run: node scripts/screenshots.js
const path = require('path');
const { chromium, startServer, acceptTerms } = require('../test/e2e/harness');

const OUT = path.join(__dirname, '..', 'docs', 'screenshots');

(async () => {
  if (!chromium) { console.error('Playwright is not installed.'); process.exit(1); }
  const srv = await startServer();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const shot = async (name, opts = {}) => { await page.waitForTimeout(900); if (opts.scroll) { await page.evaluate(() => document.querySelector('.chart-panel').scrollIntoView({ block: 'center' })); await page.waitForTimeout(250); } delete opts.scroll; await page.evaluate(() => document.querySelectorAll('[class*=toast]').forEach((t) => t.remove())); await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts }); console.log('saved', name); };
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.click('#ob-sample'); await page.waitForTimeout(1500);
    await page.goto(srv.base + '/#/'); await shot('01-home');

    const runs = await page.evaluate(async () => (await fetch('/api/records/testRuns', { headers: { 'X-Reload-Log': '1' } })).json());
    const byType = {}; for (const r of runs) byType[r.testType] = r;
    const runId = (byType.ocw || byType.satterlee || runs[0]).id;
    await page.goto(srv.base + '/#/testrun/' + runId); await page.waitForSelector('.chart-panel canvas'); await shot('02-test-run');
    await page.evaluate(() => document.querySelector('.chart-panel').scrollIntoView({ block: 'center' }));
    await shot('03-chart');
    const tempRun = Object.values(byType).find((r) => /temp/i.test(r.testType));
    if (tempRun) {
      await page.goto(srv.base + '/#/testrun/' + tempRun.id); await page.waitForSelector('.chart-panel canvas');
      const tab = page.locator('.chart-tab[data-view="temp"]'); if (await tab.count()) await tab.click();
      await shot('04-temperature', { scroll: true });
    }
    // A few fictional lots so the inventory and label screens have something to show.
    await page.evaluate(async () => {
      const H = { 'X-Reload-Log': '1', 'Content-Type': 'application/json' };
      const base = { firearmId: null, caliber: '6.5 Creedmoor', loadBullet: 'Sample 140 gr bullet', loadPowder: 'Sample Powder A', loadCharge: 41.5, loadPrimer: 'Sample Primer', loadBrass: 'Sample Brass', loadHeadstamp: 'SB 25', brassFiringCount: 2, loadCoal: 2.81, loadCbto: 2.22, loadOther: 'neck sized, fictional example' };
      const put = (rec) => fetch('/api/records/lots/' + rec.id, { method: 'PUT', headers: H, body: JSON.stringify(rec) });
      await put({ ...base, id: 'demo-1', name: '25-0601-A', dateLoaded: '2026-06-01' });
      await put({ ...base, id: 'demo-2', name: '25-0714-B', dateLoaded: '2026-07-14', loadCharge: 42.0, brassFiringCount: 3, loadOther: 'fictional example' });
    });
    await page.goto(srv.base + '/#/ammo'); await page.waitForSelector('.ammo-filters'); await shot('05-ammo');
    await page.goto(srv.base + '/#/lot/demo-1'); await page.waitForSelector('button:has-text("Print label")');
    await page.click('button:has-text("Print label")'); await page.waitForSelector('.label-dialog .lb-preview'); await shot('06-label');
    await page.click('.label-dialog .cancel');
    // light theme
    await page.click('button:has-text("Theme")'); await page.waitForTimeout(300);
    if (await page.evaluate(() => getComputedStyle(document.body).backgroundColor).then((c) => /^rgb\(2[0-9]{2}/.test(c)) === false) await page.click('button:has-text("Theme")');
    await page.goto(srv.base + '/#/testrun/' + runId); await page.waitForSelector('.chart-panel canvas');
    await page.evaluate(() => document.querySelector('.chart-panel').scrollIntoView({ block: 'center' })); await shot('07-light');
  } finally { await browser.close(); await srv.stop(); }
})().catch((e) => { console.error(e); process.exit(1); });
