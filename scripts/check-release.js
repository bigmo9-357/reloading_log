'use strict';
// Fails if the legal/contact files still hold [YOUR ...] placeholders, or if versions disagree.
// Run before a release: node scripts/check-release.js
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const files = ['LICENSE', 'LICENSING.md', 'TRADEMARK.md', 'CONTRIBUTING.md', 'SECURITY.md'];
const problems = [];
for (const f of files) {
  const text = fs.readFileSync(path.join(root, f), 'utf8');
  const hits = text.match(/\[YOUR [^\]]+\]/g);
  if (hits) problems.push(`${f}: fill in ${[...new Set(hits)].join(', ')}`);
}
const v1 = require(path.join(root, 'package.json')).version;
const v2 = require(path.join(root, 'desktop', 'package.json')).version;
if (v1 !== v2) problems.push(`version mismatch: package.json ${v1}, desktop/package.json ${v2}`);
if (!fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').includes('## ' + v1)) problems.push(`CHANGELOG.md has no entry for ${v1}`);
if (problems.length) { console.error('Release check failed:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('Release check passed for version ' + v1);
