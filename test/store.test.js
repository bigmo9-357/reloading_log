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

test('stores large records (embedded photos)', () => {
  const s = new Store(tmp());
  const big = 'x'.repeat(5 * 1024 * 1024);
  s.put('recipes', { id: 'r', testRunId: 't', photo: { imageDataUrl: big } });
  assert.strictEqual(s.get('recipes', 'r').photo.imageDataUrl.length, big.length);
  s.close();
});
