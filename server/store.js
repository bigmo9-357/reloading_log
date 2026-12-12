'use strict';
// store.js - the SQLite database: records, transactions, backups, integrity check and
// recovery. Uses Node's built-in node:sqlite, so there is nothing to install.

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

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,60}$/;
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '').replace('T', '-').replace('Z', '');

class Store {
  constructor(dir) {
    if (!DatabaseSync) throw new Error('This version of Node.js has no built-in SQLite. Install Node.js 22.13 or newer (LTS) from https://nodejs.org');
    this.dir = dir || defaultDataDir();
    this.backupDir = path.join(this.dir, 'backups');
    this.logDir = path.join(this.dir, 'logs');
    fs.mkdirSync(this.backupDir, { recursive: true });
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
  _parse(row) { return JSON.parse(row.data); }

  get(store, id) {
    this._checkStore(store);
    const row = this.db.prepare('SELECT data FROM records WHERE store=? AND id=?').get(store, id);
    return row ? this._parse(row) : null;
  }
  all(store) {
    this._checkStore(store);
    return this.db.prepare('SELECT data FROM records WHERE store=? ORDER BY rowid').all(store).map((r) => this._parse(r));
  }
  where(store, field, value) {
    this._checkStore(store);
    if (!FIELD_RE.test(field)) { const e = new Error('Bad field name'); e.status = 400; throw e; }
    const rows = field === PARENT_FIELD[store]
      ? this.db.prepare('SELECT data FROM records WHERE store=? AND parent IS ? ORDER BY rowid').all(store, value === 'null' ? null : value)
      : this.db.prepare('SELECT data FROM records WHERE store=? AND json_extract(data, ?) = ? ORDER BY rowid').all(store, '$.' + field, value);
    return rows.map((r) => this._parse(r));
  }
  _put(store, rec) {
    if (!rec || typeof rec.id !== 'string' || !rec.id) { const e = new Error('Record needs a text id'); e.status = 400; throw e; }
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
  exportAll() { const out = {}; for (const s of STORES) out[s] = this.all(s); return out; }
  counts() {
    const out = {};
    for (const s of STORES) out[s] = this.db.prepare('SELECT COUNT(*) c FROM records WHERE store=?').get(s).c;
    return out;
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
    const keep = { auto: 14, 'pre-restore': 10 };
    const seen = {};
    for (const b of this.listBackups()) {
      const m = b.name.match(/-(auto|pre-restore|manual)\.sqlite$/);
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

module.exports = { Store, defaultDataDir };
