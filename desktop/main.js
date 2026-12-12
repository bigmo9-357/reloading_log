'use strict';
// Reload Log desktop shell. Runs the same local server as `node server.js`, in-process, and
// shows it in a native window. No Node install needed by the user: Electron bundles it.
// Data lives in the same folder as the command-line version (%APPDATA%\ReloadLog on Windows).
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const net = require('net');

const APP_DIR = path.join(__dirname, 'webapp');
const { createServer } = require(path.join(APP_DIR, 'server', 'app.js'));
const pkg = require(path.join(APP_DIR, 'package.json'));

const PREFERRED_PORT = 47615;
const SMOKE = process.argv.includes('--smoke-test');
let win = null;
let srv = null;

function portFree(port) {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.listen(port, '127.0.0.1', () => t.close(() => resolve(true)));
  });
}
async function pickPort() {
  for (let p = PREFERRED_PORT; p < PREFERRED_PORT + 20; p++) if (await portFree(p)) return p;
  throw new Error('No free local port found.');
}

function buildMenu() {
  const t = [
    { label: 'File', submenu: [
      { label: 'Data & Storage', accelerator: 'CmdOrCtrl+,', click: () => win && win.webContents.executeJavaScript("location.hash='#/data'") },
      { label: 'Open data folder', click: () => srv && shell.openPath(srv.store.dir) },
      { type: 'separator' }, { role: 'quit' } ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [{ label: `Reload Log ${pkg.version}`, enabled: false }, { label: 'Keyboard shortcuts', click: () => win && win.webContents.executeJavaScript("typeof showShortcuts==='function'&&showShortcuts()") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

async function boot() {
  const port = await pickPort();
  srv = createServer({ port, root: APP_DIR });
  const { url } = await srv.start();
  buildMenu();
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600, show: false, title: 'Reload Log', backgroundColor: '#ffffff',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  // The window may only show the local app; any other link opens in the user's browser.
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https?:/i.test(u)) shell.openExternal(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url)) { e.preventDefault(); if (/^https?:/i.test(u)) shell.openExternal(u); } });
  win.on('closed', () => { win = null; });
  await win.loadURL(url);
  if (SMOKE) {
    // Headless self-check used by the build: page loaded, first-run notice present, API answers.
    const res = await win.webContents.executeJavaScript(`(async()=>{
      await new Promise(r=>setTimeout(r,1500));
      const st = await (await fetch('/api/status',{headers:{'X-Reload-Log':'1'}})).json();
      return JSON.stringify({chart: typeof window.Chart, terms: !!document.querySelector('.terms-check'), version: st.version, dataDir: st.dataDir});
    })()`);
    console.log('SMOKE ' + res);
    const r = JSON.parse(res);
    app.exit(r.chart === 'function' && r.terms && r.version === pkg.version ? 0 : 1);
  }
}

const gotLock = SMOKE ? true : app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(boot).catch((err) => {
    if (SMOKE) { console.log('SMOKE FAIL ' + err.message); app.exit(2); return; }
    dialog.showErrorBox('Reload Log could not start', String(err && err.message || err));
    app.exit(1);
  });
  app.on('window-all-closed', () => { app.quit(); });
  app.on('before-quit', (e) => {
    if (srv) { const s = srv; srv = null; e.preventDefault(); s.stop().finally(() => app.exit(0)); }
  });
}
