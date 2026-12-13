'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

const H = { 'X-Reload-Log': '1' };

// Switching to metric changes what is shown and typed, never what is stored.
test('metric units: screens convert, typing converts back, stored data is untouched', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.click('#ob-sample'); await page.waitForTimeout(1500);

    const snap = () => page.evaluate(async () => {
      const g = async (s) => (await (await fetch('/api/records/' + s, { headers: { 'X-Reload-Log': '1' } })).json());
      return JSON.stringify({ r: await g('recipes'), s: await g('shots') });
    });
    const before = await snap();
    const runs = await page.evaluate(async () => (await (await fetch('/api/records/testRuns', { headers: { 'X-Reload-Log': '1' } })).json()));
    const ladder = runs.find((r) => r.testType === 'satterlee');
    const tempRun = runs.find((r) => r.testType === 'tempSensitivity');

    // Settings page: pick the metric preset
    await page.goto(srv.base + '/#/settings'); await page.waitForSelector('.settings-units');
    await page.click('[data-preset="metric"]');
    await page.waitForFunction(() => /m\/s/.test(document.querySelector('.settings-example')?.textContent || ''));
    assert.match(await page.textContent('.settings-example'), /823 m\/s/, '2700 fps shows as 823 m/s');

    // Test run page: labels, table, summary and chart axes are metric
    await page.goto(srv.base + '/#/testrun/' + ladder.id); await page.waitForSelector('.data-table', { timeout: 8000 });
    const text = await page.textContent('#main-pane');
    assert.match(text, /Charge Weight \(g\)/);
    assert.match(text, /m\/s/);
    assert.doesNotMatch(text, /\bfps\b/, 'no fps left on the test run page');
    assert.doesNotMatch(text, /\(gr\)/, 'no (gr) left on the test run page');
    await page.waitForSelector('.chart-panel canvas', { timeout: 8000 });
    const yTitle = await page.evaluate(() => { const c = window.Chart.getChart(document.querySelector('.chart-panel canvas')); return c.options.scales.y.title.text; });
    assert.match(yTitle, /m\/s/, 'chart axis follows the unit');

    // Temperature page uses degrees C
    await page.goto(srv.base + '/#/testrun/' + tempRun.id); await page.waitForSelector('.data-table', { timeout: 8000 });
    const t2 = await page.textContent('#main-pane');
    assert.match(t2, /°C/);
    assert.doesNotMatch(t2, /°F/);

    // Typing a velocity in m/s stores fps
    const rec = (await page.evaluate(async () => (await (await fetch('/api/records/recipes', { headers: { 'X-Reload-Log': '1' } })).json())))[0];
    await page.goto(srv.base + '/#/recipe/' + rec.id); await page.waitForSelector('.shot-v');
    const first = page.locator('.shot-v').first();
    await first.fill('800'); await first.press('Tab'); await page.waitForTimeout(500);
    const stored = await page.evaluate(async (id) => {
      const all = await (await fetch('/api/records/shots', { headers: { 'X-Reload-Log': '1' } })).json();
      return all.filter((s) => s.recipeId === id).sort((a, b) => a.order - b.order)[0].velocity;
    }, rec.id);
    assert.ok(Math.abs(stored - 2624.672) < 0.01, `800 m/s stored as fps (got ${stored})`);

    // Back to US: the number on screen is the stored one again, and nothing else changed
    await page.goto(srv.base + '/#/settings'); await page.waitForSelector('.settings-units');
    await page.click('[data-preset="us"]');
    await page.waitForFunction(() => /2700 fps/.test(document.querySelector('.settings-example')?.textContent || ''));
    const after = await snap();
    const b = JSON.parse(before), a = JSON.parse(after);
    const changed = a.s.filter((s, i) => JSON.stringify(s) !== JSON.stringify(b.s.find((x) => x.id === s.id)));
    assert.strictEqual(changed.length, 1, 'only the one shot the test typed into changed');
    assert.strictEqual(JSON.stringify(a.r), JSON.stringify(b.r), 'steps unchanged by viewing in metric');
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});

// The lot-page velocity chart used to hard-code dark-theme colours (unreadable in the light theme).
test('lot page velocity chart uses the theme colours in the light theme', { skip: !chromium && 'Playwright not installed', timeout: 120000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.click('#ob-sample'); await page.waitForTimeout(1500);
    await page.evaluate(() => { localStorage.setItem('theme', 'light'); });
    await page.reload(); await page.waitForSelector('#main-pane h1');
    const firearm = (await page.evaluate(async () => (await (await fetch('/api/records/firearms', { headers: { 'X-Reload-Log': '1' } })).json())))[0];
    await page.goto(srv.base + '/#/firearm/' + firearm.id);
    await page.waitForSelector('.chart-wrap canvas', { timeout: 8000 });
    const r = await page.evaluate(() => {
      const c = window.Chart.getChart(document.querySelector('.chart-wrap canvas'));
      const want = getComputedStyle(document.documentElement).getPropertyValue('--text-dim').trim();
      return { tick: c.options.scales.y.ticks.color, want, theme: document.documentElement.dataset.theme };
    });
    assert.strictEqual(r.theme, 'light');
    assert.strictEqual(r.tick, r.want, 'axis text uses the theme colour');
    assert.notStrictEqual(r.tick.toLowerCase(), '#c9c4b6', 'not the dark-theme grey');
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});
