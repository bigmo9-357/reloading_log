// ux.js — shared helpers for data entry and day-to-day friendliness:
// HTML escaping, toasts + undo, step grid, duplicate, range card, themes, shortcuts,
// backup reminder, sample data. Loaded before app.js; everything here is called at
// runtime, so it can freely use app.js globals (el, goto, router, wireModalKeyboard...).

// ---------- Escaping ----------
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------- Units (see units.js) ----------
// Statistics for a string of shots, worked out in the unit shown on screen so every number matches
// what the user sees. (The average, SD and spread scale exactly with the unit, so nothing is lost.)
function shownVelocityStats(shots) {
  const s = Stats.velocityStats((shots || []).map((x) => ({ ...x, velocity: Units.toDisplay('velocity', x.velocity) })));
  if (!s) return null;
  const dp = Units.decimals('velocity');
  const r = (v) => Math.round(v * 10 ** dp) / 10 ** dp + 0;
  return { n: s.n, avg: r(s.avg), sd: r(s.sd), es: r(s.es), min: r(s.min), max: r(s.max) };
}

// "Charge Weight" and "Charge Weight: 40.5 gr" for a test type's x axis.
function xName(type) { return type.xAxis.label.split(' (')[0]; }
function xText(type, x) { return `${xName(type)}: ${Units.xShow(type, x)} ${Units.xLabelUnit(type)}`; }

// A copy of the per-step data converted to the units on screen, for the charts. The analysis itself
// always runs on the stored values (see stats.js); only what is drawn or printed is converted.
function toShownStepData(stepData, type) {
  return stepData.map((s) => ({
    ...s,
    x: Units.xToChart(type, s.x),
    velocityStats: shownVelocityStats(s.shots),
    shots: (s.shots || []).map((x) => (typeof x.velocity === 'number' ? { ...x, velocity: Units.toDisplay('velocity', x.velocity) } : x)),
  }));
}

// ---------- Toasts (replace alert(); optional Undo) ----------
function toast(message, { undo = null, ms = 8000, kind = 'info' } = {}) {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const t = document.createElement('div');
  t.className = 'toast toast-' + kind;
  const msg = document.createElement('span');
  msg.textContent = message;
  t.appendChild(msg);
  const close = () => { t.remove(); };
  if (undo) {
    const b = document.createElement('button');
    b.className = 'toast-undo';
    b.textContent = 'Undo';
    b.addEventListener('click', async () => { close(); await undo(); });
    t.appendChild(b);
  }
  const x = document.createElement('button');
  x.className = 'toast-x';
  x.textContent = '✕';
  x.setAttribute('aria-label', 'Dismiss');
  x.addEventListener('click', close);
  t.appendChild(x);
  host.appendChild(t);
  if (ms > 0) setTimeout(close, ms);
  return t;
}

// ---------- Delete with Undo ----------
async function collectTree(kind, id) {
  const [firearms, lots, testRuns, recipes, shots] = await Promise.all(
    ['firearms', 'lots', 'testRuns', 'recipes', 'shots'].map((s) => DB.getAll(s))
  );
  const out = { firearms: [], lots: [], testRuns: [], recipes: [], shots: [] };
  if (kind === 'firearm') out.firearms = firearms.filter((x) => x.id === id);
  const lotIds = new Set();
  const runIds = new Set();
  const recIds = new Set();
  if (kind === 'firearm') lots.filter((l) => l.firearmId === id).forEach((l) => { out.lots.push(l); lotIds.add(l.id); });
  if (kind === 'lot') lots.filter((l) => l.id === id).forEach((l) => { out.lots.push(l); lotIds.add(l.id); });
  if (kind === 'firearm' || kind === 'lot') {
    testRuns.filter((r) => lotIds.has(r.lotId)).forEach((r) => { out.testRuns.push(r); runIds.add(r.id); });
  }
  if (kind === 'testrun') testRuns.filter((r) => r.id === id).forEach((r) => { out.testRuns.push(r); runIds.add(r.id); });
  if (kind !== 'recipe') {
    recipes.filter((r) => runIds.has(r.testRunId)).forEach((r) => { out.recipes.push(r); recIds.add(r.id); });
  } else {
    recipes.filter((r) => r.id === id).forEach((r) => { out.recipes.push(r); recIds.add(r.id); });
  }
  out.shots = shots.filter((s) => recIds.has(s.recipeId));
  return out;
}

async function deleteWithUndo(kind, id, label, afterHash) {
  const snap = await collectTree(kind, id);
  const order = ['shots', 'recipes', 'testRuns', 'lots', 'firearms'];
  // One transaction on the server: the whole tree goes, or nothing does.
  await DB.batch(order.flatMap((s) => snap[s].map((rec) => ({ op: 'del', store: s, id: rec.id }))));
  const restore = async () => {
    await DB.batch(['firearms', 'lots', 'testRuns', 'recipes', 'shots'].flatMap((s) => snap[s].map((record) => ({ op: 'put', store: s, record }))));
    toast('Restored.', { ms: 3000 });
    router();
  };
  if (afterHash) goto(afterHash); else router();
  toast(`Deleted ${label}.`, { undo: restore, ms: 10000 });
}

// ---------- Velocity sanity checks ----------
// Returns {index: reason} for values that look like typos: out of a plausible range, or
// far from the median of the others. Flags only; never changes or removes data.
function suspectVelocities(values) {
  const out = {};
  const nums = values.map((v) => (typeof v === 'number' && isFinite(v) ? v : null));
  const valid = nums.filter((v) => v !== null).sort((a, b) => a - b);
  const median = valid.length ? valid[Math.floor(valid.length / 2)] : null;
  nums.forEach((v, i) => {
    if (v === null) return;
    if (v < 200 || v > 5000) { out[i] = `Outside a plausible range for a rifle/pistol (${Units.show('velocity', 200)}–${Units.show('velocity', 5000)} ${Units.label('velocity')}). Typo?`; return; }
    if (valid.length >= 4 && median && Math.abs(v - median) / median > 0.1) {
      out[i] = 'More than 10% from the middle of this string. Typo, or a real flier? (Not removed.)';
    }
  });
  return out;
}

// Pasted numbers are in the unit shown on screen; the result is in stored units (fps).
function parseVelocityText(text) {
  return String(text || '').split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean).map(Number).filter((v) => isFinite(v) && v > 0).map((v) => Units.fromDisplay('velocity', v));
}

// ---------- Small prompt modal ----------
function promptValue(title, label, value, { type = 'number' } = {}) {
  return new Promise((resolve) => {
    const overlay = el(`
      <div class="modal-overlay"><div class="modal">
        <h3>${esc(title)}</h3>
        <label>${esc(label)} <input class="pv-input" type="${type}" step="any" value="${esc(value)}"></label>
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">OK</button>
        </div>
      </div></div>`);
    document.body.appendChild(overlay);
    wireModalKeyboard(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(null); });
    overlay.querySelector('.save').addEventListener('click', () => {
      const raw = overlay.querySelector('.pv-input').value;
      overlay.remove();
      resolve(raw === '' ? null : raw);
    });
  });
}

// ---------- Duplicate ----------
const STEP_COPY_FIELDS = ['primer', 'bullet', 'seatingDepthNote', 'envTemp', 'envHumidity', 'envAltitude', 'chronoModel', 'notes'];

async function duplicateStep(recipe) {
  const run = await DB.get('testRuns', recipe.testRunId);
  const type = TEST_TYPES[run?.testType] || TEST_TYPES.custom;
  const raw = await promptValue('Duplicate step', `New value for this step (${Units.xLabelUnit(type)})`, Units.xInput(type, recipe.x));
  if (raw === null) return;
  const x = Units.xRead(type, raw);
  if (x === null || !isFinite(x)) { toast('Enter a number for the new step.', { kind: 'warn' }); return; }
  const copy = { id: DB.uid(), testRunId: recipe.testRunId, x, pressureSigns: {}, publishedData: { ...(recipe.publishedData || {}) } };
  STEP_COPY_FIELDS.forEach((f) => { if (recipe[f] !== undefined) copy[f] = recipe[f]; });
  await DB.put('recipes', copy);
  toast('Step duplicated (shots, photo and pressure signs are not copied).', { ms: 4000 });
  goto('#/recipe/' + copy.id);
}

async function duplicateRun(run) {
  const type = TEST_TYPES[run.testType];
  const copy = {
    id: DB.uid(), lotId: run.lotId, testType: run.testType,
    name: (run.name || type.label) + ' (copy)',
    defaults: { ...(run.defaults || {}) }, publishedDefaults: { ...(run.publishedDefaults || {}) },
  };
  const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
  const ops = [{ op: 'put', store: 'testRuns', record: copy }];
  for (const r of recipes) {
    const c = { id: DB.uid(), testRunId: copy.id, x: r.x, pressureSigns: {}, publishedData: { ...(r.publishedData || {}) } };
    STEP_COPY_FIELDS.forEach((f) => { if (r[f] !== undefined) c[f] = r[f]; });
    ops.push({ op: 'put', store: 'recipes', record: c });
  }
  await DB.batch(ops); // all-or-nothing
  toast(`Copied ${recipes.length} step(s). Shots, photos and pressure signs start blank.`, { ms: 5000 });
  goto('#/testrun/' + copy.id);
}

// ---------- Step grid: type a whole test run on one screen ----------
async function buildStepGrid(run, recipes, type, onDirty) {
  const wrap = el('<div class="step-grid-wrap"></div>');
  if (!recipes.length) return wrap;
  const shotsByRecipe = {};
  for (const r of recipes) {
    const s = await DB.getWhere('shots', 'recipeId', r.id);
    s.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    shotsByRecipe[r.id] = s;
  }
  const cols = Math.max(type.shotsPerStep || 5, ...recipes.map((r) => shotsByRecipe[r.id].length));
  const head = ['<th>' + esc(type.xAxis.label) + '</th>']
    .concat(Array.from({ length: cols }, (_, i) => `<th>#${i + 1}</th>`))
    .concat([`<th>n</th><th>Avg (${esc(Units.label('velocity'))})</th><th>SD</th><th>ES</th><th></th>`]).join('');
  const table = el(`<table class="step-grid"><thead><tr>${head}</tr></thead><tbody></tbody></table>`);
  const tbody = table.querySelector('tbody');

  function refreshRow(tr, r) {
    const shots = shotsByRecipe[r.id];
    const st = shownVelocityStats(shots);
    tr.querySelector('.g-n').textContent = st ? st.n : '—';
    tr.querySelector('.g-avg').textContent = st ? fmt(st.avg) : '—';
    tr.querySelector('.g-sd').textContent = st ? fmt(st.sd) : '—';
    tr.querySelector('.g-es').textContent = st ? st.es : '—';
    const sus = suspectVelocities(shots.map((s) => (s.excluded ? null : s.velocity)));
    tr.querySelectorAll('input.g-v').forEach((inp) => {
      const c = Number(inp.dataset.c);
      inp.classList.toggle('suspect', !!sus[c]);
      inp.title = sus[c] || '';
    });
  }

  async function setVelocity(r, c, value) {
    const shots = shotsByRecipe[r.id];
    while (shots.length <= c) {
      const s = { id: DB.uid(), recipeId: r.id, velocity: null, excluded: false, order: shots.length };
      await DB.put('shots', s);
      shots.push(s);
    }
    shots[c].velocity = value;
    await DB.put('shots', shots[c]);
  }

  for (const r of recipes) {
    const shots = shotsByRecipe[r.id];
    const cells = Array.from({ length: cols }, (_, c) => {
      const s = shots[c];
      const v = s && typeof s.velocity === 'number' && isFinite(s.velocity) ? Units.input('velocity', s.velocity) : '';
      return `<td><input type="number" step="any" class="g-v${s?.excluded ? ' excluded' : ''}" data-c="${c}" value="${v}" title="${esc(Units.label('velocity'))}" aria-label="Shot ${c + 1} velocity (${esc(Units.label('velocity'))}) at ${esc(Units.xShow(type, r.x))}"></td>`;
    }).join('');
    const tr = el(`<tr>
      <td class="g-x"><strong>${esc(Units.xShow(type, r.x))}</strong></td>${cells}
      <td class="g-n"></td><td class="g-avg"></td><td class="g-sd"></td><td class="g-es"></td>
      <td><a class="text-link" href="#/recipe/${r.id}">open</a></td></tr>`);
    tbody.appendChild(tr);
    refreshRow(tr, r);
    tr.querySelectorAll('input.g-v').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const c = Number(inp.dataset.c);
        let v = Units.read('velocity', inp.value);
        if (inp.value !== '' && (v === null || v <= 0)) { v = null; inp.value = ''; toast('Velocity must be a positive number.', { kind: 'warn', ms: 3000 }); }
        await setVelocity(r, c, v);
        refreshRow(tr, r);
        onDirty && onDirty();
        flashSaved();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const all = Array.from(table.querySelectorAll('input.g-v'));
        const next = all[all.indexOf(inp) + 1];
        if (next) { next.focus(); next.select(); }
      });
      inp.addEventListener('paste', async (e) => {
        const vals = parseVelocityText(e.clipboardData.getData('text'));
        if (vals.length < 2) return;
        e.preventDefault();
        const all = Array.from(table.querySelectorAll('input.g-v'));
        let idx = all.indexOf(inp);
        const startRow = inp.closest('tr');
        // Spread across this row first, then continue into following rows.
        for (const v of vals) {
          const target = all[idx++];
          if (!target) break;
          const rowEl = target.closest('tr');
          const rec = recipes[Array.from(tbody.children).indexOf(rowEl)];
          const c = Number(target.dataset.c);
          target.value = Units.input('velocity', v);
          await setVelocity(rec, c, v);
        }
        Array.from(tbody.children).forEach((rowEl, i) => refreshRow(rowEl, recipes[i]));
        onDirty && onDirty();
        flashSaved();
        toast(`Pasted ${vals.length} velocities.`, { ms: 2500 });
      });
    });
  }
  wrap.appendChild(el('<div class="grid-scroll"></div>')).appendChild(table);
  return wrap;
}

// ---------- Saved indicator ----------
let _savedTimer = null;
function flashSaved() {
  const ind = document.getElementById('save-indicator');
  if (!ind) return;
  ind.textContent = 'Saved ✓';
  ind.classList.add('show');
  clearTimeout(_savedTimer);
  _savedTimer = setTimeout(() => ind.classList.remove('show'), 1500);
}

// ---------- Backup reminder ----------
function markBackedUp() { try { localStorage.setItem('lastBackupAt', String(Date.now())); } catch (e) { /* ignore */ } }
function backupAgeDays() {
  try {
    const v = parseInt(localStorage.getItem('lastBackupAt') || '', 10);
    return v ? Math.floor((Date.now() - v) / 86400000) : null;
  } catch (e) { return null; }
}

// ---------- Theme / text size ----------
function applyPrefs() {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark';
    document.documentElement.dataset.size = localStorage.getItem('textSize') || 'normal';
  } catch (e) { /* ignore */ }
}
function togglePref(key, a, b) {
  try { localStorage.setItem(key, (localStorage.getItem(key) || a) === a ? b : a); } catch (e) { /* ignore */ }
  applyPrefs();
}
applyPrefs();

// ---------- Range card (printable step sheet) ----------
function printRangeCard(run, recipes, type, lot, firearm) {
  const N = Math.max(type.shotsPerStep || 5, 5);
  let card = document.getElementById('range-card');
  if (card) card.remove();
  card = document.createElement('div');
  card.id = 'range-card';
  const rows = recipes.slice().sort((a, b) => (a.x ?? 0) - (b.x ?? 0)).map((r) =>
    `<tr><td><strong>${esc(Units.xShow(type, r.x))}</strong></td>${Array.from({ length: N }, () => '<td></td>').join('')}<td class="rc-box">☐</td><td></td></tr>`
  ).join('');
  card.innerHTML = `
    <h1>${esc(run.name || type.label)}</h1>
    <p>${esc(type.label)} · ${esc(firearm?.name || '')} · ${esc(lot?.name || '')} · Date: ____________ · Temp: ______ ${esc(Units.label('temp'))}</p>
    <p>${esc(type.xAxis.label)} / shot velocity (${esc(Units.label('velocity'))}). Tick the box if you see any pressure sign on fired brass at that step.</p>
    <table><thead><tr><th>${esc(type.xAxis.label.split(' (')[0])}</th>${Array.from({ length: N }, (_, i) => `<th>#${i + 1}</th>`).join('')}<th>Pressure sign</th><th>Notes</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9">Add steps first.</td></tr>'}</tbody></table>
    <p class="rc-foot">Log-keeping sheet only. It does not suggest or validate any load. Follow a current published manual.</p>`;
  document.body.appendChild(card);
  document.body.classList.add('print-card');
  const done = () => { document.body.classList.remove('print-card'); card.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

// ---------- Shortcuts ----------
function showShortcuts() {
  if (document.querySelector('.shortcuts-modal')) return;
  const overlay = el(`
    <div class="modal-overlay shortcuts-modal"><div class="modal">
      <h3>Keyboard shortcuts</h3>
      <table class="shortcut-table">
        <tr><td><kbd>/</kbd></td><td>Search</td></tr>
        <tr><td><kbd>?</kbd></td><td>This list</td></tr>
        <tr><td><kbd>[</kbd> / <kbd>]</kbd></td><td>Previous / next step (on a step page)</td></tr>
        <tr><td><kbd>Enter</kbd></td><td>Next velocity box (and add a shot after the last one)</td></tr>
        <tr><td><kbd>Esc</kbd></td><td>Close a dialog</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>Undo last point on a photo</td></tr>
        <tr><td>Paste</td><td>Paste a list of velocities into any velocity box</td></tr>
      </table>
      <div class="modal-actions"><button class="btn primary cancel">Close</button></div>
    </div></div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay, { submitSelector: '.cancel' });
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
}

document.addEventListener('keydown', (e) => {
  // Escape closes the top dialog even if focus hasn't landed inside it yet.
  if (e.key === 'Escape') {
    const overlays = document.querySelectorAll('.modal-overlay');
    const top = overlays[overlays.length - 1];
    if (top && !top.dataset.blocking && !top.contains(document.activeElement)) {
      const c = top.querySelector('.cancel');
      if (c) c.click(); else top.remove();
    }
    return;
  }
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
    const b = document.querySelector('[data-action="undo"]');
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.modal-overlay')) return;
  if (e.key === '?') { e.preventDefault(); showShortcuts(); }
  else if (e.key === '/') {
    const s = document.querySelector('.sidebar-search-input');
    if (s) { e.preventDefault(); s.focus(); }
  } else if (e.key === ']') { document.getElementById('nav-next-step')?.click(); }
  else if (e.key === '[') { document.getElementById('nav-prev-step')?.click(); }
});

// ---------- Sample data (clearly fictional) ----------
async function loadSampleData() {
  const firearm = { id: DB.uid(), name: 'SAMPLE rifle (delete me)', caliber: 'Sample', barrelLength: 24, twist: '', startingRoundCount: 0, notes: 'Fictional sample data to explore the app. Not a load.' };
  const lot = { id: DB.uid(), firearmId: firearm.id, name: 'SAMPLE lot (fictional numbers)', dateLoaded: new Date().toISOString().slice(0, 10), notes: 'Fictional. Not a load.' };
  const run = { id: DB.uid(), lotId: lot.id, testType: 'satterlee', name: 'SAMPLE ladder (fictional numbers, not a load)', defaults: {}, publishedDefaults: {} };
  const ops = [{ op: 'put', store: 'firearms', record: firearm }, { op: 'put', store: 'lots', record: lot }, { op: 'put', store: 'testRuns', record: run }];
  const vels = [2610, 2652, 2688, 2701, 2706, 2711, 2748, 2791];
  vels.forEach((v, i) => {
    const r = seedNewRecipe(run, 10 + i * 0.5);
    r.notes = 'SAMPLE';
    ops.push({ op: 'put', store: 'recipes', record: r });
    ops.push({ op: 'put', store: 'shots', record: { id: DB.uid(), recipeId: r.id, velocity: v, excluded: false, order: 0 } });
  });
  // A second, multi-shot sample so the shot-string and temperature charts have something to show.
  const tempRun = { id: DB.uid(), lotId: lot.id, testType: 'tempSensitivity', name: 'SAMPLE temperature test (fictional numbers, not a load)', defaults: {}, publishedDefaults: {} };
  ops.push({ op: 'put', store: 'testRuns', record: tempRun });
  [[20, [2561, 2570, 2558, 2566, 2563]], [45, [2590, 2601, 2587, 2596, 2594]], [70, [2622, 2630, 2619, 2634, 2626]], [95, [2655, 2661, 2652, 2668, 2659]]].forEach(([t, list]) => {
    const r = seedNewRecipe(tempRun, t);
    r.notes = 'SAMPLE';
    ops.push({ op: 'put', store: 'recipes', record: r });
    list.forEach((v, i) => ops.push({ op: 'put', store: 'shots', record: { id: DB.uid(), recipeId: r.id, velocity: v, excluded: false, order: i } }));
  });
  await DB.batch(ops);
  goto('#/testrun/' + run.id);
  toast('Sample data added. All numbers are fictional. Delete the sample rifle from its page when you\u2019re done.', { ms: 7000 });
}

window.addEventListener('db-saved', flashSaved);

// Draws a Chart.js chart once its canvas is part of the page. Nodes built from a <template>
// (see el() in app.js) belong to an inert document until they are attached, and Chart.js
// needs a live window to measure the canvas ("reading 'getComputedStyle'" otherwise).
// Returns a handle with destroy(), so callers can treat it like a Chart instance.
// Chart colors that follow the active theme (light or dark), read from the CSS variables.
function chartTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
  return { text: v('--text', '#e8e4da'), dim: v('--text-dim', '#c9c4b6'), line: v('--line', '#3a3a35'), brass: v('--brass', '#b8863b') };
}
function chartAxis(t, title) {
  return { title: { display: !!title, text: title, color: t.dim }, ticks: { color: t.dim }, grid: { color: t.line } };
}
function makeChart(canvas, config) {
  const handle = { inst: null, cancelled: false, destroy() { this.cancelled = true; if (this.inst) { try { this.inst.destroy(); } catch (e) { /* ignore */ } this.inst = null; } } };
  const build = (tries) => {
    if (handle.cancelled) return;
    if (!canvas.isConnected && tries > 0) { requestAnimationFrame(() => build(tries - 1)); return; }
    try { handle.inst = new Chart(canvas, config); } catch (err) {
      const p = document.createElement('p');
      p.className = 'ga-muted';
      p.textContent = 'Chart couldn’t be drawn (' + String((err && err.message) || err) + '). The data table is unaffected.';
      if (canvas.parentNode) canvas.parentNode.replaceChild(p, canvas);
    }
  };
  build(120);
  return handle;
}
