'use strict';
// schema.js - the data contract: which stores exist, how export files are wrapped, and how
// incoming data (an import, a restore) is validated and migrated before it touches the
// database. Pure functions, no I/O, so it is easy to unit test.

const SCHEMA_VERSION = 3;
// Version history:
//   1 = browser-only builds: a bare { store: [records] } dump with no envelope.
//   2 = SQLite-backed builds: exports are wrapped in an envelope that names the app and version.
//   3 = adds the 'components' store (component inventory). Older apps would drop it silently, so they refuse the file.
const STORES = ['firearms', 'lots', 'testRuns', 'recipes', 'shots', 'sources', 'components'];
// Each child record points at its parent through this field. It is also indexed in the DB.
const PARENT_FIELD = { lots: 'firearmId', testRuns: 'lotId', recipes: 'testRunId', shots: 'recipeId' };
const MAX_RECORD_BYTES = 25 * 1024 * 1024; // a record with an embedded target photo can be large
const MAX_ID_LENGTH = 200;

function wrapExport(data, appVersion) {
  return { app: 'reload-log', schemaVersion: SCHEMA_VERSION, appVersion, exportedAt: new Date().toISOString(), data };
}

// Upgrades older data shapes one version at a time. Add an entry whenever the shape changes.
const MIGRATIONS = {
  1: (data) => data, // v1 -> v2 changed the wrapper only, not the records
  2: (data) => data, // v2 -> v3 added an empty-by-default store; nothing to convert
};

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

// Returns { ok, errors[], warnings[], data, fromVersion }. Never throws on bad input.
function normalizeImport(input) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['File is not a Reload Log export (expected a JSON object).'], warnings };

  let data;
  let fromVersion = 1;
  if (input.app === 'reload-log') {
    if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1) {
      return { ok: false, errors: ['Export file has an invalid schemaVersion.'], warnings };
    }
    if (input.schemaVersion > SCHEMA_VERSION) {
      return { ok: false, errors: [`This file was made by a newer version of Reload Log (schema ${input.schemaVersion}; this version understands up to ${SCHEMA_VERSION}). Update the app first.`], warnings };
    }
    if (!isPlainObject(input.data)) return { ok: false, errors: ['Export file has no data section.'], warnings };
    data = input.data;
    fromVersion = input.schemaVersion;
  } else if (STORES.some((s) => Array.isArray(input[s]))) {
    data = input; // legacy browser-only dump
  } else {
    return { ok: false, errors: ['File does not look like a Reload Log export (no firearms, lots, test runs, steps, or shots found).'], warnings };
  }

  const out = {};
  for (const store of STORES) {
    const rows = data[store];
    if (rows === undefined) { out[store] = []; continue; }
    if (!Array.isArray(rows)) { errors.push(`"${store}" must be a list.`); continue; }
    const seen = new Set();
    out[store] = [];
    rows.forEach((rec, i) => {
      const where = `${store}[${i}]`;
      if (!isPlainObject(rec)) { errors.push(`${where} is not an object.`); return; }
      if (typeof rec.id !== 'string' || !rec.id || rec.id.length > MAX_ID_LENGTH) { errors.push(`${where} has a missing or invalid id.`); return; }
      if (seen.has(rec.id)) { errors.push(`${where}: duplicate id "${rec.id}".`); return; }
      seen.add(rec.id);
      const pf = PARENT_FIELD[store];
      if (pf && rec[pf] !== undefined && rec[pf] !== null && typeof rec[pf] !== 'string') { errors.push(`${where}: ${pf} must be text or empty.`); return; }
      if (store === 'shots' && rec.velocity !== undefined && rec.velocity !== null && (typeof rec.velocity !== 'number' || !Number.isFinite(rec.velocity))) {
        errors.push(`${where}: velocity must be a number or empty.`); return;
      }
      if (store === 'recipes' && rec.x !== undefined && rec.x !== null && (typeof rec.x !== 'number' || !Number.isFinite(rec.x))) {
        errors.push(`${where}: step value (x) must be a number or empty.`); return;
      }
      if (Buffer.byteLength(JSON.stringify(rec)) > MAX_RECORD_BYTES) { errors.push(`${where} is too large.`); return; }
      out[store].push(rec);
    });
  }
  for (const k of Object.keys(data)) {
    if (!STORES.includes(k) && k !== 'meta') warnings.push(`Ignored unknown section "${k}".`);
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 20).concat(errors.length > 20 ? [`...and ${errors.length - 20} more problems.`] : []), warnings };

  // Referential check: report (do not drop) records whose parent is missing.
  const ids = (s) => new Set(out[s].map((r) => r.id));
  const parentStore = { lots: 'firearms', testRuns: 'lots', recipes: 'testRuns', shots: 'recipes' };
  for (const [store, ps] of Object.entries(parentStore)) {
    const pset = ids(ps);
    const orphans = out[store].filter((r) => r[PARENT_FIELD[store]] && !pset.has(r[PARENT_FIELD[store]])).length;
    if (orphans) warnings.push(`${orphans} ${store} record(s) refer to a missing ${ps} record.`);
  }

  let v = fromVersion;
  let migrated = out;
  while (v < SCHEMA_VERSION) { migrated = MIGRATIONS[v](migrated); v += 1; }
  return { ok: true, errors: [], warnings, data: migrated, fromVersion };
}

module.exports = { SCHEMA_VERSION, STORES, PARENT_FIELD, wrapExport, normalizeImport, MAX_ID_LENGTH };
