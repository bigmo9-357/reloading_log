// ammo.js - loaded-ammo tracking: every lot you give a number to, how it is loaded, how many
// rounds are on hand, a use log, and cross-referencing lots by shared components.
// Record keeping only: nothing here suggests, ranks or validates a load.

// Load fields that hold a measurement: the stored number is in grains / inches (see units.js);
// it is converted only when shown, so the lot record itself never changes with the unit setting.
const LOAD_QUANTITY = { loadCharge: 'weight', loadCoal: 'length', loadCbto: 'length' };
function loadFieldValue(k, v) {
  const q = LOAD_QUANTITY[k];
  return q && typeof v === 'number' ? Units.show(q, v) : v;
}
function loadFields() {
  return [
    ['caliber', 'Caliber'], ['loadPowder', 'Powder'], ['loadCharge', `Charge (${Units.label('weight')})`],
    ['loadBullet', 'Bullet'], ['loadPrimer', 'Primer'], ['loadBrass', 'Brass'], ['loadHeadstamp', 'Headstamp'],
    ['brassFiringCount', 'Brass fired before'], ['loadCoal', `COAL (${Units.label('length')})`], ['loadCbto', `CBTO (${Units.label('length')})`], ['loadOther', 'Notes (crimp, case prep, etc.)'],
  ];
}

async function lotTestShots(lotId) {
  const runs = await DB.getWhere('testRuns', 'lotId', lotId);
  let n = 0;
  for (const run of runs) {
    const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
    for (const r of recipes) {
      const shots = await DB.getWhere('shots', 'recipeId', r.id);
      n += shots.filter((s) => typeof s.velocity === 'number').length;
    }
  }
  return n;
}

function lotUsed(lot) { return (lot.usage || []).reduce((a, u) => a + (Number(u.count) || 0), 0); }

function lotLoadPanel(lot) {
  const rows = loadFields().filter(([k]) => lot[k] !== undefined && lot[k] !== null && lot[k] !== '')
    .map(([k, label]) => `<tr><th>${esc(label)}</th><td>${esc(loadFieldValue(k, lot[k]))}</td></tr>`).join('');
  const box = el('<div class="load-panel"></div>');
  box.appendChild(el('<h2>How this lot is loaded</h2>'));
  box.appendChild(rows
    ? el(`<table class="load-table">${rows}</table>`)
    : el('<p class="ga-muted">No load details recorded yet. Use "Edit lot" to record what went into this lot.</p>'));
  return box;
}

async function lotRoundsPanel(lot) {
  const box = el('<div class="rounds-panel"></div>');
  box.appendChild(el('<h2>Rounds</h2>'));
  const tests = await lotTestShots(lot.id);
  const used = lotUsed(lot);
  const loaded = lot.roundsLoaded;
  if (loaded == null) {
    box.appendChild(el('<p class="ga-muted">Add "Rounds loaded" with Edit lot to track how many are left.</p>'));
  } else {
    const onHand = loaded - used - tests;
    box.appendChild(el(`<p class="meta-line">Loaded <strong>${loaded}</strong> · used <strong>${used}</strong> · test shots logged <strong>${tests}</strong> · on hand <strong class="${onHand <= 0 ? 'low' : ''}">${onHand}</strong>${lot.location ? ' · stored: ' + esc(lot.location) : ''}</p>`));
  }
  const addBtn = el('<button class="btn small">+ Log rounds used</button>');
  addBtn.addEventListener('click', () => openUseForm(lot));
  box.appendChild(addBtn);
  const entries = (lot.usage || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (entries.length) {
    const t = el('<table class="data-table use-table"><thead><tr><th>Date</th><th>Rounds</th><th>Note</th><th></th></tr></thead><tbody></tbody></table>');
    entries.forEach((u) => {
      const tr = el(`<tr><td>${esc(u.date)}</td><td>${esc(u.count)}</td><td>${esc(u.note || '')}</td><td><button class="btn small ghost" title="Remove entry">✕</button></td></tr>`);
      tr.querySelector('button').addEventListener('click', async () => {
        lot.usage = (lot.usage || []).filter((x) => x.id !== u.id);
        await DB.put('lots', lot);
        toast('Entry removed.', { ms: 8000, undo: async () => { lot.usage.push(u); await DB.put('lots', lot); router(); } });
        router();
      });
      t.querySelector('tbody').appendChild(tr);
    });
    box.appendChild(t);
  }
  return box;
}

function openUseForm(lot) {
  const today = new Date().toISOString().slice(0, 10);
  const overlay = el(`
    <div class="modal-overlay"><div class="modal">
      <h3>Log rounds used</h3>
      <label>Rounds <input type="number" min="1" step="1" class="u-count"></label>
      <label>Date <input type="date" class="u-date" value="${today}"></label>
      <label>Note <input class="u-note" placeholder="e.g. range day, match, gave away"></label>
      <div class="modal-actions"><button class="btn ghost cancel">Cancel</button><button class="btn primary save">Save</button></div>
    </div></div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const count = parseInt(overlay.querySelector('.u-count').value, 10);
    if (!(count > 0)) { toast('Enter how many rounds.', { kind: 'warn', ms: 3000 }); return; }
    lot.usage = lot.usage || [];
    lot.usage.push({ id: DB.uid(), count, date: overlay.querySelector('.u-date').value || today, note: overlay.querySelector('.u-note').value.trim() });
    await DB.put('lots', lot);
    overlay.remove();
    router();
  });
}

const XREF_FIELDS = [['loadPowder', 'powder'], ['loadBullet', 'bullet'], ['loadPrimer', 'primer'], ['loadBrass', 'brass'], ['powderLot', 'powder lot #'], ['primerLot', 'primer lot #'], ['bulletLot', 'bullet lot #'], ['brassLot', 'brass lot #']];
const norm = (v) => String(v || '').trim().toLowerCase();

async function relatedLotsSection(lot) {
  const all = await DB.getAll('lots');
  const found = [];
  for (const o of all) {
    if (o.id === lot.id) continue;
    const shared = XREF_FIELDS.filter(([k]) => norm(lot[k]) && norm(lot[k]) === norm(o[k])).map(([, label]) => label);
    if (shared.length) found.push({ o, shared });
  }
  if (!found.length) return null;
  found.sort((a, b) => b.shared.length - a.shared.length);
  const box = el('<div class="related-lots"></div>');
  box.appendChild(el('<h2>Other lots sharing components</h2>'));
  const ul = el('<ul class="related-list"></ul>');
  found.slice(0, 15).forEach(({ o, shared }) => {
    ul.appendChild(el(`<li><a href="#/lot/${o.id}">${esc(o.name)}</a> <span class="ga-muted">— same ${esc(shared.join(', '))}</span></li>`));
  });
  box.appendChild(ul);
  return box;
}

// ---------- Ammo inventory page ----------
async function renderAmmo() {
  const __rid = startRender();
  const [lots, firearms] = await Promise.all([DB.getAll('lots'), DB.getAll('firearms')]);
  const fname = Object.fromEntries(firearms.map((f) => [f.id, f.name]));
  const testCounts = {};
  for (const l of lots) testCounts[l.id] = await lotTestShots(l.id);
  const body = el('<div class="body"></div>');
  const addBtn = el('<button class="btn primary">+ New ammo lot</button>');
  addBtn.addEventListener('click', () => openLotForm(null));
  const csvBtn = el('<button class="btn small ghost">Export as CSV</button>');
  const labelBtn = el('<button class="btn small" disabled title="Tick one or more lots first">Print labels</button>');
  const selected = new Set();
  const updateLabelBtn = () => { labelBtn.disabled = selected.size === 0; labelBtn.textContent = selected.size ? `Print labels (${selected.size})` : 'Print labels'; labelBtn.title = selected.size ? '' : 'Tick one or more lots first'; };
  body.appendChild(el('<p class="blurb">Every lot you have loaded, how it is loaded, and how many rounds are left. Click a component to find every lot that uses it. Testing is optional: a lot does not need a test run.</p>'));
  const bar = el('<div class="ga-mode-row ammo-filters"></div>');
  bar.appendChild(addBtn);
  const calibers = Array.from(new Set(lots.map((l) => l.caliber).filter(Boolean))).sort();
  const filter = el('<input type="search" class="ammo-q" placeholder="Filter by anything: lot #, powder, bullet, brass…">');
  const calSel = el(`<select class="ammo-cal"><option value="">All calibers</option>${calibers.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>`);
  const hideEmpty = el('<label class="inline-check"><input type="checkbox" class="ammo-hide"> hide empty lots</label>');
  bar.appendChild(filter); bar.appendChild(calSel); bar.appendChild(hideEmpty); bar.appendChild(labelBtn); bar.appendChild(csvBtn);
  body.appendChild(bar);

  const cols = [
    ['name', 'Lot'], ['caliber', 'Caliber'], ['loadPowder', 'Powder'], ['loadCharge', `Charge (${Units.label('weight')})`],
    ['loadBullet', 'Bullet'], ['loadPrimer', 'Primer'], ['loadBrass', 'Brass'], ['loadCoal', `COAL (${Units.label('length')})`],
    ['roundsLoaded', 'Loaded'], ['onHand', 'On hand'], ['location', 'Stored'], ['dateLoaded', 'Date loaded'],
  ];
  const xrefCols = new Set(['loadPowder', 'loadBullet', 'loadPrimer', 'loadBrass', 'caliber']);
  const rowsData = lots.map((l) => ({
    ...l,
    onHand: l.roundsLoaded == null ? null : l.roundsLoaded - lotUsed(l) - (testCounts[l.id] || 0),
    firearmName: fname[l.firearmId] || '',
  }));
  let sortKey = 'dateLoaded', sortDir = -1;
  const wrap = el('<div class="grid-scroll"></div>');
  body.appendChild(wrap);
  const count = el('<p class="ga-muted ammo-count"></p>');
  body.appendChild(count);

  function visibleRows() {
    const q = norm(filter.value);
    const cal = calSel.value;
    let r = rowsData.filter((l) => {
      if (cal && l.caliber !== cal) return false;
      if (hideEmpty.querySelector('input').checked && l.onHand !== null && l.onHand <= 0) return false;
      if (!q) return true;
      return [l.name, l.caliber, l.loadPowder, l.loadBullet, l.loadPrimer, l.loadBrass, l.loadOther, l.powderLot, l.primerLot, l.bulletLot, l.brassLot, l.location, l.firearmName]
        .some((v) => norm(v).includes(q));
    });
    r.sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), undefined, { numeric: true })) * sortDir;
    });
    return r;
  }

  function draw() {
    const rows = visibleRows();
    const head = '<th class="sel-col"><input type="checkbox" class="sel-all" aria-label="Select all lots in this view"></th>' + cols.map(([k, label]) => `<th data-k="${k}" class="sortable">${esc(label)}${sortKey === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
    const table = el(`<table class="data-table ammo-table"><thead><tr>${head}</tr></thead><tbody></tbody></table>`);
    table.querySelectorAll('th.sortable').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.k; if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; } draw();
    }));
    const tb = table.querySelector('tbody');
    const selAll = table.querySelector('.sel-all');
    selAll.checked = rows.length > 0 && rows.every((l) => selected.has(l.id));
    selAll.addEventListener('change', () => { rows.forEach((l) => (selAll.checked ? selected.add(l.id) : selected.delete(l.id))); updateLabelBtn(); draw(); });
    rows.forEach((l) => {
      const tr = el('<tr></tr>');
      const selTd = document.createElement('td'); selTd.className = 'sel-col';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'sel-row'; cb.checked = selected.has(l.id); cb.setAttribute('aria-label', 'Select lot ' + (l.name || ''));
      cb.addEventListener('change', () => { if (cb.checked) selected.add(l.id); else selected.delete(l.id); selAll.checked = rows.every((x) => selected.has(x.id)); updateLabelBtn(); });
      selTd.appendChild(cb); tr.appendChild(selTd);
      cols.forEach(([k]) => {
        const td = document.createElement('td');
        const v = loadFieldValue(k, l[k]);
        if (k === 'name') { const a = document.createElement('a'); a.href = '#/lot/' + l.id; a.textContent = v || '(unnamed)'; td.appendChild(a); }
        else if (v == null || v === '') td.textContent = '—';
        else if (xrefCols.has(k)) {
          const a = document.createElement('a'); a.href = '#'; a.className = 'xref'; a.textContent = v;
          a.title = 'Show every lot with this ' + k.replace('load', '').toLowerCase();
          a.addEventListener('click', (e) => { e.preventDefault(); filter.value = String(v); calSel.value = ''; draw(); });
          td.appendChild(a);
        } else td.textContent = v;
        if (k === 'onHand' && v !== null && v <= 0) td.classList.add('low');
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    wrap.innerHTML = ''; wrap.appendChild(table);
    count.textContent = `${rows.length} of ${rowsData.length} lot${rowsData.length === 1 ? '' : 's'}` + (rows.length ? ` · ${rows.reduce((a, l) => a + (l.onHand > 0 ? l.onHand : 0), 0)} rounds on hand in this view` : '');
    if (!rowsData.length) wrap.appendChild(el('<p class="empty">No lots yet. Click "+ New ammo lot" and give it your lot number.</p>'));
  }
  [filter, calSel, hideEmpty.querySelector('input')].forEach((c) => c.addEventListener('input', draw));
  draw();

  labelBtn.addEventListener('click', () => {
    const picked = rowsData.filter((l) => selected.has(l.id)).sort((x, y) => String(x.name).localeCompare(String(y.name), undefined, { numeric: true }));
    Labels.openDialog(picked);
  });

  csvBtn.addEventListener('click', () => {
    const rows = [['Lot', 'Firearm', ...cols.slice(1).map(([, l]) => l), 'Other', 'Powder lot', 'Primer lot', 'Bullet lot', 'Brass lot', 'Cost/round']];
    visibleRows().forEach((l) => rows.push([l.name, l.firearmName, ...cols.slice(1).map(([k]) => loadFieldValue(k, l[k]) ?? ''), l.loadOther || '', l.powderLot || '', l.primerLot || '', l.bulletLot || '', l.brassLot || '', l.costPerRound ?? '']));
    downloadCsv(`ammo-inventory-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  });

  if (isStaleRender(__rid)) return;
  mainShell('Ammo inventory', '', body);
}
