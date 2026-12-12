'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('LICENSE is the PolyForm Noncommercial 1.0.0 text with a Required Notice line', () => {
  const t = read('LICENSE');
  assert.match(t, /^Required Notice: Copyright \(c\) 2026 /);
  assert.ok(t.includes('# PolyForm Noncommercial License 1.0.0'));
  for (const clause of ['## Acceptance', '## Noncommercial Purposes', '## Personal Uses', '## Patent Defense', '## Violations', '## No Liability', '## Definitions', 'the software comes as is']) assert.ok(t.includes(clause), 'has ' + clause);
});

test('package metadata points at the license and versions agree', () => {
  assert.strictEqual(require('../package.json').license, 'SEE LICENSE IN LICENSE');
  assert.strictEqual(require('../desktop/package.json').license, 'SEE LICENSE IN LICENSE');
  assert.strictEqual(require('../package.json').version, require('../desktop/package.json').version);
});

test('third-party notices cover the bundled library and its license file exists', () => {
  assert.ok(/Chart\.js 4\.4\.4/.test(read('THIRD_PARTY_NOTICES.md')));
  assert.ok(fs.existsSync(path.join(root, 'vendor', 'chart.LICENSE.md')));
  assert.ok(/MIT/.test(read('vendor/chart.LICENSE.md')));
});

test('policy files exist and keep the no-recommendations rule', () => {
  for (const f of ['LICENSING.md', 'TRADEMARK.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md']) assert.ok(read(f).length > 200, f);
  assert.ok(/No load recommendations/.test(read('CONTRIBUTING.md')));
  assert.ok(read('CHANGELOG.md').includes('## ' + require('../package.json').version));
});
