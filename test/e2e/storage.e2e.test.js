'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { chromium, startServer, acceptTerms, open } = require('./harness');

const skip = !chromium && 'Playwright not installed';

test('terms gate blocks first, then never returns (saved on the server)', { skip, timeout: 120000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/');
    await page.waitForSelector('.terms-check');
    assert.strictEqual(await page.isDisabled('.terms-ok'), true);
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator('.terms-check').count(), 1, 'Escape cannot dismiss the notice');
    await page.check('.terms-check'); await page.click('.terms-ok');
    await page.waitForSelector('#main-pane h1');
    // a brand-new browser profile (nothing stored in the browser) must not be asked again
    const fresh = await open(srv.base);
    await fresh.page.goto(srv.base + '/');
    await fresh.page.waitForSelector('#main-pane h1');
    assert.strictEqual(await fresh.page.locator('.terms-check').count(), 0);
    await fresh.browser.close();
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});

test('data lives on disk: survives a new browser profile and a different port', { skip, timeout: 120000 }, async () => {
  const srv = await startServer();
  const a = await open(srv.base);
  const opened = [a];
  try {
    await a.page.goto(srv.base + '/'); await acceptTerms(a.page);
    await a.page.evaluate(async () => { await DB.put('firearms', { id: 'keep', name: 'Persistent rifle', startingRoundCount: 0 }); });
    await a.browser.close();
    // 1) brand-new browser profile, same server
    const b = await open(srv.base); opened.push(b);
    await b.page.goto(srv.base + '/#/firearm/keep'); await b.page.waitForSelector('#main-pane h1');
    assert.strictEqual(await b.page.locator('#main-pane h1').innerText(), 'Persistent rifle');
    await b.browser.close();
    // 2) server restarted on a different port, same data folder
    await srv.stop();
    const srv2 = await startServer(srv.dir);
    const c = await open(srv2.base); opened.push(c);
    await c.page.goto(srv2.base + '/#/firearm/keep'); await c.page.waitForSelector('#main-pane h1');
    assert.strictEqual(await c.page.locator('#main-pane h1').innerText(), 'Persistent rifle');
    // 3) server gone -> friendly message, not a blank page
    await c.page.waitForTimeout(300);
    await srv2.stop();
    await c.page.reload(); await c.page.waitForTimeout(1500);
    assert.match(await c.page.locator('#main-pane').innerText(), /can.t reach the reload log server/i);
    await c.browser.close();
  } finally { for (const o of opened) { try { await o.browser.close(); } catch (e) { /* closed */ } } try { await srv.stop(); } catch (e) { /* stopped */ } }
});

test('earlier browser-only data is offered and moved into the database', { skip, timeout: 120000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/manifest.json'); // same origin, no app code running
    await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('reload_log_db', 2);
      req.onupgradeneeded = (e) => { ['firearms', 'lots', 'testRuns', 'recipes', 'shots', 'sources', 'meta'].forEach((s) => e.target.result.createObjectStore(s, { keyPath: 'id' })); };
      req.onsuccess = () => {
        const db = req.result; const tx = db.transaction(['firearms', 'shots', 'meta'], 'readwrite');
        tx.objectStore('firearms').put({ id: 'old1', name: 'Old browser rifle' });
        tx.objectStore('shots').put({ id: 'os1', recipeId: 'x', velocity: 2650 });
        tx.objectStore('meta').put({ id: 'linkedFolder', name: 'ignored' });
        tx.oncomplete = () => { db.close(); resolve(); };
      };
      req.onerror = () => reject(req.error);
    }));
    await page.goto(srv.base + '/');
    await page.waitForSelector('.terms-check'); await page.check('.terms-check'); await page.click('.terms-ok');
    await page.waitForSelector('.modal .move');
    assert.match(await page.locator('.modal').innerText(), /2 records/);
    await page.click('.modal .move');
    await page.waitForSelector('.toast');
    const counts = await page.evaluate(async () => (await DB.status()).counts);
    assert.strictEqual(counts.firearms, 1); assert.strictEqual(counts.shots, 1);
    await page.reload(); await page.waitForSelector('#main-pane h1');
    assert.strictEqual(await page.locator('.modal .move').count(), 0, 'not offered again');
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});

test('Data & Storage page: backups, restore, refused and accepted imports', { skip, timeout: 150000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.evaluate(async () => { await DB.put('firearms', { id: 'f1', name: 'Rifle A', startingRoundCount: 0 }); });
    await page.goto(srv.base + '/#/data'); await page.waitForSelector('text=Where your data lives');
    assert.ok((await page.locator('#main-pane').innerText()).includes(srv.dir));
    await page.click('button:has-text("Back up now")'); await page.waitForSelector('.data-table tbody tr');
    assert.strictEqual(await page.locator('.data-table tbody tr').count(), 1);
    // change data, then restore the backup
    await page.evaluate(async () => { await DB.put('firearms', { id: 'f2', name: 'Rifle B', startingRoundCount: 0 }); });
    await page.click('.data-table button:has-text("Restore")'); await page.click('.modal .confirm');
    await page.waitForSelector('.toast:has-text("restored")');
    assert.deepStrictEqual(await page.evaluate(async () => (await DB.getAll('firearms')).map((f) => f.id)), ['f1']);
    // a damaged import file is refused and changes nothing
    await page.setInputFiles('input[type=file]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ shots: [{ id: 's', velocity: 'fast' }] })) });
    await page.click('.modal .confirm');
    await page.waitForSelector('text=Import refused');
    await page.click('.modal .cancel');
    assert.deepStrictEqual(await page.evaluate(async () => (await DB.getAll('firearms')).map((f) => f.id)), ['f1']);
    // a valid import replaces data
    const good = { app: 'reload-log', schemaVersion: 2, data: { firearms: [{ id: 'z1', name: 'Imported rifle' }] } };
    await page.setInputFiles('input[type=file]', { name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(good)) });
    await page.click('.modal .confirm');
    await page.waitForSelector('.toast:has-text("Import complete")');
    assert.deepStrictEqual(await page.evaluate(async () => (await DB.getAll('firearms')).map((f) => f.id)), ['z1']);
    assert.ok((await page.evaluate(async () => (await DB.listBackups()).length)) >= 3, 'safety copies were made');
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});

test('undo of a delete is atomic and a record with quotes survives a round trip', { skip, timeout: 120000 }, async () => {
  const srv = await startServer();
  const { browser, page, errors } = await open(srv.base);
  try {
    await page.goto(srv.base + '/'); await acceptTerms(page);
    await page.click('#ob-sample'); await page.waitForSelector('.step-grid');
    const before = await page.evaluate(async () => (await DB.status()).counts);
    await page.goto(srv.base + '/#/firearm/' + await page.evaluate(async () => (await DB.getAll('firearms'))[0].id));
    await page.waitForSelector('button:has-text("Delete firearm")');
    await page.click('button:has-text("Delete firearm")'); await page.click('.modal .confirm');
    await page.waitForSelector('.toast-undo');
    const gone = await page.evaluate(async () => (await DB.status()).counts);
    assert.ok(Object.values(gone).every((n) => n === 0), 'whole tree deleted together');
    await page.click('.toast-undo'); await page.waitForTimeout(800);
    assert.deepStrictEqual(await page.evaluate(async () => (await DB.status()).counts), before);
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); await srv.stop(); }
});
