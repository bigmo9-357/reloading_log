// labels.js — printable ammo lot labels.
// Prints what the user entered for the lot, nothing more. It never adds or implies advice
// about the load. Layout geometry is fixed in inches so labels line up on sheet stock.

const Labels = {};

// ---------------------------------------------------------------- pure model (unit-tested)
const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
const fmtNum = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? (d != null ? v.toFixed(d) : String(v)) : '');

// Ordered fields exactly as the label shows them. An empty value stays empty (the label
// draws a write-in line for it).
Labels.model = function (lot) {
  const l = lot || {};
  const join = (...p) => p.filter(has).join(' · ');
  // Stored values are grains and inches; the label prints in the units the person chose (see units.js).
  const U = typeof Units !== 'undefined' ? Units : require('./units.js');
  const charge = typeof l.loadCharge === 'number' && Number.isFinite(l.loadCharge) ? U.text('weight', l.loadCharge) : '';
  const coal = typeof l.loadCoal === 'number' && Number.isFinite(l.loadCoal) ? `COAL ${fmtNum(U.show('length', l.loadCoal), U.decimals('length'))} ${U.label('length')}` : '';
  const cbto = typeof l.loadCbto === 'number' && Number.isFinite(l.loadCbto) ? `CBTO ${fmtNum(U.show('length', l.loadCbto), U.decimals('length'))} ${U.label('length')}` : '';
  const fired = typeof l.brassFiringCount === 'number' && Number.isFinite(l.brassFiringCount) ? `${l.brassFiringCount}× fired before` : '';
  return {
    caliber: (l.caliber || '').trim(),
    lot: (l.name || '').trim(),
    date: (l.dateLoaded || '').trim(),
    bullet: (l.loadBullet || '').trim(),
    powder: join(l.loadPowder, charge),
    primer: (l.loadPrimer || '').trim(),
    brass: join(l.loadHeadstamp && `HS ${String(l.loadHeadstamp).trim()}`, l.loadBrass, fired),
    dims: join(coal, cbto),
    notes: (l.loadOther || '').trim(),
  };
};

Labels.SIZES = {
  '2x4': { name: '2 × 4 in sheet labels (10 per page, Avery 5163 layout)', cols: 2, rows: 5, w: 4, h: 2, left: 0.15625, top: 0.5, gx: 0.1875, gy: 0, compact: false, border: false },
  '1x2.625': { name: '1 × 2⅞ in sheet labels (30 per page, Avery 5160 layout)', cols: 3, rows: 10, w: 2.625, h: 1, left: 0.1875, top: 0.5, gx: 0.125, gy: 0, compact: true, border: false },
  plain: { name: 'Plain paper, 4 × 2 in labels with cut lines (10 per page)', cols: 2, rows: 5, w: 4, h: 2, left: 0.15625, top: 0.5, gx: 0.1875, gy: 0, compact: false, border: true },
};
Labels.REMINDER = 'Handload — verify against current published data.';

// Cells for a print job: lots expanded by copies, preceded by `skip` empty positions, grouped into pages.
Labels.layout = function (lots, { size = '2x4', copies = 1, skip = 0 } = {}) {
  const sz = Labels.SIZES[size] || Labels.SIZES['2x4'];
  const per = sz.cols * sz.rows;
  const cells = [];
  const s = Math.max(0, Math.min(per - 1, Math.floor(Number(skip) || 0)));
  for (let i = 0; i < s; i++) cells.push(null);
  const c = Math.max(1, Math.min(100, Math.floor(Number(copies) || 1)));
  lots.forEach((lot) => { for (let i = 0; i < c; i++) cells.push(lot); });
  const pages = [];
  for (let i = 0; i < cells.length; i += per) pages.push(cells.slice(i, i + per));
  return { pages, per, size: sz };
};

if (typeof module !== 'undefined') module.exports = Labels;

// ---------------------------------------------------------------- DOM (browser only)
if (typeof window !== 'undefined') {
  const E = (v) => (typeof esc === 'function' ? esc(v) : String(v ?? ''));

  function blank() { return '<span class="lb-blank"></span>'; }
  function val(v) { return has(v) ? E(v) : blank(); }

  function labelHtml(lot, sz, opts) {
    const m = Labels.model(lot);
    if (sz.compact) {
      return `<div class="lb lb-compact">
        <div class="lb-l1"><b>${val(m.caliber)}</b> <span class="lb-lot">Lot ${val(m.lot)}</span></div>
        <div class="lb-l"><i>Date</i> ${val(m.date)}</div>
        <div class="lb-l"><i>Bullet</i> ${val(m.bullet)}</div>
        <div class="lb-l"><i>Powder</i> ${val(m.powder)}</div>
        <div class="lb-l"><i>Primer</i> ${val(m.primer)}</div>
        <div class="lb-l"><i>Brass</i> ${val(m.brass)}</div>
        <div class="lb-l"><i>Dims</i> ${val(m.dims)}${has(m.notes) ? ' · ' + E(m.notes) : ''}</div>
      </div>`;
    }
    const row = (label, v) => `<div class="lb-row"><span class="lb-k">${label}</span><span class="lb-v">${val(v)}</span></div>`;
    return `<div class="lb">
      <div class="lb-head"><div class="lb-cal">${val(m.caliber)}</div><div class="lb-lotbox"><span class="lb-k">Lot #</span><span class="lb-lot">${val(m.lot)}</span></div></div>
      ${row('Date', m.date)}${row('Bullet', m.bullet)}${row('Powder', m.powder)}${row('Primer', m.primer)}${row('Brass', m.brass)}${row('COAL / CBTO', m.dims)}${row('Notes', m.notes)}
      ${opts.reminder ? `<div class="lb-foot">${E(Labels.REMINDER)}</div>` : ''}
    </div>`;
  }

  // A stack of page elements, each exactly one sheet of US Letter.
  Labels.buildSheet = function (lots, opts = {}) {
    const { pages, size } = Labels.layout(lots, opts);
    const host = document.createElement('div');
    host.className = 'ls-host';
    pages.forEach((cells) => {
      const page = document.createElement('div');
      page.className = 'ls-page' + (size.border ? ' ls-border' : '') + (size.compact ? ' ls-compact' : '');
      page.style.cssText = `padding:${size.top}in 0 0 ${size.left}in;grid-template-columns:repeat(${size.cols},${size.w}in);grid-auto-rows:${size.h}in;column-gap:${size.gx}in;row-gap:${size.gy}in;`;
      cells.forEach((lot) => {
        const cell = document.createElement('div');
        cell.className = 'ls-cell';
        cell.style.cssText = `width:${size.w}in;height:${size.h}in;`;
        if (lot) cell.innerHTML = labelHtml(lot, size, opts);
        page.appendChild(cell);
      });
      host.appendChild(page);
    });
    return host;
  };

  function loadPrefs() { try { return JSON.parse(localStorage.getItem('labelPrefs') || '{}'); } catch (e) { return {}; } }
  function savePrefs(p) { try { localStorage.setItem('labelPrefs', JSON.stringify(p)); } catch (e) { /* ignore */ } }

  Labels.print = function (lots, opts) {
    document.getElementById('label-sheet')?.remove();
    document.getElementById('label-page-style')?.remove();
    const sheet = document.createElement('div');
    sheet.id = 'label-sheet';
    sheet.appendChild(Labels.buildSheet(lots, opts));
    const st = document.createElement('style');
    st.id = 'label-page-style';
    st.textContent = '@page { size: 8.5in 11in; margin: 0; }';
    document.head.appendChild(st);
    document.body.appendChild(sheet);
    document.body.classList.add('print-labels');
    const done = () => { document.body.classList.remove('print-labels'); sheet.remove(); st.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  };

  // lots: the lots to print (one lot from a lot page, or the selection in the ammo table).
  Labels.openDialog = function (lots) {
    if (!lots || !lots.length) return;
    const prefs = loadPrefs();
    const sizeOpts = Object.entries(Labels.SIZES).map(([k, s]) => `<option value="${k}" ${k === (prefs.size || '2x4') ? 'selected' : ''}>${E(s.name)}</option>`).join('');
    const overlay = el(`
      <div class="modal-overlay label-modal"><div class="modal label-dialog">
        <h3>Print lot label${lots.length > 1 ? 's' : ''}</h3>
        <p class="ga-muted">${lots.length === 1 ? E(lots[0].name || 'Unnamed lot') : lots.length + ' lots'}. Blank fields print as a write-in line. Print at 100% / actual size.</p>
        <label>Label size <select class="lb-size">${sizeOpts}</select></label>
        <label>Copies of each label <input type="number" class="lb-copies" min="1" max="100" step="1" value="${E(prefs.copies || 1)}"></label>
        <label>Skip this many labels on the first sheet (reusing a part-used sheet) <input type="number" class="lb-skip" min="0" max="29" step="1" value="${E(prefs.skip || 0)}"></label>
        <label class="inline-check lb-rem-wrap"><input type="checkbox" class="lb-reminder" ${prefs.reminder === false ? '' : 'checked'}> Add a handload reminder line (larger labels)</label>
        <div class="lb-preview-wrap" aria-label="Label preview"></div>
        <p class="ga-muted lb-count"></p>
        <div class="modal-actions"><button class="btn ghost cancel">Cancel</button><button class="btn primary save">Print</button></div>
      </div></div>`);
    document.body.appendChild(overlay);
    wireModalKeyboard(overlay);
    const q = (c) => overlay.querySelector(c);
    const read = () => ({ size: q('.lb-size').value, copies: parseInt(q('.lb-copies').value, 10) || 1, skip: parseInt(q('.lb-skip').value, 10) || 0, reminder: q('.lb-reminder').checked });
    function refresh() {
      const o = read();
      const { pages, size } = Labels.layout(lots, o);
      q('.lb-reminder').closest('label').style.display = size.compact ? 'none' : '';
      const wrap = q('.lb-preview-wrap');
      wrap.innerHTML = '';
      const one = Labels.buildSheet([lots[0]], { size: o.size, copies: 1, skip: 0, reminder: o.reminder });
      const cell = one.querySelector('.ls-cell');
      cell.style.cssText = `width:${size.w}in;height:${size.h}in;`;
      cell.classList.add('lb-preview' + (size.border ? ' ls-border-cell' : ''));
      wrap.appendChild(cell);
      const labels = pages.reduce((a, p) => a + p.filter(Boolean).length, 0);
      q('.lb-count').textContent = `${labels} label${labels === 1 ? '' : 's'} on ${pages.length} page${pages.length === 1 ? '' : 's'}.` + (lots.length > 1 ? ' Preview shows the first lot.' : '');
    }
    ['.lb-size', '.lb-copies', '.lb-skip', '.lb-reminder'].forEach((c) => q(c).addEventListener('input', refresh));
    q('.cancel').addEventListener('click', () => overlay.remove());
    q('.save').addEventListener('click', () => {
      const o = read(); savePrefs(o); overlay.remove(); Labels.print(lots, o);
    });
    refresh();
  };
}
