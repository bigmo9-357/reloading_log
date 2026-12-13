// datapane.js - the "Data & Storage" screen: where data lives, backups and restore,
// export/import, and diagnostics.

function infoDialog(title, lines) {
  return new Promise((resolve) => {
    const overlay = el(`<div class="modal-overlay"><div class="modal"><h3>${esc(title)}</h3><ul class="info-lines">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn primary cancel">OK</button></div></div></div>`);
    document.body.appendChild(overlay);
    wireModalKeyboard(overlay, { submitSelector: '.cancel' });
    overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(); });
  });
}

async function renderDataPane() {
  const __rid = startRender();
  const [st, backups] = await Promise.all([DB.status(), DB.listBackups()]);
  const body = el('<div class="body"></div>');

  if (st.recovery) {
    body.appendChild(el(`<div class="max-warning"><p><strong>The database was damaged and was rebuilt.</strong> ${st.recovery.restoredFrom ? `It was restored from the backup <code>${esc(st.recovery.restoredFrom)}</code>; anything entered after that backup was made is not in it.` : 'No backup was available, so it started empty.'} The damaged file was kept at <code>${esc(st.recovery.corruptCopy)}</code>.</p></div>`));
  }

  body.appendChild(el('<h2>Where your data lives</h2>'));
  body.appendChild(el(`<p class="blurb">Your data is stored in a database file on this computer, not in the browser, so clearing browser data or changing the address cannot erase it.</p>`));
  body.appendChild(el(`<table class="load-table">
    <tr><th>Data folder</th><td><code>${esc(st.dataDir)}</code></td></tr>
    <tr><th>Records</th><td>${Object.entries(st.counts).map(([k, v]) => `${v} ${esc(k)}`).join(' · ')}</td></tr>
    <tr><th>Target photos</th><td>${st.photos ? `${st.photos.count} picture${st.photos.count === 1 ? '' : 's'}, ${(st.photos.bytes / 1048576).toFixed(1)} MB, in the <code>photos</code> folder inside the data folder` : 'none yet'}</td></tr>
    <tr><th>Version</th><td>Reload Log ${esc(st.version)} (data format ${esc(st.schemaVersion)})</td></tr></table>`));
  body.appendChild(el('<p class="ga-muted">Target photos are ordinary image files in the photos folder. To move to another computer, use Export below and Import on the other machine (the export includes the pictures), or copy the whole data folder while the app is closed.</p>'));

  body.appendChild(el('<h2>Backups</h2>'));
  body.appendChild(el('<p class="blurb">A backup is made automatically about once a day when you use the app (the newest 14 are kept), and a safety copy is made before any import or restore. A backup file holds your records; the target pictures stay in the photos folder, and the app never deletes a picture that a backup still needs. To keep your pictures safe off this computer, use Export (it includes them) or copy the whole data folder.</p>'));
  const nowBtn = el('<button class="btn small">Back up now</button>');
  nowBtn.addEventListener('click', async () => {
    nowBtn.disabled = true;
    try { await DB.createBackup(); markBackedUp(); toast('Backup created.', { ms: 3000 }); router(); }
    catch (e) { toast('Backup failed: ' + e.message, { kind: 'warn', ms: 9000 }); nowBtn.disabled = false; }
  });
  body.appendChild(el('<div class="ga-mode-row"></div>')).appendChild(nowBtn);
  if (backups.length) {
    const t = el('<table class="data-table"><thead><tr><th>When</th><th>Kind</th><th>Size</th><th></th></tr></thead><tbody></tbody></table>');
    backups.slice(0, 30).forEach((b) => {
      const kind = (b.name.match(/-(auto|manual|pre-restore|pre-photos)\.sqlite$/) || [])[1] || 'backup';
      const tr = el(`<tr><td>${esc(new Date(b.mtime).toLocaleString())}</td><td>${esc(kind)}</td><td>${(b.size / 1024).toFixed(0)} KB</td><td><button class="btn small ghost">Restore</button></td></tr>`);
      tr.querySelector('button').addEventListener('click', async () => {
        const ok = await confirmDialog(`Replace everything in the app with the backup from ${new Date(b.mtime).toLocaleString()}? A safety copy of your current data is made first.`);
        if (!ok) return;
        try { await DB.restoreBackup(b.name); toast('Backup restored. A safety copy of the previous data was saved.', { ms: 8000 }); router(); }
        catch (e) { toast('Restore failed: ' + e.message, { kind: 'warn', ms: 9000 }); }
      });
      t.querySelector('tbody').appendChild(tr);
    });
    body.appendChild(t);
  }

  body.appendChild(el('<h2>Export &amp; Import</h2>'));
  body.appendChild(el('<p class="blurb">Export makes a single .json file you can keep anywhere. Import checks the file first and refuses anything damaged or from a newer version.</p>'));
  const row = el('<div class="ga-mode-row"></div>');
  const exportBtn = el('<button class="btn small">Export all data (.json)</button>');
  exportBtn.addEventListener('click', exportData);
  const importInput = el('<input type="file" accept="application/json,.json" style="display:none">');
  const importBtn = el('<button class="btn small ghost">Import from file…</button>');
  importBtn.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let dump;
    try { dump = JSON.parse(await file.text()); } catch (err) { return infoDialog('Not a valid file', ['That file is not valid JSON, so nothing was changed.']); }
    const ok = await confirmDialog('Replace everything currently in the app with the contents of this file? A safety copy of your current data is made first.');
    if (!ok) return;
    try {
      const r = await DB.importAll(dump);
      toast('Import complete.' + (r.warnings && r.warnings.length ? ' Notes: ' + r.warnings.join(' ') : ''), { ms: 9000 });
      router();
    } catch (err) {
      await infoDialog('Import refused. Nothing was changed.', (err.payload && err.payload.errors) || [err.message]);
    }
  });
  row.appendChild(exportBtn); row.appendChild(importBtn); row.appendChild(importInput);
  body.appendChild(row);

  body.appendChild(el('<h2>Diagnostics</h2>'));
  body.appendChild(el('<p class="blurb">If something goes wrong, copy this and send it along. It contains versions, record counts and recent errors, but none of your load data.</p>'));
  const diagBtn = el('<button class="btn small ghost">Copy diagnostics</button>');
  diagBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(await DB.diagnostics()); toast('Diagnostics copied.', { ms: 3000 }); }
    catch (e) { toast('Could not copy: ' + e.message, { kind: 'warn' }); }
  });
  body.appendChild(el('<div class="ga-mode-row"></div>')).appendChild(diagBtn);

  if (isStaleRender(__rid)) return;
  mainShell('Data & Storage', '', body);
}
