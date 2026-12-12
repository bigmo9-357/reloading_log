// startup.js - runs once when the page opens: reach the server, install crash logging, keep
// the server alive, show the first-run terms, and offer to bring over data from the older
// browser-only version of the app. Then hand over to the router.

const TERMS_VERSION = '1';
let _appStatus = null;

function showFatal(err) {
  const pane = document.getElementById('main-pane');
  if (!pane) return;
  pane.innerHTML = '';
  const box = el(`<div class="body"><div class="max-warning">
      <h2>Can’t reach the Reload Log server</h2>
      <p>${esc(err.message || err)}</p>
      <p>Check that the console window that started Reload Log is still open (or start it again), then press Retry. Your data is stored on disk and is not lost.</p>
      <button class="btn primary" id="retry-boot">Retry</button></div></div>`);
  box.querySelector('#retry-boot').addEventListener('click', () => location.reload());
  pane.appendChild(box);
}

function installErrorLogging() {
  window.addEventListener('error', (e) => DB.logClientError(`error: ${e.message} at ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => DB.logClientError(`unhandled rejection: ${e.reason && (e.reason.stack || e.reason.message || e.reason)}`));
}

function startPing() {
  const ping = () => DB.api('POST', '/ping').catch(() => {});
  ping();
  setInterval(ping, 15000);
}

function termsGate() {
  return new Promise(async (resolve) => {
    let accepted = null;
    try { accepted = await DB.getSetting('termsAccepted'); } catch (e) { /* treat as not accepted */ }
    if (accepted === TERMS_VERSION) return resolve();
    const overlay = el(`
      <div class="modal-overlay" data-blocking="1"><div class="modal terms-modal">
        <h3>Before you start</h3>
        <p>Reload Log is a record-keeping and data-analysis tool for your own range data. Please read:</p>
        <ul class="terms-list">
          <li>It does <strong>not</strong> recommend, validate, or certify any load, and it cannot measure chamber pressure.</li>
          <li>Statistics and flagged “flat regions” only describe the numbers you entered. They are not a statement that a load is safe.</li>
          <li>Reloading ammunition is dangerous. Always follow current published load data from component manufacturers, start low, work up in small steps, and watch for pressure signs.</li>
          <li>You are responsible for the accuracy of what you record and for every load you assemble and fire.</li>
        </ul>
        <label class="inline-check"><input type="checkbox" class="terms-check"> I have read and understand this.</label>
        <div class="modal-actions"><button class="btn primary terms-ok" disabled>Continue</button></div>
      </div></div>`);
    document.body.appendChild(overlay);
    const chk = overlay.querySelector('.terms-check');
    const ok = overlay.querySelector('.terms-ok');
    chk.addEventListener('change', () => { ok.disabled = !chk.checked; });
    ok.addEventListener('click', async () => {
      try { await DB.setSetting('termsAccepted', TERMS_VERSION); } catch (e) { /* will ask again next time */ }
      overlay.remove(); resolve();
    });
  });
}

// ----- bring over data from the old browser-only (IndexedDB) version -----
async function readLegacyBrowserData() {
  if (!window.indexedDB || !indexedDB.databases) return null;
  const dbs = await indexedDB.databases();
  if (!dbs.some((d) => d.name === 'reload_log_db')) return null;
  const db = await new Promise((res, rej) => { const r = indexedDB.open('reload_log_db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const dump = {};
  let total = 0;
  for (const s of ['firearms', 'lots', 'testRuns', 'recipes', 'shots', 'sources']) {
    if (!db.objectStoreNames.contains(s)) continue;
    dump[s] = await new Promise((res, rej) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    total += dump[s].length;
  }
  db.close();
  return total ? { dump, total } : null;
}

async function offerLegacyMigration(status) {
  try {
    if (!status.empty || localStorage.getItem('legacyMigrated') === '1' || localStorage.getItem('legacyDeclined') === '1') return;
    const legacy = await readLegacyBrowserData();
    if (!legacy) return;
    await new Promise((resolve) => {
      const overlay = el(`
        <div class="modal-overlay" data-blocking="1"><div class="modal">
          <h3>Bring over your earlier data?</h3>
          <p>Found ${legacy.total} records saved in this browser by the earlier version of Reload Log. Reload Log now stores data in a database file on disk with automatic backups.</p>
          <p>Moving copies your data across. The browser copy is left untouched.</p>
          <div class="modal-actions">
            <button class="btn ghost later">Not now</button>
            <button class="btn ghost never">Don’t ask again</button>
            <button class="btn primary move">Move my data</button>
          </div>
        </div></div>`);
      document.body.appendChild(overlay);
      overlay.querySelector('.later').addEventListener('click', () => { overlay.remove(); resolve(); });
      overlay.querySelector('.never').addEventListener('click', () => { try { localStorage.setItem('legacyDeclined', '1'); } catch (e) { /* ignore */ } overlay.remove(); resolve(); });
      overlay.querySelector('.move').addEventListener('click', async () => {
        try {
          const r = await DB.importAll(legacy.dump);
          try { localStorage.setItem('legacyMigrated', '1'); } catch (e) { /* ignore */ }
          overlay.remove();
          toast(`Moved ${legacy.total} records into the app database.` + (r.warnings && r.warnings.length ? ' Notes: ' + r.warnings.join(' ') : ''), { ms: 9000 });
        } catch (e) {
          overlay.remove();
          toast('Could not move the data: ' + e.message, { kind: 'warn', ms: 12000 });
        }
        resolve();
      });
    });
  } catch (e) { DB.logClientError('legacy migration check failed: ' + e.message); }
}

async function startApp() {
  try { _appStatus = await DB.status(); } catch (e) { return showFatal(e); }
  window.APP_STATUS = _appStatus;
  installErrorLogging();
  startPing();
  const footer = document.getElementById('sidebar-footer');
  if (footer) footer.appendChild(el(`<div class="version-tag" title="Schema ${_appStatus.schemaVersion}">Reload Log v${esc(_appStatus.version)}</div>`));
  await termsGate();
  await offerLegacyMigration(_appStatus);
  try { const last = localStorage.getItem('lastHash'); if (!location.hash && last) location.hash = last; } catch (e) { /* ignore */ }
  router();
}
