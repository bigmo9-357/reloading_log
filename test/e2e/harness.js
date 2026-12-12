'use strict';
// Shared end-to-end harness: starts a real server on a free port with a fresh temporary
// data folder, and opens a headless browser. Skips cleanly if Playwright is not installed.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* optional */ }

function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
}

async function startServer(dataDir) {
  const port = await freePort();
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'reload-log-e2e-'));
  const proc = spawn(process.execPath, [path.join(__dirname, '..', '..', 'server.js')], { env: { ...process.env, PORT: String(port), NO_OPEN: '1', RELOAD_LOG_DATA: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { 'X-Reload-Log': '1' } }); if (r.ok) break; } catch (e) { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { port, dir, base: `http://localhost:${port}`, proc, output: () => out, stop: () => new Promise((r) => { if (proc.exitCode !== null || proc.signalCode !== null) return r(); proc.once('exit', r); proc.kill(); }) };
}

async function acceptTerms(page) {
  await page.waitForSelector('.terms-check', { timeout: 8000 });
  await page.check('.terms-check');
  await page.click('.terms-ok');
  await page.waitForSelector('#main-pane h1', { timeout: 8000 });
}

async function open(base, opts = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|403|404/.test(m.text())) errors.push('console: ' + m.text()); });
  return { browser, ctx, page, errors };
}

module.exports = { chromium, startServer, acceptTerms, open };
