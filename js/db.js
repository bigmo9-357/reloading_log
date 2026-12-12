// db.js - data access. All data lives in a SQLite database owned by the local Reload Log
// server (see server/store.js); this file is a thin client with the same small API the rest
// of the app has always used (put/get/getAll/del/getWhere), plus batch() for all-or-nothing
// multi-record changes.

const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('reload-log-sync') : null;
let _recentErrors = [];

async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Reload-Log': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    const e = new Error('Cannot reach the Reload Log server. Is its window still open?');
    e.network = true;
    throw e;
  }
  let payload = null;
  try { payload = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) {
    const e = new Error((payload && (payload.error || (payload.errors && payload.errors.join(' ')))) || `${method} ${path} failed: ${res.status}`);
    e.status = res.status; e.payload = payload;
    throw e;
  }
  return payload;
}

function uid() {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function notifyChange(store) {
  if (bc) bc.postMessage({ type: 'change', store, at: Date.now() });
  window.dispatchEvent(new Event('db-saved'));
}

// Every record is stamped with createdAt / updatedAt so a future sync path can resolve conflicts.
function stamp(obj) {
  const now = Date.now();
  if (!obj.createdAt) obj.createdAt = now;
  obj.updatedAt = now;
  return obj;
}

async function put(store, obj) {
  stamp(obj);
  await api('PUT', `/records/${encodeURIComponent(store)}/${encodeURIComponent(obj.id)}`, obj);
  notifyChange(store);
  return obj;
}
async function get(store, id) {
  if (id === null || id === undefined) return undefined;
  try { return await api('GET', `/records/${encodeURIComponent(store)}/${encodeURIComponent(id)}`); }
  catch (e) { if (e.status === 404) return undefined; throw e; }
}
async function getAll(store) { return api('GET', `/records/${encodeURIComponent(store)}`); }
async function getWhere(store, field, value) {
  return api('GET', `/records/${encodeURIComponent(store)}?field=${encodeURIComponent(field)}&value=${encodeURIComponent(value === null || value === undefined ? 'null' : value)}`);
}
async function del(store, id) {
  await api('DELETE', `/records/${encodeURIComponent(store)}/${encodeURIComponent(id)}`);
  notifyChange(store);
}

// ops: [{op:'put', store, record} | {op:'del', store, id}]. Applied in one transaction.
async function batch(ops) {
  ops.forEach((o) => { if (o.op === 'put') stamp(o.record); });
  await api('POST', '/batch', { ops });
  notifyChange('batch');
}

async function status() { return api('GET', '/status'); }
async function exportAll() { return api('GET', '/export'); }
async function importAll(dump) {
  const result = await api('POST', '/import', dump);
  if (bc) bc.postMessage({ type: 'change', store: 'import', at: Date.now() });
  return result;
}
async function getSetting(key) { return (await api('GET', '/settings/' + encodeURIComponent(key))).value; }
async function setSetting(key, value) { return api('PUT', '/settings/' + encodeURIComponent(key), { value }); }
async function listBackups() { return api('GET', '/backups'); }
async function createBackup() { return api('POST', '/backups'); }
async function restoreBackup(name) { return api('POST', '/backups/restore', { name }); }
async function diagnostics() {
  const res = await fetch('/api/diagnostics', { headers: { 'X-Reload-Log': '1' } });
  const text = await res.text();
  return text + '\n\n--- this browser ---\n' + navigator.userAgent + '\n' + _recentErrors.join('\n');
}
function logClientError(msg) {
  _recentErrors.push(new Date().toISOString() + ' ' + msg);
  _recentErrors = _recentErrors.slice(-30);
  fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Reload-Log': '1' }, body: JSON.stringify({ msg }) }).catch(() => {});
}

window.DB = { uid, put, get, getAll, del, getWhere, batch, status, exportAll, importAll, getSetting, setSetting, listBackups, createBackup, restoreBackup, diagnostics, logClientError, api };
window.DBBroadcastChannel = bc;
