'use strict';
// server/app.js - the Reload Log HTTP server as an importable factory.
// createServer(opts) returns { start(), stop(), port, url, store }. Used by server.js (command
// line) and by the desktop app (Electron) so both run exactly the same code.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Store, PHOTO_NAME_RE } = require('./store');
const { SCHEMA_VERSION, wrapExport, normalizeImport } = require('./schema');
const pkg = require('../package.json');

const HOST = '127.0.0.1';
const MAX_BODY = 250 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
// Only these paths are ever served. Source code, the README and package files are not.
const PUBLIC_FILES = new Set(['index.html', 'manifest.json', 'icon.svg', 'service-worker.js']);
const PUBLIC_DIRS = new Set(['css', 'js', 'vendor']);
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const parseJson = (text) => { try { return JSON.parse(text || 'null'); } catch (e) { throw Object.assign(new Error('Body is not valid JSON'), { status: 400 }); } };


function createServer(opts = {}) {
  const PORT = opts.port || 8080;
  const ROOT = opts.root || path.join(__dirname, '..');
  const APP_MODE = !!opts.appMode;
  const IDLE_EXIT_MS = opts.idleMs || 120 * 1000;
  const log = opts.log || (() => {});
  const store = opts.store || new Store(opts.dataDir);
  const maintenance = () => {
    try { store.autoBackupIfDue(); } catch (e) { store.log('auto backup failed: ' + e.message); }
    try { store.gcPhotos(); } catch (e) { store.log('photo cleanup failed: ' + e.message); }
  };
  maintenance();
  const backupTimer = setInterval(maintenance, 3600 * 1000);
  backupTimer.unref();
  let lastPing = 0;
  let idleTimer = null;

  function allowedHost(req) {
    const h = String(req.headers.host || '').toLowerCase();
    return h === `localhost:${PORT}` || h === `127.0.0.1:${PORT}`;
  }
  function allowedOrigin(req) {
    const o = req.headers.origin;
    if (!o) return true;
    return o === `http://localhost:${PORT}` || o === `http://127.0.0.1:${PORT}`;
  }

  async function handleApi(req, res, url) {
    // Guards against other web pages talking to this local server: the request must carry our
    // custom header (a cross-site page cannot add it without a CORS preflight we never allow)
    // and any Origin must be this app's own.
    if (req.headers['x-reload-log'] !== '1' || !allowedOrigin(req)) return send(res, 403, { error: 'Forbidden' });
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent); // after "api"
    const m = req.method;
    const [a, b, c] = parts;

    if (a === 'status' && m === 'GET') {
      const backups = store.listBackups();
      return send(res, 200, { app: 'reload-log', version: pkg.version, schemaVersion: SCHEMA_VERSION, dataDir: store.dir, empty: store.isEmpty(), counts: store.counts(), photos: store.photoStats(), recovery: store.recovery, lastBackup: backups[0] || null, appMode: APP_MODE });
    }
    if (a === 'ping' && m === 'POST') { lastPing = Date.now(); return send(res, 200, { ok: true }); }
    if (a === 'records') {
      if (!b) return send(res, 404, { error: 'Not found' });
      if (m === 'GET' && !c) {
        const field = url.searchParams.get('field');
        return send(res, 200, field ? store.where(b, field, url.searchParams.get('value')) : store.all(b));
      }
      if (m === 'GET') { const r = store.get(b, c); return r ? send(res, 200, r) : send(res, 404, { error: 'Not found' }); }
      if (m === 'PUT' && c) { const rec = parseJson(await readBody(req)); if (!rec || rec.id !== c) return send(res, 400, { error: 'Record id must match the URL' }); store.put(b, rec); return send(res, 200, { ok: true }); }
      if (m === 'DELETE' && c) { store.del(b, c); return send(res, 200, { ok: true }); }
    }
    if (a === 'batch' && m === 'POST') { const body = parseJson(await readBody(req)); return send(res, 200, { ok: true, applied: store.batch(body && body.ops) }); }
    if (a === 'export' && m === 'GET') return send(res, 200, wrapExport(store.exportAll(), pkg.version));
    if (a === 'import' && m === 'POST') {
      const result = normalizeImport(parseJson(await readBody(req)));
      if (!result.ok) return send(res, 400, { ok: false, errors: result.errors, warnings: result.warnings });
      const pre = store.isEmpty() ? null : store.backup('pre-restore'); // always keep what was there
      store.replaceAll(result.data);
      store.log(`import applied (from schema ${result.fromVersion}), pre-import backup: ${pre}`);
      return send(res, 200, { ok: true, counts: store.counts(), warnings: result.warnings, preImportBackup: pre });
    }
    if (a === 'backups') {
      if (m === 'GET' && !b) return send(res, 200, store.listBackups());
      if (m === 'POST' && !b) return send(res, 200, { ok: true, name: store.backup('manual') });
      if (m === 'POST' && b === 'restore') { const body = parseJson(await readBody(req)); const r = store.restoreFromBackup(body && body.name); store.log('restored backup ' + body.name); return send(res, 200, { ok: true, ...r }); }
    }
    if (a === 'settings' && b) {
      if (m === 'GET') return send(res, 200, { value: store.getSetting(b) });
      if (m === 'PUT') { const body = parseJson(await readBody(req)); store.setSetting(b, body && body.value); return send(res, 200, { ok: true }); }
    }
    if (a === 'log' && m === 'POST') { const body = parseJson(await readBody(req)); store.log('client: ' + JSON.stringify(body).slice(0, 3000)); return send(res, 200, { ok: true }); }
    if (a === 'diagnostics' && m === 'GET') {
      return send(res, 200, [
        `Reload Log ${pkg.version} (schema ${SCHEMA_VERSION})`, `Node ${process.version} on ${process.platform}`, `Data folder: ${store.dir}`,
        `Counts: ${JSON.stringify(store.counts())}`, `Recovery: ${JSON.stringify(store.recovery)}`, `Backups: ${store.listBackups().length}`, '', '--- recent log ---', store.recentLog(),
      ].join('\n'));
    }
    return send(res, 404, { error: 'Not found' });
  }

  // Target photos: only files named by a content hash, straight from the photos folder.
  function servePhoto(req, res, url) {
    const name = url.pathname.slice('/photos/'.length);
    const file = PHOTO_NAME_RE.test(name) ? store.photoPath(name) : null;
    if (!file) return send(res, 404, 'Not found');
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': Store.photoMime(name), 'Content-Length': data.length, 'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'; sandbox",
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  }

  function serveStatic(req, res, url) {
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Bad request'); }
    if (rel === '/') rel = '/index.html';
    const segs = rel.split('/').filter(Boolean);
    const ok = segs.length === 1 ? PUBLIC_FILES.has(segs[0]) : PUBLIC_DIRS.has(segs[0]);
    const filePath = path.normalize(path.join(ROOT, ...segs));
    if (!ok || !segs.length || !filePath.startsWith(ROOT + path.sep) || segs.some((s) => s === '..')) return send(res, 404, 'Not found');
    fs.readFile(filePath, (err, data) => {
      if (err) {
        return send(res, 404, 'Not found');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache',
        'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      });
      res.end(data);
    });
  }


  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedHost(req)) return send(res, 403, 'Forbidden');
      const url = new URL(req.url || '/', `http://localhost:${PORT}`);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      if (url.pathname.startsWith('/photos/')) return servePhoto(req, res, url);
      return serveStatic(req, res, url);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) store.log(`server error ${req.method} ${req.url}: ${err.stack || err.message}`);
      if (!res.headersSent) send(res, status, { error: status >= 500 ? 'Internal error (see the log in your data folder)' : err.message });
      else res.end();
    }
  });

  function start() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(PORT, HOST, () => {
        server.removeListener('error', reject);
        if (APP_MODE && opts.onIdle) {
          const started = Date.now();
          idleTimer = setInterval(() => {
            const idleFor = Date.now() - (lastPing || started);
            if (idleFor > (lastPing ? IDLE_EXIT_MS : Math.max(IDLE_EXIT_MS, 5 * 60 * 1000))) opts.onIdle();
          }, Math.min(10000, Math.max(200, IDLE_EXIT_MS / 3)));
          idleTimer.unref();
        }
        resolve({ port: PORT, url: `http://localhost:${PORT}` });
      });
    });
  }
  function stop() {
    clearInterval(backupTimer); if (idleTimer) clearInterval(idleTimer);
    return new Promise((resolve) => {
      try { server.closeAllConnections && server.closeAllConnections(); server.close(() => { try { store.close(); } catch (e) { /* ignore */ } resolve(); }); }
      catch (e) { try { store.close(); } catch (e2) { /* ignore */ } resolve(); }
    });
  }
  return { start, stop, store, server, port: PORT, url: `http://localhost:${PORT}` };
}

module.exports = { createServer, HOST };
