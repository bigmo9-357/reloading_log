'use strict';
// Copies the web app (one level up) into desktop/app so the installer carries exactly what
// `node server.js` serves. Only the allowlisted public files plus server code are copied.
const fs = require('fs'); const path = require('path');
const src = path.join(__dirname, '..'); const dst = path.join(__dirname, 'webapp');
fs.rmSync(dst, { recursive: true, force: true });
const copy = (rel) => fs.cpSync(path.join(src, rel), path.join(dst, rel), { recursive: true });
for (const r of ['index.html', 'manifest.json', 'icon.svg', 'service-worker.js', 'css', 'js', 'vendor', 'server']) copy(r);
for (const f of ['LICENSE', 'LICENSING.md', 'THIRD_PARTY_NOTICES.md', 'TRADEMARK.md']) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dst, f));
// The installer shows this as its license page.
fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true });
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(__dirname, 'build', 'license.txt'));
const p = require(path.join(src, 'package.json'));
fs.writeFileSync(path.join(dst, 'package.json'), JSON.stringify({ name: p.name, version: p.version, private: true }, null, 2));
console.log('staged app', p.version);
