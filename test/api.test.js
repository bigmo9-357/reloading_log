'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const os = require('os');
const net = require('net');
const { startServer } = require('./e2e/harness');

const H = { 'X-Reload-Log': '1', 'Content-Type': 'application/json' };
const call = (srv, method, path, body, headers = H) => fetch(srv.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

function rawRequest(port, headers, path = '/api/status') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
}

test('API: security guards', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  assert.strictEqual((await fetch(srv.base + '/api/status')).status, 403, 'no custom header -> refused');
  assert.strictEqual((await call(srv, 'GET', '/api/status', undefined, { ...H, Origin: 'http://evil.example' })).status, 403, 'foreign origin refused');
  assert.strictEqual((await call(srv, 'GET', '/api/status', undefined, { ...H, Origin: srv.base })).status, 200, 'own origin allowed');
  assert.strictEqual(await rawRequest(srv.port, { Host: 'evil.example', 'X-Reload-Log': '1' }), 403, 'spoofed Host refused (DNS rebinding)');
  assert.strictEqual(await rawRequest(srv.port, { Host: `localhost:${srv.port}`, 'X-Reload-Log': '1' }), 200);
});

test('API: only app files are served, with security headers', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const home = await fetch(srv.base + '/');
  assert.strictEqual(home.status, 200);
  const csp = home.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/); assert.doesNotMatch(csp, /unsafe-eval/); assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.strictEqual(home.headers.get('x-content-type-options'), 'nosniff');
  for (const p of ['/server.js', '/package.json', '/README.md', '/LICENSE', '/LICENSING.md', '/CONTRIBUTING.md', '/SECURITY.md', '/server/store.js', '/test/api.test.js', '/%2e%2e/server.js', '/js/../server.js', '/..%2fserver.js']) {
    const r = await fetch(srv.base + p);
    assert.ok([400, 403, 404].includes(r.status) || (await r.text()).includes('<!DOCTYPE') === false, `${p} must not be served (got ${r.status})`);
    assert.notStrictEqual(r.status, 200, `${p} must not return 200`);
  }
  assert.strictEqual((await fetch(srv.base + '/js/app.js')).status, 200);
  const stub = await fetch(srv.base + '/vendor/chart.umd.min.js');
  assert.strictEqual(stub.status, 200); assert.match(stub.headers.get('content-type'), /javascript/);
});

test('API: listens on loopback only', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const external = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!external) return t.skip('no non-loopback interface on this machine');
  const reachable = await new Promise((res) => { const s = net.connect({ host: external.address, port: srv.port, timeout: 1500 }, () => { s.destroy(); res(true); }); s.on('error', () => res(false)); s.on('timeout', () => { s.destroy(); res(false); }); });
  assert.strictEqual(reachable, false, 'server must not accept connections on ' + external.address);
});

test('API: records, validation and transactions', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  assert.strictEqual((await call(srv, 'PUT', '/api/records/lots/a', { id: 'b' })).status, 400, 'id must match URL');
  assert.strictEqual((await call(srv, 'PUT', '/api/records/bogus/a', { id: 'a' })).status, 400, 'unknown store');
  assert.strictEqual((await call(srv, 'PUT', '/api/records/lots/a', { id: 'a', firearmId: 'f', name: 'A' })).status, 200);
  assert.strictEqual((await (await call(srv, 'GET', '/api/records/lots?field=firearmId&value=f')).json()).length, 1);
  assert.strictEqual((await call(srv, 'GET', '/api/records/lots/zzz')).status, 404);
  const bad = await call(srv, 'POST', '/api/batch', { ops: [{ op: 'del', store: 'lots', id: 'a' }, { op: 'put', store: 'nope', record: { id: 'x' } }] });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual((await call(srv, 'GET', '/api/records/lots/a')).status, 200, 'failed batch changed nothing');
  const notJson = await fetch(srv.base + '/api/batch', { method: 'POST', headers: H, body: '{broken' });
  assert.strictEqual(notJson.status, 400);
});

test('API: import validates first, keeps a safety copy, and round-trips', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  await call(srv, 'PUT', '/api/records/firearms/f1', { id: 'f1', name: 'Original' });
  const refused = await call(srv, 'POST', '/api/import', { shots: [{ id: 's', velocity: 'fast' }] });
  assert.strictEqual(refused.status, 400); assert.ok((await refused.json()).errors.length);
  assert.strictEqual((await (await call(srv, 'GET', '/api/records/firearms')).json()).length, 1, 'refused import changed nothing');
  const exported = await (await call(srv, 'GET', '/api/export')).json();
  assert.strictEqual(exported.app, 'reload-log'); assert.strictEqual(exported.data.firearms[0].name, 'Original');
  exported.data.firearms = [{ id: 'f9', name: 'Imported' }];
  const ok = await call(srv, 'POST', '/api/import', exported);
  assert.strictEqual(ok.status, 200);
  const body = await ok.json();
  assert.ok(body.preImportBackup, 'previous data backed up first');
  assert.deepStrictEqual((await (await call(srv, 'GET', '/api/records/firearms')).json()).map((f) => f.id), ['f9']);
  const backups = await (await call(srv, 'GET', '/api/backups')).json();
  assert.ok(backups.some((b) => b.name === body.preImportBackup));
  const restored = await call(srv, 'POST', '/api/backups/restore', { name: body.preImportBackup });
  assert.strictEqual(restored.status, 200);
  assert.deepStrictEqual((await (await call(srv, 'GET', '/api/records/firearms')).json()).map((f) => f.id), ['f1']);
  assert.strictEqual((await call(srv, 'POST', '/api/backups/restore', { name: '../x.sqlite' })).status, 400);
});

test('API: data persists across a server restart on a different port', async () => {
  const a = await startServer();
  await call(a, 'PUT', '/api/records/shots/s1', { id: 's1', recipeId: 'r', velocity: 2711 });
  await call(a, 'PUT', '/api/settings/termsAccepted', { value: '1' });
  await a.stop();
  const b = await startServer(a.dir);
  try {
    assert.strictEqual((await (await call(b, 'GET', '/api/records/shots/s1')).json()).velocity, 2711);
    assert.strictEqual((await (await call(b, 'GET', '/api/settings/termsAccepted')).json()).value, '1');
    assert.notStrictEqual(a.port, b.port);
  } finally { await b.stop(); }
});

test('API: server rejects oversized or malformed requests without crashing', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  assert.strictEqual((await call(srv, 'POST', '/api/import', [1, 2, 3])).status, 400);
  assert.strictEqual((await call(srv, 'PUT', '/api/records/lots/x', null)).status, 400);
  assert.strictEqual((await call(srv, 'GET', '/api/nothing')).status, 404);
  assert.strictEqual((await call(srv, 'GET', '/api/status')).status, 200, 'still alive');
});

test('app mode: server shuts itself down after the window stops pinging', async () => {
  const { spawn } = require('child_process');
  const fs = require('fs'), path = require('path');
  const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reload-log-idle-'));
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js'), '--app'], { env: { ...process.env, PORT: String(port), NO_OPEN: '1', RELOAD_LOG_DATA: dir, RELOAD_LOG_IDLE_MS: '1500' }, stdio: 'ignore' });
  const exited = new Promise((res) => proc.on('exit', (code) => res(code)));
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/api/ping`, { method: 'POST', headers: { 'X-Reload-Log': '1' } })).ok) break; } catch (e) { /* wait */ } await new Promise((r) => setTimeout(r, 100)); }
  const stillUp = await fetch(`http://localhost:${port}/api/status`, { headers: { 'X-Reload-Log': '1' } }).then((r) => r.ok);
  assert.ok(stillUp, 'alive right after a ping');
  const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('timeout'), 8000))]);
  if (code === 'timeout') proc.kill();
  assert.strictEqual(code, 0, 'exited cleanly once pings stopped');
});

test('API: target photos are saved as files and served only by their hash name', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 9)]);
  const url = 'data:image/jpeg;base64,' + jpeg.toString('base64');
  assert.strictEqual((await call(srv, 'PUT', '/api/records/recipes/r1', { id: 'r1', testRunId: 't', photo: { imageDataUrl: url } })).status, 200);
  const rec = await (await call(srv, 'GET', '/api/records/recipes/r1')).json();
  assert.match(rec.photo.imageDataUrl, /^\/photos\/[a-f0-9]{64}\.jpg$/);
  const img = await fetch(srv.base + rec.photo.imageDataUrl); // an <img> tag sends no custom header
  assert.strictEqual(img.status, 200); assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
  assert.strictEqual(img.headers.get('x-content-type-options'), 'nosniff');
  assert.deepStrictEqual(Buffer.from(await img.arrayBuffer()), jpeg);
  for (const p of ['/photos/', '/photos/x.jpg', '/photos/../reload-log.sqlite', '/photos/%2e%2e%2freload-log.sqlite', '/photos/' + 'a'.repeat(64) + '.jpg']) {
    assert.strictEqual((await fetch(srv.base + p)).status, 404, p);
  }
  assert.strictEqual(await rawRequest(srv.port, { Host: 'evil.example' }, rec.photo.imageDataUrl), 403, 'spoofed Host refused for photos too');
  const bad = await call(srv, 'PUT', '/api/records/recipes/r2', { id: 'r2', testRunId: 't', photo: { imageDataUrl: 'data:image/png;base64,' + Buffer.from('<svg>').toString('base64') } });
  assert.strictEqual(bad.status, 400);
  const exp = await (await call(srv, 'GET', '/api/export')).json();
  assert.strictEqual(exp.data.recipes[0].photo.imageDataUrl, url, 'export embeds the picture');
});
