#!/usr/bin/env node
'use strict';
// server.js - Reload Log local server. Serves the app on localhost only and stores data in
// a SQLite file in your user profile (see "Data & Storage" in the app for the exact path).
// No npm install needed: only Node built-ins (Node 22.13 or newer).
// Used two ways: `node server.js` (options: PORT=9000, RELOAD_LOG_DATA=<folder>, NO_OPEN=1,
// --app for quiet app-window mode) and, inside the desktop app, via createServer().

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
  console.error(`\nReload Log needs Node.js 22.13 or newer (you have ${process.versions.node}).\nInstall the current LTS from https://nodejs.org and run this again.\n`);
  process.exit(1);
}

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { createServer } = require('./server/app');
const pkg = require('./package.json');

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const APP_MODE = process.argv.includes('--app') || process.env.RELOAD_LOG_APP === '1';
const IDLE_EXIT_MS = process.env.RELOAD_LOG_IDLE_MS ? parseInt(process.env.RELOAD_LOG_IDLE_MS, 10) : 120 * 1000;

let app;
try { app = createServer({ port: PORT, appMode: APP_MODE, idleMs: IDLE_EXIT_MS, onIdle: () => { console.log('App window closed; shutting down.'); shutdown(0); } }); } catch (e) {
  console.error('\nCould not open the Reload Log database:\n  ' + e.message + '\n');
  process.exit(1);
}

app.start().then(({ url }) => {
  console.log(`\nReload Log ${pkg.version} is running at ${url}`);
  console.log(`Your data is stored in: ${app.store.dir}`);
  if (app.store.recovery) console.log('NOTE: the database was damaged and was rebuilt from the newest backup. Details are in the app under Data & Storage.');
  console.log(APP_MODE ? 'The server stops by itself shortly after you close the app window.\n' : 'Leave this window open while you use the app. Press Ctrl+C to stop.\n');
  if (!process.env.NO_OPEN) openApp(url);
}).catch((err) => {
  if (err.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is already in use. Reload Log may already be running:\n  http://localhost:${PORT}\nor start on another port:  set PORT=9000 && node server.js\n(Your data is stored on disk, not in the browser, so changing the port does not lose it.)\n`);
  else console.error('\nCould not start the server:', err.message);
  process.exit(1);
});

async function shutdown(code) { try { await app.stop(); } catch (e) { /* ignore */ } process.exit(code); }
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

function openApp(url) {
  const tryChild = (cmd, args, opts = {}) => {
    try { const c = spawn(cmd, args, { stdio: 'ignore', detached: true, ...opts }); c.on('error', () => manual()); c.unref(); return true; } catch (e) { return false; }
  };
  const manual = () => console.log(`Could not open a browser automatically. Open this address yourself:\n  ${url}\n`);
  if (process.platform === 'win32') {
    if (APP_MODE) {
      const env = process.env;
      const candidates = [
        path.join(env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(env.ProgramFiles || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ];
      const exe = candidates.find((p) => p && fs.existsSync(p));
      if (exe) return void tryChild(exe, [`--app=${url}`]);
    }
    return void tryChild('cmd.exe', ['/c', 'start', '""', url], { windowsVerbatimArguments: true });
  }
  if (process.platform === 'darwin') return void tryChild('open', [url]);
  return void tryChild('xdg-open', [url]);
}
