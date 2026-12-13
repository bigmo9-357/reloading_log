'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../server/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reload-log-store-'));

test('put / get / all / del and parent queries', () => {
  const s = new Store(tmp());
  s.put('lots', { id: 'l1', firearmId: 'f1', name: 'A', caliber: '.308' });
  s.put('lots', { id: 'l2', firearmId: 'f2', name: 'B', caliber: '.308' });
  s.put('lots', { id: 'l3', firearmId: null, name: 'C' });
  assert.strictEqual(s.get('lots', 'l1').name, 'A');
  assert.strictEqual(s.get('lots', 'nope'), null);
  assert.deepStrictEqual(s.where('lots', 'firearmId', 'f1').map((r) => r.id), ['l1']);
  assert.deepStrictEqual(s.where('lots', 'firearmId', 'null').map((r) => r.id), ['l3']); // unassigned lots
  assert.strictEqual(s.where('lots', 'caliber', '.308').length, 2); // non-indexed field
  s.put('lots', { id: 'l1', firearmId: 'f1', name: 'A2' });
  assert.strictEqual(s.all('lots').length, 3); assert.strictEqual(s.get('lots', 'l1').name, 'A2');
  s.del('lots', 'l1');
  assert.strictEqual(s.get('lots', 'l1'), null);
  s.close();
});

test('rejects unknown stores, bad field names and records without ids', () => {
  const s = new Store(tmp());
  assert.throws(() => s.put('bogus', { id: 'x' }), /Unknown store/);
  assert.throws(() => s.where('lots', "x'); DROP TABLE records;--", '1'), /Bad field/);
  assert.throws(() => s.put('lots', { name: 'no id' }), /id/);
  s.close();
});

test('batch is all-or-nothing', () => {
  const s = new Store(tmp());
  s.put('lots', { id: 'keep', name: 'keep' });
  assert.throws(() => s.batch([
    { op: 'put', store: 'lots', record: { id: 'new1', name: 'n' } },
    { op: 'del', store: 'lots', id: 'keep' },
    { op: 'put', store: 'nonsense', record: { id: 'x' } }, // fails -> everything above must roll back
  ]));
  assert.strictEqual(s.get('lots', 'new1'), null);
  assert.strictEqual(s.get('lots', 'keep').name, 'keep');
  assert.strictEqual(s.batch([{ op: 'put', store: 'lots', record: { id: 'ok', name: 'ok' } }]), 1);
  s.close();
});

test('replaceAll swaps the whole dataset atomically', () => {
  const s = new Store(tmp());
  s.put('firearms', { id: 'old' });
  s.replaceAll({ firearms: [{ id: 'a' }, { id: 'b' }], shots: [{ id: 's', recipeId: 'r', velocity: 1 }] });
  assert.deepStrictEqual(s.all('firearms').map((r) => r.id), ['a', 'b']);
  assert.strictEqual(s.counts().shots, 1);
  s.close();
});

test('backups: create, list, restore (with a safety copy), prune', () => {
  const s = new Store(tmp());
  s.put('firearms', { id: 'f1', name: 'before' });
  const name = s.backup('manual');
  s.put('firearms', { id: 'f1', name: 'after' });
  s.put('firearms', { id: 'f2', name: 'extra' });
  const r = s.restoreFromBackup(name);
  assert.strictEqual(s.get('firearms', 'f1').name, 'before');
  assert.strictEqual(s.get('firearms', 'f2'), null);
  assert.ok(/pre-restore/.test(r.preRestoreBackup));
  // the safety copy still holds the state we just replaced
  s.restoreFromBackup(r.preRestoreBackup);
  assert.strictEqual(s.get('firearms', 'f1').name, 'after');
  assert.throws(() => s.restoreFromBackup('../../etc/passwd'), /Bad backup name/);
  assert.throws(() => s.restoreFromBackup('missing.sqlite'), /not found/);
  s.close();
});

test('auto backup happens once per day and only when there is data', () => {
  const s = new Store(tmp());
  assert.strictEqual(s.autoBackupIfDue(), null);
  s.put('firearms', { id: 'f' });
  assert.ok(s.autoBackupIfDue());
  assert.strictEqual(s.autoBackupIfDue(), null);
  s.close();
});

test('a damaged database file is replaced from the newest backup', () => {
  const dir = tmp();
  let s = new Store(dir);
  s.put('firearms', { id: 'f1', name: 'precious' });
  s.backup('auto');
  s.close();
  fs.writeFileSync(path.join(dir, 'reload-log.sqlite'), Buffer.from('this is not a sqlite database at all'.repeat(200)));
  for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(path.join(dir, 'reload-log.sqlite' + ext)); } catch (e) { /* none */ } }
  s = new Store(dir);
  assert.ok(s.recovery, 'recovery recorded'); assert.ok(s.recovery.restoredFrom);
  assert.strictEqual(s.get('firearms', 'f1').name, 'precious');
  assert.ok(fs.existsSync(s.recovery.corruptCopy), 'damaged file kept for inspection');
  s.close();
});

test('data survives closing and reopening', () => {
  const dir = tmp();
  let s = new Store(dir);
  s.put('shots', { id: 's1', recipeId: 'r', velocity: 2650 });
  s.setSetting('termsAccepted', '1');
  s.close();
  s = new Store(dir);
  assert.strictEqual(s.get('shots', 's1').velocity, 2650); assert.strictEqual(s.getSetting('termsAccepted'), '1');
  s.close();
});

// A tiny but valid image of each kind (only the signature bytes matter to the store).
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 3)]);
const dataUrl = (buf, mime = 'image/jpeg') => `data:${mime};base64,${buf.toString('base64')}`;
const photoFiles = (dir) => fs.readdirSync(path.join(dir, 'photos')).filter((n) => !n.endsWith('.tmp'));

test('photos: a data URL becomes a file, the record keeps only its name, reads return a /photos/ link', () => {
  const dir = tmp(); const s = new Store(dir);
  s.put('recipes', { id: 'r', testRunId: 't', photo: { imageDataUrl: dataUrl(JPEG), knownDist: 2, unit: 'in', calibPoints: [{ x: 1, y: 2 }] } });
  const files = photoFiles(dir);
  assert.strictEqual(files.length, 1); assert.match(files[0], /^[a-f0-9]{64}\.jpg$/);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, 'photos', files[0])), JPEG);
  const raw = JSON.parse(s.db.prepare("SELECT data FROM records WHERE id='r'").get().data);
  assert.strictEqual(raw.photo.imageDataUrl, undefined, 'database holds no picture bytes'); assert.strictEqual(raw.photo.imageFile, files[0]);
  const got = s.get('recipes', 'r');
  assert.strictEqual(got.photo.imageDataUrl, '/photos/' + files[0]); assert.strictEqual(got.photo.imageFile, undefined);
  assert.strictEqual(got.photo.knownDist, 2); assert.deepStrictEqual(got.photo.calibPoints, [{ x: 1, y: 2 }]);
  s.close();
});

test('photos: saving the /photos/ link back keeps the same file; identical pictures share one file', () => {
  const dir = tmp(); const s = new Store(dir);
  s.put('recipes', { id: 'a', testRunId: 't', photo: { imageDataUrl: dataUrl(PNG, 'image/png') } });
  s.put('recipes', { id: 'b', testRunId: 't', photo: { imageDataUrl: dataUrl(PNG, 'image/png') } });
  assert.strictEqual(photoFiles(dir).length, 1, 'deduplicated');
  s.put('recipes', s.get('recipes', 'a')); // what the page does when it saves an edited step
  assert.strictEqual(photoFiles(dir).length, 1);
  assert.strictEqual(s.get('recipes', 'a').photo.imageDataUrl, s.get('recipes', 'b').photo.imageDataUrl);
  s.put('testRuns', { id: 'run', lotId: 'l', sharedPhoto: { imageDataUrl: dataUrl(JPEG), calibPoints: [] } });
  assert.match(s.get('testRuns', 'run').sharedPhoto.imageDataUrl, /^\/photos\/[a-f0-9]{64}\.jpg$/);
  s.close();
});

test('photos: non-images, wrong types and oversize pictures are refused', () => {
  const s = new Store(tmp());
  const put = (url) => s.put('recipes', { id: 'x', testRunId: 't', photo: { imageDataUrl: url } });
  assert.throws(() => put(dataUrl(Buffer.from('<svg onload=alert(1)>'), 'image/png')), /not a JPEG, PNG, WebP or GIF/);
  assert.throws(() => put('data:text/html;base64,PGI+'), /Unsupported image/);
  assert.throws(() => put('https://example.com/a.jpg'), /Unsupported image/);
  assert.throws(() => put(dataUrl(Buffer.concat([JPEG, Buffer.alloc(26 * 1024 * 1024)]))), /too large/);
  assert.strictEqual(s.get('recipes', 'x'), null);
  s.close();
});

test('photos: export embeds the pictures and import restores them as files', () => {
  const d1 = tmp(); const a = new Store(d1);
  a.put('recipes', { id: 'r', testRunId: 't', photo: { imageDataUrl: dataUrl(JPEG) } });
  const exp = a.exportAll();
  assert.strictEqual(exp.recipes[0].photo.imageDataUrl, dataUrl(JPEG), 'export is self-contained');
  a.close();
  const d2 = tmp(); const b = new Store(d2);
  b.replaceAll(exp);
  assert.strictEqual(photoFiles(d2).length, 1);
  assert.strictEqual(b.exportAll().recipes[0].photo.imageDataUrl, dataUrl(JPEG));
  b.close();
});

test('photos: a backup restores with its pictures, and cleanup never removes a picture a backup needs', () => {
  const dir = tmp(); const s = new Store(dir);
  s.put('recipes', { id: 'r', testRunId: 't', photo: { imageDataUrl: dataUrl(JPEG) } });
  const name = s.backup('manual');
  s.del('recipes', 'r');
  const old = Date.now() / 1000 - 30 * 24 * 3600;
  for (const f of photoFiles(dir)) fs.utimesSync(path.join(dir, 'photos', f), old, old);
  assert.strictEqual(s.gcPhotos().removed, 0, 'still referenced by the backup');
  s.restoreFromBackup(name);
  assert.match(s.get('recipes', 'r').photo.imageDataUrl, /^\/photos\//);
  s.del('recipes', 'r');
  for (const b of s.listBackups()) fs.unlinkSync(path.join(dir, 'backups', b.name));
  assert.strictEqual(s.gcPhotos().removed, 1, 'nothing refers to it any more');
  assert.strictEqual(photoFiles(dir).length, 0);
  s.close();
});

test('photos: cleanup spares recent files and gives up when a backup is unreadable', () => {
  const dir = tmp(); const s = new Store(dir);
  s.put('recipes', { id: 'r', testRunId: 't', photo: { imageDataUrl: dataUrl(JPEG) } });
  s.del('recipes', 'r');
  assert.strictEqual(s.gcPhotos().removed, 0, 'too new to remove');
  fs.writeFileSync(path.join(dir, 'backups', 'reload-log-20200101-000000-manual.sqlite'), 'not a database');
  const old = Date.now() / 1000 - 30 * 24 * 3600;
  for (const f of photoFiles(dir)) fs.utimesSync(path.join(dir, 'photos', f), old, old);
  const r = s.gcPhotos();
  assert.strictEqual(r.removed, 0); assert.ok(r.skipped);
  assert.strictEqual(photoFiles(dir).length, 1);
  s.close();
});

test('photos: a database from an older version has its embedded pictures moved out, with a safety backup', () => {
  const dir = tmp(); let s = new Store(dir);
  // Simulate the old layout: picture bytes inside the record, migration not yet done.
  s.db.prepare("INSERT INTO records (store,id,parent,data,updated_at) VALUES ('recipes','old','t',?,1)")
    .run(JSON.stringify({ id: 'old', testRunId: 't', photo: { imageDataUrl: dataUrl(JPEG), unit: 'mm' } }));
  s.db.prepare("DELETE FROM settings WHERE key='photosMigrated'").run();
  s.close();
  s = new Store(dir);
  assert.strictEqual(photoFiles(dir).length, 1);
  assert.match(s.get('recipes', 'old').photo.imageDataUrl, /^\/photos\//); assert.strictEqual(s.get('recipes', 'old').photo.unit, 'mm');
  assert.ok(s.listBackups().some((b) => /-pre-photos\.sqlite$/.test(b.name)), 'safety backup made first');
  assert.strictEqual(s.getSetting('photosMigrated'), '1');
  s.close();
});
