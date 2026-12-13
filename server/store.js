'use strict';
// store.js - the SQLite database: records, transactions, backups, integrity check and
// recovery. Uses Node's built-in node:sqlite, so there is nothing to install.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SCHEMA_VERSION, STORES, PARENT_FIELD } = require('./schema');

// Node prints an "experimental" notice for node:sqlite; hide just that one line.
const _emit = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String(w && w.message ? w.message : w).includes('SQLite')) return;
  return _emit.call(process, w, ...rest);
};
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { DatabaseSync = null; }

function defaultDataDir() {
  if (process.env.RELOAD_LOG_DATA) return path.resolve(process.env.RELOAD_LOG_DATA);
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'ReloadLog');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'ReloadLog');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'reload-log');
}

// Target photos are saved as image files, one per distinct picture, named by a hash of their
// contents. The record keeps only the file name. These are the fields that can hold a photo.
const PHOTO_KEYS = { recipes: ['photo'], testRuns: ['sharedPhoto'] };
const PHOTO_NAME_RE = /^[a-f0-9]{64}\.(jpg|png|webp|gif)$/;
const DATA_URL_RE = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/;
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const PHOTO_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 6 && buf.slice(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}
const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,60}$/;
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '').replace('T', '-').replace('Z', '');

class Store {
  constructor(dir) {
    if (!DatabaseSync) throw new Error('This version of Node.js has no built-in SQLite. Install Node.js 22.13 or newer (LTS) from https://nodejs.org');
    this.dir = dir || defaultDataDir();
    this.backupDir = path.join(this.dir, 'backups');
    this.photoDir = path.join(this.dir, 'photos');
    this.logDir = path.join(this.dir, 'logs');
    fs.mkdirSync(this.backupDir, { recursive: true });
    fs.mkdirSync(this.photoDir, { recursive: true });
    fs.mkdirSync(this.logDir, { recursive: true });
    this.file = path.join(this.dir, 'reload-log.sqlite');
    this.recovery = null; // set when the database had to be rebuilt from a backup
    this._open();
  }

  _open() {
    let ok = true;
    if (fs.existsSync(this.file)) {
      let probe = null;
      try {
        probe = new DatabaseSync(this.file);
        const res = probe.prepare('PRAGMA integrity_check').get();
        ok = res && Object.values(res)[0] === 'ok';
      } catch (e) { ok = false; }
      // Always release the file. On Windows an open handle blocks renaming a damaged file,
      // which would stop it being set aside before the backup is restored.
      try { if (probe) probe.close(); } catch (e) { /* ignore */ }
    }
    if (!ok) this._recoverFromCorruption();
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS records (
        store TEXT NOT NULL, id TEXT NOT NULL, parent TEXT, data TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (store, id)
      );
      CREATE INDEX IF NOT EXISTS idx_records_parent ON records (store, parent);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    this._migratePhotos();
  }

  // ----- target photos (files on disk) -----
  _savePhoto(buf) {
    if (buf.length > MAX_PHOTO_BYTES) throw badRequest('That photo is too large (the limit is 25 MB).');
    const ext = sniffImage(buf);
    if (!ext) throw badRequest('That file is not a JPEG, PNG, WebP or GIF image.');
    const name = crypto.createHash('sha256').update(buf).digest('hex') + '.' + ext;
    const dest = path.join(this.photoDir, name);
    if (!fs.existsSync(dest)) {
      const tmp = path.join(this.photoDir, `${name}.${process.pid}.${Date.now()}.tmp`);
      fs.writeFileSync(tmp, buf);
      try { fs.renameSync(tmp, dest); } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) { /* ignore */ } if (!fs.existsSync(dest)) throw e; }
    }
    return name;
  }
  photoPath(name) { return PHOTO_NAME_RE.test(name) ? path.join(this.photoDir, name) : null; }
  static photoMime(name) { return PHOTO_MIME[name.split('.').pop()] || 'application/octet-stream'; }

  // Before saving: turn an embedded picture (data URL) into a file and keep only its name.
  _externalize(store, rec) {
    const keys = PHOTO_KEYS[store];
    if (!keys) return rec;
    let out = rec;
    for (const key of keys) {
      const p = rec[key];
      if (!p || typeof p !== 'object') continue;
      const q = { ...p };
      const src = q.imageDataUrl;
      if (typeof src === 'string' && src) {
        const dm = DATA_URL_RE.exec(src);
        const um = /^\/photos\/([a-f0-9]{64}\.(?:jpg|png|webp|gif))$/.exec(src);
        if (dm) q.imageFile = this._savePhoto(Buffer.from(dm[2].replace(/\s/g, ''), 'base64'));
        else if (um) q.imageFile = um[1];
        else if (src.startsWith('data:')) throw badRequest('Unsupported image data (use JPEG, PNG, WebP or GIF).');
        else throw badRequest('Unsupported image reference.');
        delete q.imageDataUrl;
      } else if (q.imageFile !== undefined && !(typeof q.imageFile === 'string' && PHOTO_NAME_RE.test(q.imageFile))) {
        delete q.imageFile;
      }
      if (out === rec) out = { ...rec };
      out[key] = q;
    }
    return out;
  }
  // After loading: point the page at the file (or, for exports, embed the picture so the file is self-contained).
  _hydrate(store, rec, embed = false) {
    const keys = PHOTO_KEYS[store];
    if (!keys) return rec;
    let out = rec;
    for (const key of keys) {
      const p = rec[key];
      if (!p || typeof p !== 'object' || typeof p.imageFile !== 'string') continue;
      const q = { ...p };
      const name = q.imageFile;
      delete q.imageFile;
      if (embed) {
        try { q.imageDataUrl = `data:${Store.photoMime(name)};base64,${fs.readFileSync(path.join(this.photoDir, name)).toString('base64')}`; }
        catch (e) { q.imageMissing = true; }
      } else q.imageDataUrl = '/photos/' + name;
      if (out === rec) out = { ...rec };
      out[key] = q;
    }
    return out;
  }
  // One-time move of pictures that older versions stored inside the database.
  _migratePhotos() {
    if (this.getSetting('photosMigrated') === '1') return;
    const rows = this.db.prepare(`SELECT store, id, data FROM records WHERE store IN ('recipes','testRuns') AND data LIKE '%"imageDataUrl":"data:%'`).all();
    if (rows.length) {
      this.backup('pre-photos'); // a safety copy of the database exactly as it was
      this.tx(() => {
        for (const r of rows) {
          const rec = this._externalize(r.store, JSON.parse(r.data));
          this.db.prepare('UPDATE records SET data=? WHERE store=? AND id=?').run(JSON.stringify(rec), r.store, r.id);
        }
      });
      this.log(`moved ${rows.length} record(s) with pictures out of the database into the photos folder`);
      try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); this.db.exec('VACUUM'); } catch (e) { /* ignore: only reclaims space */ }
    }
    this.setSetting('photosMigrated', '1');
  }
  // Removes picture files that no record and no backup refers to (and old unfinished writes).
  // Backups are checked too, so restoring one always finds its pictures. Gives up if any backup cannot be read.
  gcPhotos(minAgeMs = 7 * 24 * 3600 * 1000) {
    const used = new Set();
    const collect = (db) => {
      for (const r of db.prepare(`SELECT data FROM records WHERE store IN ('recipes','testRuns') AND data LIKE '%"imageFile"%'`).all()) {
        const rec = JSON.parse(r.data);
        for (const k of ['photo', 'sharedPhoto']) if (rec[k] && typeof rec[k].imageFile === 'string') used.add(rec[k].imageFile);
      }
    };
    collect(this.db);
    for (const b of this.listBackups()) {
      let src = null;
      try { src = new DatabaseSync(path.join(this.backupDir, b.name), { readOnly: true }); collect(src); }
      catch (e) { return { removed: 0, skipped: 'a backup could not be read' }; }
      finally { try { if (src) src.close(); } catch (e) { /* ignore */ } }
    }
    let removed = 0;
    for (const name of fs.readdirSync(this.photoDir)) {
      const f = path.join(this.photoDir, name);
      let st; try { st = fs.statSync(f); } catch (e) { continue; }
      const age = Date.now() - st.mtimeMs;
      const stale = (PHOTO_NAME_RE.test(name) && !used.has(name) && age > minAgeMs) || (name.endsWith('.tmp') && age > 24 * 3600 * 1000);
      if (stale) { try { fs.unlinkSync(f); removed++; } catch (e) { /* ignore */ } }
    }
    return { removed };
  }

  _recoverFromCorruption() {
    const bad = path.join(this.dir, `corrupt-${stamp()}.sqlite`);
    try { fs.renameSync(this.file, bad); } catch (e) {
      // Could not move it (locked or on another drive): keep a copy so nothing is lost.
      try { fs.copyFileSync(this.file, bad); } catch (e2) { /* ignore */ }
    }
    for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(this.file + ext); } catch (e) { /* ignore */ } }
    const latest = this.listBackups()[0];
    this.recovery = { corruptCopy: bad, restoredFrom: latest ? latest.name : null, at: new Date().toISOString() };
    if (latest) {
      try { fs.copyFileSync(path.join(this.backupDir, latest.name), this.file); } catch (e) { this.recovery.restoredFrom = null; }
    }
  }

  close() { try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (e) { /* ignore */ } this.db.close(); }

  // ----- records -----
  _checkStore(store) { if (!STORES.includes(store)) { const e = new Error(`Unknown store "${store}"`); e.status = 400; throw e; } }
  _parse(row, store) { return this._hydrate(store, JSON.parse(row.data)); }

  get(store, id) {
    this._checkStore(store);
    const row = this.db.prepare('SELECT data FROM records WHERE store=? AND id=?').get(store, id);
    return row ? this._parse(row, store) : null;
  }
  all(store) {
    this._checkStore(store);
    return this.db.prepare('SELECT data FROM records WHERE store=? ORDER BY rowid').all(store).map((r) => this._parse(r, store));
  }
  where(store, field, value) {
    this._checkStore(store);
    if (!FIELD_RE.test(field)) { const e = new Error('Bad field name'); e.status = 400; throw e; }
    const rows = field === PARENT_FIELD[store]
      ? this.db.prepare('SELECT data FROM records WHERE store=? AND parent IS ? ORDER BY rowid').all(store, value === 'null' ? null : value)
      : this.db.prepare('SELECT data FROM records WHERE store=? AND json_extract(data, ?) = ? ORDER BY rowid').all(store, '$.' + field, value);
    return rows.map((r) => this._parse(r, store));
  }
  _put(store, rec) {
    if (!rec || typeof rec.id !== 'string' || !rec.id) { const e = new Error('Record needs a text id'); e.status = 400; throw e; }
    rec = this._externalize(store, rec);
    const pf = PARENT_FIELD[store];
    const parent = pf && rec[pf] ? String(rec[pf]) : null;
    this.db.prepare('INSERT INTO records (store,id,parent,data,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(store,id) DO UPDATE SET parent=excluded.parent, data=excluded.data, updated_at=excluded.updated_at')
      .run(store, rec.id, parent, JSON.stringify(rec), Number(rec.updatedAt) || Date.now());
  }
  _del(store, id) { this.db.prepare('DELETE FROM records WHERE store=? AND id=?').run(store, id); }
  put(store, rec) { this._checkStore(store); return this.tx(() => this._put(store, rec)); }
  del(store, id) { this._checkStore(store); return this.tx(() => this._del(store, id)); }

  // Runs fn inside one transaction: everything applies or nothing does.
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { try { this.db.exec('ROLLBACK'); } catch (e2) { /* ignore */ } throw e; }
  }
  batch(ops) {
    if (!Array.isArray(ops) || ops.length > 50000) { const e = new Error('Bad batch'); e.status = 400; throw e; }
    return this.tx(() => {
      for (const op of ops) {
        if (!op || (op.op !== 'put' && op.op !== 'del')) { const e = new Error('Bad batch operation'); e.status = 400; throw e; }
        this._checkStore(op.store);
        if (op.op === 'put') this._put(op.store, op.record); else this._del(op.store, op.id);
      }
      return ops.length;
    });
  }

  // ----- bulk -----
  exportAll(embed = true) {
    const out = {};
    for (const s of STORES) out[s] = embed
      ? this.db.prepare('SELECT data FROM records WHERE store=? ORDER BY rowid').all(s).map((r) => this._hydrate(s, JSON.parse(r.data), true))
      : this.all(s);
    return out;
  }
  counts() {
    const out = {};
    for (const s of STORES) out[s] = this.db.prepare('SELECT COUNT(*) c FROM records WHERE store=?').get(s).c;
    return out;
  }
  photoStats() {
    let count = 0; let bytes = 0;
    try { for (const n of fs.readdirSync(this.photoDir)) if (PHOTO_NAME_RE.test(n)) { count++; bytes += fs.statSync(path.join(this.photoDir, n)).size; } } catch (e) { /* ignore */ }
    return { count, bytes };
  }
  isEmpty() { return Object.values(this.counts()).every((n) => n === 0); }
  // Replaces everything in one transaction (used by import and restore).
  replaceAll(data) {
    return this.tx(() => {
      this.db.exec('DELETE FROM records');
      for (const s of STORES) for (const rec of data[s] || []) this._put(s, rec);
    });
  }

  // ----- settings -----
  getSetting(key) { const r = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key); return r ? r.value : null; }
  setSetting(key, value) { this.db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); }

  // ----- backups -----
  listBackups() {
    let names = [];
    try { names = fs.readdirSync(this.backupDir).filter((n) => n.endsWith('.sqlite')); } catch (e) { /* ignore */ }
    return names.map((name) => { const st = fs.statSync(path.join(this.backupDir, name)); return { name, size: st.size, mtime: st.mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
  }
  backup(reason = 'manual') {
    // Millisecond stamp plus a counter, so two backups in the same instant (a double-click) never collide.
    let name = `reload-log-${stamp()}-${reason}.sqlite`;
    for (let n = 2; fs.existsSync(path.join(this.backupDir, name)); n++) name = `reload-log-${stamp()}${n}-${reason}.sqlite`;
    const dest = path.join(this.backupDir, name);
    this.db.prepare('VACUUM INTO ?').run(dest);
    this.prune();
    return name;
  }
  // Keep the 14 newest automatic backups, the 10 newest pre-restore snapshots, and all manual ones.
  prune() {
    const keep = { auto: 14, 'pre-restore': 10, 'pre-photos': 3 };
    const seen = {};
    for (const b of this.listBackups()) {
      const m = b.name.match(/-(auto|pre-restore|pre-photos|manual)\.sqlite$/);
      if (!m || !keep[m[1]]) continue;
      seen[m[1]] = (seen[m[1]] || 0) + 1;
      if (seen[m[1]] > keep[m[1]]) { try { fs.unlinkSync(path.join(this.backupDir, b.name)); } catch (e) { /* ignore */ } }
    }
  }
  // Creates an automatic backup if the newest one is older than maxAgeHours (and there is data).
  autoBackupIfDue(maxAgeHours = 20) {
    if (this.isEmpty()) return null;
    const newest = this.listBackups().find((b) => /-auto\.sqlite$/.test(b.name));
    if (newest && Date.now() - newest.mtime < maxAgeHours * 3600 * 1000) return null;
    return this.backup('auto');
  }
  restoreFromBackup(name) {
    if (!/^[A-Za-z0-9._-]+\.sqlite$/.test(name)) { const e = new Error('Bad backup name'); e.status = 400; throw e; }
    const p = path.join(this.backupDir, name);
    if (!fs.existsSync(p)) { const e = new Error('Backup not found'); e.status = 404; throw e; }
    const src = new DatabaseSync(p, { readOnly: true });
    const data = {};
    try {
      for (const s of STORES) data[s] = src.prepare('SELECT data FROM records WHERE store=? ORDER BY rowid').all(s).map((r) => JSON.parse(r.data));
    } finally { src.close(); }
    const pre = this.backup('pre-restore');
    this.replaceAll(data);
    return { preRestoreBackup: pre };
  }

  // ----- logging -----
  log(line) {
    try {
      const f = path.join(this.logDir, 'app.log');
      if (fs.existsSync(f) && fs.statSync(f).size > 2 * 1024 * 1024) fs.renameSync(f, f + '.1');
      fs.appendFileSync(f, `${new Date().toISOString()} ${String(line).slice(0, 4000)}\n`);
    } catch (e) { /* ignore */ }
  }
  recentLog(maxLines = 80) {
    try { return fs.readFileSync(path.join(this.logDir, 'app.log'), 'utf8').trim().split('\n').slice(-maxLines).join('\n'); } catch (e) { return ''; }
  }
}

module.exports = { Store, defaultDataDir, PHOTO_NAME_RE };
