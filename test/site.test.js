'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('README and website only reference files that exist', () => {
  const readme = read('README.md');
  const site = read('docs/index.html');
  for (const m of readme.matchAll(/\]\((docs\/[^)#\s]+|[A-Z]+\.md)\)/g)) assert.ok(fs.existsSync(path.join(root, m[1])), 'README links to missing file ' + m[1]);
  for (const m of site.matchAll(/src="(screenshots\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(root, 'docs', m[1])), 'site uses missing image ' + m[1]);
  assert.ok(fs.existsSync(path.join(root, 'docs', '.nojekyll')), 'Pages should skip Jekyll');
});

test('website and README keep the liability wording and never promise recommendations', () => {
  for (const f of ['README.md', 'docs/index.html']) {
    const t = read(f);
    assert.ok(/does not recommend, rank/i.test(t), f + ' states it does not recommend loads');
    assert.ok(/not OSI "open source"/.test(t), f + ' does not call the license open source');
    assert.ok(!/\b(optimal|best load|safe load|recommended load)\b/i.test(t), f + ' avoids advice wording');
  }
});

test('feedback links point at issue templates that exist', () => {
  const site = read('docs/index.html');
  for (const m of site.matchAll(/issues\/new\?template=([a-z_]+\.md)/g)) assert.ok(fs.existsSync(path.join(root, '.github', 'ISSUE_TEMPLATE', m[1])), 'missing template ' + m[1]);
});
