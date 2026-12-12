'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

// Chart.js ships inside the app (vendor/), so charts must draw with no internet access.
test('charts render from the bundled Chart.js (no CDN)', { skip: !chromium && 'Playwright not installed', timeout: 120000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  const external = [];
  page.on('request', (r) => { if (!r.url().startsWith(srv.base)) external.push(r.url()); });
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    assert.strictEqual(await page.evaluate(() => typeof window.Chart), 'function', 'Chart.js loaded from vendor/');
    await page.click('#ob-sample'); await page.waitForTimeout(1500);
    // Group-photo views need holes marked on photos; build those records directly (same shape the editor saves).
    await page.evaluate(async () => {
      const H = { 'X-Reload-Log': '1', 'Content-Type': 'application/json' };
      const put = (store, rec) => fetch(`/api/records/${store}/${rec.id}`, { method: 'PUT', headers: H, body: JSON.stringify(rec) });
      const lot = (await (await fetch('/api/records/lots', { headers: H })).json())[0];
      for (const [type, name] of [['ocw', 'OCW'], ['seatingDepth', 'SEAT'], ['ladder', 'LADDER']]) {
        const run = { id: 'run-' + type, lotId: lot.id, testType: type, name, defaults: {}, publishedDefaults: {}, sharedPhoto: type === 'ladder' ? { calibPoints: [{ x: 0, y: 0 }, { x: 100, y: 0 }], knownDist: 1, imageDataUrl: '' } : undefined };
        await put('testRuns', run);
        for (let i = 0; i < 4; i++) {
          const x = type === 'seatingDepth' ? 2.2 + i * 0.01 : 40 + i * 0.5;
          const rec = { id: `rec-${type}-${i}`, testRunId: run.id, x, notes: '' };
          rec[type === 'seatingDepth' ? 'cbto' : 'chargeWeight'] = x;
          if (type === 'ladder') rec.sharedPoint = { x: 50 + i * 3, y: 40 + (i % 2) * 5 };
          else rec.photo = { unit: 'in', groupSize: { extremeSpread: 0.5 + i * 0.1, meanRadius: 0.2, shotCount: 3, centroidUnits: { x: 10 + i * 0.1, y: 8 - i * 0.05 }, centroidPx: { x: 1, y: 1 } } };
          await put('recipes', rec);
        }
      }
    });
    await page.goto(srv.base + '/#/'); await page.waitForTimeout(300);
    // open the first test run in the tree and look for a drawn chart canvas
    const runs = await page.evaluate(async () => (await fetch('/api/records/testRuns', { headers: { 'X-Reload-Log': '1' } })).json());
    const links = runs.map((r) => '#/testrun/' + r.id);
    assert.ok(links.length > 0, 'sample data has test runs');
    const seen = {}; let drawnViews = 0;
    for (const href of links) {
      await page.goto(srv.base + '/' + href); await page.waitForTimeout(900);
      const tabInfo = await page.$$eval('.chart-tab', (ts) => ts.map((t) => ({ v: t.dataset.view, off: t.disabled })));
      if (!tabInfo.length) continue;
      for (const t of tabInfo.filter((x) => !x.off)) {
        await page.click(`.chart-tab[data-view="${t.v}"]`); await page.waitForTimeout(250);
        const r = await page.evaluate(() => {
          const c = document.querySelector('.chart-panel canvas');
          return { drawn: !!(c && window.Chart.getChart(c)), err: (document.querySelector('.chart-panel .chart-wrap')?.textContent || '').trim(), cap: document.querySelector('.chart-caption')?.textContent || '' };
        });
        assert.ok(r.drawn, `${href} view ${t.v} drew a chart (${r.err})`);
        assert.ok(r.cap.length > 40, 'caption present');
        seen[t.v] = (seen[t.v] || 0) + 1; drawnViews++;
      }
      // step selector + spread toggle exist where expected
      if (tabInfo.some((x) => x.v === 'shotString' && !x.off)) {
        await page.click('.chart-tab[data-view="shotString"]');
        const n = await page.locator('.chart-step-select option').count();
        if (n > 1) { await page.selectOption('.chart-step-select', { index: 1 }); await page.waitForTimeout(200); assert.ok(await page.evaluate(() => !!window.Chart.getChart(document.querySelector('.chart-panel canvas'))), 'redrawn after step change'); }
      }
      if (tabInfo.some((x) => x.v === 'velStep' && !x.off)) {
        await page.click('.chart-tab[data-view="velStep"]'); await page.click('button[data-spread="es"]'); await page.waitForTimeout(200);
        assert.ok(await page.evaluate(() => !!window.Chart.getChart(document.querySelector('.chart-panel canvas'))), 'redrawn after spread toggle');
      }
    }
    assert.ok(drawnViews >= 5, 'several chart views drew: ' + JSON.stringify(seen));
    for (const need of ['velStep', 'velDelta', 'shotString', 'runningES', 'groupVsX', 'poi', 'sharedY', 'temp']) assert.ok(seen[need], 'sample data exercises ' + need);
    // tab choice is remembered per test type; keyboard arrows move between tabs
    const runPage = links[0];
    await page.goto(srv.base + '/' + runPage); await page.waitForTimeout(800);
    const first = await page.$$eval('.chart-tab:not(:disabled)', (ts) => ts.map((t) => t.dataset.view));
    if (first.length > 1) {
      await page.focus('.chart-tab[aria-selected="true"]'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
      const sel = await page.$eval('.chart-tab[aria-selected="true"]', (t) => t.dataset.view);
      await page.goto(srv.base + '/' + runPage); await page.waitForTimeout(800);
      assert.strictEqual(await page.$eval('.chart-tab[aria-selected="true"]', (t) => t.dataset.view), sel, 'selection remembered after reload');
    }
    assert.deepStrictEqual(external, [], 'no requests left localhost');
    assert.deepStrictEqual(errors.filter((e) => !/favicon/i.test(e)), [], 'no console errors');
  } finally { await browser.close(); await srv.stop(); }
});
