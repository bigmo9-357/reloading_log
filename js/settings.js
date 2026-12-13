// settings.js - the Settings page (units). Stored data never changes with these choices:
// see units.js. Only what is shown and typed is converted.

const UNIT_EXAMPLES = {
  velocity: 2700, weight: 40.5, length: 2.8, temp: 70, altitude: 1000,
};

async function renderSettings() {
  const __rid = startRender();
  const body = el('<div class="body"></div>');
  body.appendChild(el('<h2>Units</h2>'));
  body.appendChild(el(`<p class="blurb">Choose the units you want to see and type in. Your saved data is not changed by this: every number is kept in its original unit and converted only on screen, so you can switch back and forth without losing anything. Charts, tables, the analysis text, exports and printed labels follow your choice.</p>`));

  const form = el('<div class="settings-units"></div>');
  const selects = {};
  Object.keys(Units.DEF).forEach((q) => {
    const row = el(`<label class="settings-row">${esc(Units.NAMES[q])} <select data-q="${q}"></select></label>`);
    const sel = row.querySelector('select');
    Units.options(q).forEach((o) => {
      const opt = document.createElement('option');
      opt.value = o.key; opt.textContent = o.label; sel.appendChild(opt);
    });
    sel.value = Units.prefs[q];
    selects[q] = sel;
    form.appendChild(row);
  });
  body.appendChild(form);

  const presets = el('<div class="ga-mode-row"><button class="btn small" data-preset="us">US units (fps, gr, in, °F)</button> <button class="btn small" data-preset="metric">Metric (m/s, g, mm, °C)</button></div>');
  body.appendChild(presets);

  const example = el('<table class="load-table settings-example"></table>');
  body.appendChild(el('<h3>What it looks like</h3>'));
  body.appendChild(example);
  body.appendChild(el(`<p class="ga-muted">Always check the unit shown next to a box before typing. Grains and grams are very different amounts: 1 g = 15.4 gr. Reload Log shows the unit on every entry box, but it cannot tell which unit you meant to type.</p>`));
  const status = el('<p class="ga-muted" role="status"></p>');
  body.appendChild(status);

  function chosen() { const p = {}; Object.keys(selects).forEach((q) => { p[q] = selects[q].value; }); return p; }
  function drawExample() {
    const keep = Units.prefs;
    Units.use(chosen());
    const rows = [
      ['Velocity', 'velocity'], ['Powder charge', 'weight'], ['Cartridge overall length', 'length'], ['Temperature', 'temp'], ['Altitude', 'altitude'],
    ].map(([name, q]) => `<tr><th>${esc(name)}</th><td>${esc(Units.text(q, UNIT_EXAMPLES[q]))}</td><td class="ga-muted">stored as ${esc(UNIT_EXAMPLES[q] + ' ' + Units.DEF[q][Units.PRESETS.us[q]].label)}</td></tr>`).join('');
    example.innerHTML = rows;
    Units.use(keep);
  }
  async function save() {
    const p = Units.set(chosen());
    try { await DB.setSetting('units', p); } catch (e) { /* the browser copy still works */ }
    drawExample();
    status.textContent = 'Saved. Units are applied everywhere in the app.';
    refreshSidebarForUnits();
    flashSaved();
  }
  Object.values(selects).forEach((s) => s.addEventListener('change', save));
  presets.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const preset = Units.PRESETS[b.dataset.preset];
    Object.keys(preset).forEach((q) => { selects[q].value = preset[q]; });
    save();
  }));
  drawExample();

  if (isStaleRender(__rid)) return;
  mainShell('Settings', '', body);
}

// The sidebar tree has no unit text, so nothing to redraw there today; kept as the single place to hook if that changes.
function refreshSidebarForUnits() {}

// Another computer or browser pointed at the same data folder shares the choice: if this browser has no
// saved choice yet, take the one saved with the data.
async function syncUnitsFromServer() {
  try {
    if (localStorage.getItem('unitPrefs')) return;
    const v = await DB.getSetting('units');
    if (v && typeof v === 'object') Units.set(v);
  } catch (e) { /* offline or not saved yet: keep the defaults */ }
}
