// components.js - component inventory: the powders, bullets, primers and brass you have, with the
// manufacturer's lot number and how much you received. Pick them from drop-downs when you build a lot
// or a test. Record keeping only: nothing here suggests, ranks or validates a load.
//
// Stored in the 'components' store: { id, kind, name, maker, details, lotNumber, quantity, unit,
// acquired, notes, retired }. A lot links to the components it was built from with
// powderComponentId / bulletComponentId / primerComponentId / brassComponentId (set when picked from a list).

const COMP_KINDS = [
  { key: 'powder', label: 'Powder', plural: 'Powders', link: 'powderComponentId', lotField: 'powderLot', nameField: 'loadPowder',
    nameHint: 'e.g. Hodgdon Varget', detailsHint: 'e.g. extruded rifle powder, 8 lb jug', units: ['lb', 'oz', 'kg', 'g'] },
  { key: 'bullet', label: 'Bullet', plural: 'Bullets', link: 'bulletComponentId', lotField: 'bulletLot', nameField: 'loadBullet',
    nameHint: 'e.g. Sierra MatchKing 168 gr HPBT', detailsHint: 'e.g. .308 diameter, 100 count box', units: ['pcs'] },
  { key: 'primer', label: 'Primer', plural: 'Primers', link: 'primerComponentId', lotField: 'primerLot', nameField: 'loadPrimer',
    nameHint: 'e.g. CCI BR-2 large rifle match', detailsHint: 'e.g. 1000 count brick', units: ['pcs'] },
  { key: 'brass', label: 'Brass', plural: 'Brass', link: 'brassComponentId', lotField: 'brassLot', nameField: 'loadBrass',
    nameHint: 'e.g. Lapua .308 Win', detailsHint: 'e.g. headstamp, annealed, sorted by weight', units: ['pcs'] },
];

const Components = (() => {
  const kindOf = (key) => COMP_KINDS.find((k) => k.key === key) || COMP_KINDS[0];
  // grains per unit of powder weight
  const GRAINS_PER = { lb: 7000, oz: 437.5, kg: 15432.358352941, g: 15.432358352941 };
  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  // Estimated use, worked out from the lots that were built from this component:
  //   powder: charge x rounds loaded, converted to the unit the stock was entered in
  //   bullets and primers: rounds loaded
  //   brass: not counted (brass is reused, so a loading does not use it up)
  // It is arithmetic on what you entered, not a measurement: spills, scrap, test pieces and
  // rounds not logged are not in it.
  function estimateUsed(comp, lots) {
    const k = kindOf(comp.kind);
    const linked = (lots || []).filter((l) => l[k.link] === comp.id);
    const out = { lots: linked.length, used: null, remaining: null, unit: comp.unit || k.units[0], incomplete: 0, counted: comp.kind !== 'brass' };
    if (!out.counted || !linked.length) { if (out.counted) out.used = 0; return finish(comp, out); }
    let total = 0;
    for (const l of linked) {
      if (!num(l.roundsLoaded)) { out.incomplete++; continue; }
      if (comp.kind === 'powder') {
        if (!num(l.loadCharge)) { out.incomplete++; continue; }
        total += (l.loadCharge * l.roundsLoaded) / (GRAINS_PER[out.unit] || GRAINS_PER.lb);
      } else total += l.roundsLoaded;
    }
    out.used = total;
    return finish(comp, out);
  }
  function finish(comp, out) {
    if (out.used !== null && num(comp.quantity)) out.remaining = comp.quantity - out.used;
    return out;
  }
  // Short text for a number of stock units: more decimals for small powder weights.
  function fmtQty(v, unit) {
    if (!num(v)) return '—';
    const dp = unit === 'pcs' ? 0 : Math.abs(v) < 10 ? 2 : 1;
    return `${(Math.round(v * 10 ** dp) / 10 ** dp).toFixed(dp)} ${unit}`;
  }
  // Drop-down text for one component.
  function optionLabel(c) { return c.lotNumber ? `${c.name} · lot ${c.lotNumber}` : c.name; }

  return { kindOf, estimateUsed, fmtQty, optionLabel, GRAINS_PER };
})();

if (typeof module !== 'undefined') module.exports = { Components, COMP_KINDS };

// ---------------------------------------------------------------------------------------------
// Everything below needs the browser (DOM and app.js helpers).
if (typeof document !== 'undefined') {
  // Components available to pick from, for one kind. A retired component stays listed only if the
  // thing being edited already points at it.
  async function loadComponents(kind, keepId) {
    const all = await DB.getAll('components');
    return all.filter((c) => (!kind || c.kind === kind) && (!c.retired || c.id === keepId))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || String(a.lotNumber || '').localeCompare(String(b.lotNumber || '')));
  }

  // A drop-down of inventory items. Empty string when there is nothing to pick from.
  function componentSelectHtml(items, cls, label, selectedId) {
    if (!items.length) return '';
    const opts = items.map((c) => `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${esc(Components.optionLabel(c))}</option>`).join('');
    return `<select class="comp-pick ${cls}" aria-label="${esc(label)}"><option value="">— pick from your inventory —</option>${opts}</select>`;
  }

  // Choosing an item fills the text box (and the manufacturer lot box, when given); typing in the text
  // box afterwards un-picks it, so the link never claims more than the text says.
  function wireComponentPick(root, selectSel, textSel, lotSel, items) {
    const sel = root.querySelector(selectSel);
    if (!sel) return;
    const text = root.querySelector(textSel);
    const lot = lotSel ? root.querySelector(lotSel) : null;
    sel.addEventListener('change', () => {
      const c = items.find((x) => x.id === sel.value);
      if (!c) return;
      text.value = c.name;
      if (lot) lot.value = c.lotNumber || '';
      text.dispatchEvent(new Event('input', { bubbles: true }));
      sel.value = c.id; // the input event above un-picks; re-pick it
    });
    text.addEventListener('input', (e) => { if (e.isTrusted) sel.value = ''; });
  }

  // ---------- Inventory page ----------
  async function renderComponents() {
    const __rid = startRender();
    const [all, lots] = await Promise.all([DB.getAll('components'), DB.getAll('lots')]);
    const body = el('<div class="body"></div>');
    body.appendChild(el(`<p class="blurb">Your powders, bullets, primers and brass, with the manufacturer’s lot number and how much you received. Items you add here show up as drop-downs when you build a lot or a test run, and picking one fills in the name and lot number for you. Used and remaining amounts are estimates from the lots you built from an item (powder: charge × rounds loaded; bullets and primers: rounds loaded). Spills, scrap and unlogged rounds are not in them. Brass is not counted because it is reused. This is a record of what you have, not advice about any load.</p>`));

    const bar = el('<div class="ammo-filters"></div>');
    const kindSel = el(`<select class="comp-kind-filter" aria-label="Show"><option value="">All kinds</option>${COMP_KINDS.map((k) => `<option value="${k.key}">${esc(k.plural)}</option>`).join('')}</select>`);
    const q = el('<input type="search" class="comp-filter" placeholder="Filter by name, maker or lot number">');
    const retired = el('<label class="checkbox-row"><input type="checkbox" class="comp-show-retired"> Show retired</label>');
    const addBtn = el('<button class="btn primary comp-add">+ Add component</button>');
    const csvBtn = el('<button class="btn small comp-csv">Export CSV</button>');
    [kindSel, q, retired, addBtn, csvBtn].forEach((n) => bar.appendChild(n));
    body.appendChild(bar);
    const wrap = el('<div></div>');
    body.appendChild(wrap);

    const rowsFor = () => {
      const f = q.value.trim().toLowerCase();
      return all.filter((c) => (!kindSel.value || c.kind === kindSel.value) && (retired.querySelector('input').checked || !c.retired)
        && (!f || [c.name, c.maker, c.lotNumber, c.details].some((v) => v && String(v).toLowerCase().includes(f))))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    };
    function draw() {
      const rows = rowsFor();
      wrap.innerHTML = '';
      if (!all.length) { wrap.appendChild(el('<p class="empty">Nothing here yet. Click "+ Add component" for each powder, bullet, primer or brass you keep.</p>')); return; }
      if (!rows.length) { wrap.appendChild(el('<p class="empty">No components match.</p>')); return; }
      const table = el('<table class="data-table comp-table"><thead><tr><th>Kind</th><th>Name</th><th>Details</th><th>Lot #</th><th>Received</th><th>Used (est.)</th><th>Left (est.)</th><th>Lots</th><th></th></tr></thead><tbody></tbody></table>');
      const tb = table.querySelector('tbody');
      rows.forEach((c) => {
        const k = Components.kindOf(c.kind);
        const e = Components.estimateUsed(c, lots);
        const unit = e.unit;
        const usedTxt = !e.counted ? '—' : Components.fmtQty(e.used, unit) + (e.incomplete ? ' *' : '');
        const leftTxt = e.remaining === null ? '—' : Components.fmtQty(e.remaining, unit) + (e.incomplete ? ' *' : '');
        const tr = el(`<tr class="${c.retired ? 'retired' : ''}"><td>${esc(k.label)}</td><td>${esc(c.name)}${c.maker ? `<br><span class="ga-muted">${esc(c.maker)}</span>` : ''}${c.retired ? ' <span class="ga-muted">(retired)</span>' : ''}</td><td>${esc(c.details || '')}</td><td>${esc(c.lotNumber || '')}</td><td>${esc(num(c.quantity) ? Components.fmtQty(c.quantity, unit) : '')}</td><td title="${e.incomplete ? esc(e.incomplete + ' linked lot(s) are missing rounds loaded or a charge, so this is incomplete') : ''}">${esc(usedTxt)}</td><td class="${e.remaining !== null && e.remaining < 0 ? 'low' : ''}">${esc(leftTxt)}</td><td>${e.lots}</td><td><button class="btn small ghost comp-edit">Edit</button></td></tr>`);
        tr.querySelector('.comp-edit').addEventListener('click', () => openComponentForm(c));
        tb.appendChild(tr);
      });
      wrap.appendChild(table);
      if (rows.some((c) => Components.estimateUsed(c, lots).incomplete)) wrap.appendChild(el('<p class="ga-muted">* Some lots linked to this item have no rounds loaded or no charge entered, so the estimate leaves them out.</p>'));
    }
    function num(v) { return typeof v === 'number' && Number.isFinite(v); }
    [kindSel, q, retired.querySelector('input')].forEach((c) => c.addEventListener('input', draw));
    addBtn.addEventListener('click', () => openComponentForm(null, kindSel.value || 'powder'));
    csvBtn.addEventListener('click', () => {
      const rows = [['Kind', 'Name', 'Maker', 'Details', 'Lot #', 'Received', 'Unit', 'Date acquired', 'Used (est.)', 'Left (est.)', 'Retired', 'Notes']];
      rowsFor().forEach((c) => { const e = Components.estimateUsed(c, lots); rows.push([Components.kindOf(c.kind).label, c.name, c.maker || '', c.details || '', c.lotNumber || '', c.quantity ?? '', e.unit, c.acquired || '', e.used === null ? '' : Math.round(e.used * 100) / 100, e.remaining === null ? '' : Math.round(e.remaining * 100) / 100, c.retired ? 'yes' : '', c.notes || '']); });
      downloadCsv(`component-inventory-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    });
    draw();
    if (isStaleRender(__rid)) return;
    mainShell('Component Inventory', '', body);
  }

  function openComponentForm(existing, startKind) {
    const kind0 = existing ? existing.kind : startKind;
    const overlay = el(`
      <div class="modal-overlay">
        <div class="modal">
          <h3>${existing ? 'Edit' : 'Add'} component</h3>
          <label>Kind <select class="c-kind">${COMP_KINDS.map((k) => `<option value="${k.key}" ${k.key === kind0 ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}</select></label>
          <label>Name (what you will pick from the list) <input class="c-name" value="${esc(existing?.name || '')}"></label>
          <label>Maker <input class="c-maker" value="${esc(existing?.maker || '')}"></label>
          <label>Details <input class="c-details" value="${esc(existing?.details || '')}"></label>
          <label>Manufacturer lot number <input class="c-lot" value="${esc(existing?.lotNumber || '')}"></label>
          <label>Quantity received <span class="c-qty-row"><input type="number" min="0" step="any" class="c-qty" value="${esc(existing?.quantity ?? '')}"> <select class="c-unit" aria-label="Unit"></select></span></label>
          <label>Date acquired <input type="date" class="c-date" value="${esc(existing?.acquired || '')}"></label>
          <label>Notes <textarea class="c-notes">${esc(existing?.notes || '')}</textarea></label>
          <label class="checkbox-row"><input type="checkbox" class="c-retired" ${existing?.retired ? 'checked' : ''}> Retired (hide from the drop-downs)</label>
          <p class="comp-err ga-muted" role="alert"></p>
          <div class="modal-actions">
            ${existing ? '<button class="btn ghost danger comp-delete">Delete</button>' : ''}
            <button class="btn ghost cancel">Cancel</button>
            <button class="btn primary save">Save</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(overlay);
    wireModalKeyboard(overlay);
    const kindEl = overlay.querySelector('.c-kind'), unitEl = overlay.querySelector('.c-unit');
    function syncKind() {
      const k = Components.kindOf(kindEl.value);
      overlay.querySelector('.c-name').placeholder = k.nameHint;
      overlay.querySelector('.c-details').placeholder = k.detailsHint;
      const prefer = existing && existing.kind === k.key && existing.unit ? existing.unit : (k.key === 'powder' && Units.prefs.weight === 'g' ? 'kg' : k.units[0]);
      unitEl.innerHTML = k.units.map((u) => `<option value="${u}">${u}</option>`).join('');
      unitEl.value = k.units.includes(prefer) ? prefer : k.units[0];
    }
    kindEl.addEventListener('change', syncKind);
    syncKind();
    overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
    const del = overlay.querySelector('.comp-delete');
    if (del) del.addEventListener('click', async () => {
      const ok = await confirmDialog('Delete this component? Lots built from it keep the name and lot number they already have; they just stop counting toward its used amount.');
      if (!ok) return;
      await DB.del('components', existing.id);
      overlay.remove(); renderComponents();
    });
    overlay.querySelector('.save').addEventListener('click', async () => {
      const name = overlay.querySelector('.c-name').value.trim();
      if (!name) { overlay.querySelector('.comp-err').textContent = 'Give it a name so you can find it in the lists.'; return; }
      const qtyRaw = overlay.querySelector('.c-qty').value;
      const qty = qtyRaw === '' ? null : parseFloat(qtyRaw);
      if (qty !== null && (!Number.isFinite(qty) || qty < 0)) { overlay.querySelector('.comp-err').textContent = 'Quantity must be zero or more.'; return; }
      const obj = existing || { id: DB.uid() };
      Object.assign(obj, {
        kind: kindEl.value, name,
        maker: overlay.querySelector('.c-maker').value.trim(),
        details: overlay.querySelector('.c-details').value.trim(),
        lotNumber: overlay.querySelector('.c-lot').value.trim(),
        quantity: qty, unit: unitEl.value,
        acquired: overlay.querySelector('.c-date').value || null,
        notes: overlay.querySelector('.c-notes').value.trim(),
        retired: overlay.querySelector('.c-retired').checked,
      });
      await DB.put('components', obj);
      overlay.remove(); renderComponents();
    });
  }
  Object.assign(window, { loadComponents, componentSelectHtml, wireComponentPick, renderComponents, openComponentForm });
}
