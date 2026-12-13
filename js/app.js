// app.js — routing + rendering. Hash-based router, no framework/build step.
// Hierarchy: Firearm -> Lot -> Test Run (test type selected here) -> Recipe/step -> Shots

const root = document.getElementById('app');
let chartInstance = null;

const DISCLAIMER_SHORT = 'This app logs and analyzes your own range data. It does not know real chamber pressure and does not validate that any load is safe. Always follow published starting/max data from a current manual, work up in small increments, and watch for pressure signs.';

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const nodes = Array.from(t.content.childNodes).filter((n) => n.nodeType !== 3 || n.textContent.trim() !== '');
  if (nodes.length > 1) {
    // A multi-root template string would otherwise silently lose every node but the
    // first. Wrap instead of dropping content.
    console.warn('el() received a multi-root template; wrapping in a <div>. Prefer a single root element.');
    const wrapper = document.createElement('div');
    nodes.forEach((n) => wrapper.appendChild(n));
    return wrapper;
  }
  return t.content.firstChild;
}

function fmt(n, d = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Number(n).toFixed(d);
}

async function router() {
  try {
    const rid = startRender();
    try { if (location.hash.length > 2) localStorage.setItem('lastHash', location.hash); } catch (e) { /* ignore */ }
    const hash = location.hash.slice(1) || '/';
    const parts = hash.split('/').filter(Boolean);

    // Work out which sidebar nodes should be highlighted/auto-expanded for this route,
    // by walking up from whatever's selected to its ancestors.
    const selected = {};
    if (parts[0] === 'firearm' && parts[1]) {
      selected.firearmId = parts[1];
    } else if (parts[0] === 'lot' && parts[1]) {
      const lot = await DB.get('lots', parts[1]);
      selected.lotId = parts[1];
      if (lot) selected.firearmId = lot.firearmId || '__none';
    } else if (parts[0] === 'testrun' && parts[1]) {
      const run = await DB.get('testRuns', parts[1]);
      selected.testRunId = parts[1];
      if (run) {
        const lot = await DB.get('lots', run.lotId);
        selected.lotId = run.lotId;
        if (lot) selected.firearmId = lot.firearmId || '__none';
      }
    } else if (parts[0] === 'recipe' && parts[1]) {
      const recipe = await DB.get('recipes', parts[1]);
      if (recipe) {
        const run = await DB.get('testRuns', recipe.testRunId);
        selected.testRunId = recipe.testRunId;
        if (run) {
          const lot = await DB.get('lots', run.lotId);
          selected.lotId = run.lotId;
          if (lot) selected.firearmId = lot.firearmId || '__none';
        }
      }
    }
    if (isStaleRender(rid)) return;
    renderSidebarTree(selected);

    if (parts.length === 0) return await renderDashboard();
    if (parts[0] === 'firearm' && parts[1]) return await renderFirearm(parts[1]);
    if (parts[0] === 'lot' && parts[1]) return await renderLot(parts[1]);
    if (parts[0] === 'testrun' && parts[1]) return await renderTestRun(parts[1]);
    if (parts[0] === 'recipe' && parts[1]) return await renderRecipe(parts[1]);
    if (parts[0] === 'sources') return await renderSources();
    if (parts[0] === 'data') return await renderDataPane();
    if (parts[0] === 'settings') return await renderSettings();
    if (parts[0] === 'compare') return await renderComparePane();
    if (parts[0] === 'ammo') return await renderAmmo();
    if (parts[0] === 'components') return await renderComponents();
    await renderDashboard();
  } catch (err) {
    // A render error should never leave the page silently stuck on stale content.
    console.error('Render failed:', err);
    const mainPane = document.getElementById('main-pane');
    if (mainPane) mainPane.innerHTML = `<div class="body"><div class="max-warning"><p>Something went wrong displaying this page (${String(err.message || err)}).</p><p><a href="#/" class="text-link">Return to dashboard \u2192</a></p></div></div>`;
  }
}
window.addEventListener('hashchange', router);

// Setting location.hash to its current value does not fire 'hashchange', which would
// otherwise leave a save-and-return action looking like it silently did nothing. Route
// through this helper anywhere navigation follows a save.
function goto(hash) {
  if (location.hash === hash) router();
  else location.hash = hash;
}

// Render functions are async (they await IndexedDB reads) and can be triggered back-to-back
// (e.g. a same-hash goto() right after a navigation-triggered hashchange render is still in
// flight). Without a guard, a slower older render can finish last and overwrite a newer one
// with stale data. Every render*() function grabs a token at the start and checks it's still
// current immediately before writing to the DOM.
let renderId = 0;
function startRender() { return ++renderId; }
function isStaleRender(token) { return token !== renderId; }

// ---------- Layout: persistent sidebar + main pane ----------
// Desktop-first shell: a firearm/lot/test-run tree stays visible at all times on the left,
// and the right-hand pane swaps content per route. Built once; router() only ever updates
// the tree and pane contents inside it, never tears the shell itself down.
function buildSkeleton() {
  root.innerHTML = '';
  const shellEl = el(`
    <div class="app-shell">
      <nav class="sidebar">
        <div class="sidebar-header">
          <div class="sidebar-title-row">
            <h2 class="sidebar-title"><a href="#/">Reload Log</a></h2>
            <button class="sidebar-collapse-toggle" title="Collapse sidebar">\u276e</button>
          </div>
          <button class="btn small primary" id="sidebar-add-firearm">+ Firearm</button>
          <div class="sidebar-search">
            <input type="search" class="sidebar-search-input" placeholder="Search\u2026">
            <div class="sidebar-search-results"></div>
          </div>
        </div>
        <div class="sidebar-tree" id="sidebar-tree"></div>
        <div class="sidebar-footer" id="sidebar-footer"></div>
      </nav>
      <main class="main-pane" id="main-pane"></main>
    </div>`);
  root.appendChild(shellEl);
  document.getElementById('sidebar-add-firearm').addEventListener('click', () => openFirearmForm());

  const footer = document.getElementById('sidebar-footer');
  footer.appendChild(el('<a href="#/ammo" class="sidebar-footer-link">Ammo Inventory</a>'));
  footer.appendChild(el('<a href="#/components" class="sidebar-footer-link">Component Inventory</a>'));
  footer.appendChild(el('<a href="#/settings" class="sidebar-footer-link">Settings (units)</a>'));
  footer.appendChild(el('<a href="#/data" class="sidebar-footer-link">Data &amp; Storage</a>'));
  footer.appendChild(el('<a href="#/compare" class="sidebar-footer-link">Compare Test Runs</a>'));
  footer.appendChild(el('<a href="#/sources" class="sidebar-footer-link">Published Data Sources</a>'));
  const prefs = el('<div class="sidebar-prefs"><button class="btn small ghost" id="pref-theme" title="Switch light/dark">Theme</button><button class="btn small ghost" id="pref-size" title="Larger text">A+</button><button class="btn small ghost" id="pref-help" title="Keyboard shortcuts (?)">?</button></div>');
  footer.appendChild(prefs);
  prefs.querySelector('#pref-theme').addEventListener('click', () => togglePref('theme', 'dark', 'light'));
  prefs.querySelector('#pref-size').addEventListener('click', () => togglePref('textSize', 'normal', 'large'));
  prefs.querySelector('#pref-help').addEventListener('click', showShortcuts);

  // Sidebar collapse (desktop affordance — reclaim width once data tables get wide)
  const sidebarEl = root.querySelector('.sidebar');
  const collapseBtn = root.querySelector('.sidebar-collapse-toggle');
  const applyCollapsed = (collapsed) => {
    sidebarEl.classList.toggle('collapsed', collapsed);
    collapseBtn.textContent = collapsed ? '\u276f' : '\u276e';
    collapseBtn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  };
  applyCollapsed(localStorage.getItem('sidebarCollapsed') === '1');
  collapseBtn.addEventListener('click', () => {
    const collapsed = !sidebarEl.classList.contains('collapsed');
    applyCollapsed(collapsed);
    localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0');
  });

  // Search across firearms/lots/recipes/sources
  const searchInput = root.querySelector('.sidebar-search-input');
  const searchResults = root.querySelector('.sidebar-search-results');
  let searchDebounce = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    const q = searchInput.value.trim();
    if (!q) { searchResults.innerHTML = ''; searchResults.classList.remove('open'); return; }
    searchDebounce = setTimeout(async () => {
      const matches = await runSearch(q);
      renderSearchResults(searchResults, matches);
    }, 150);
  });
  document.addEventListener('click', (e) => {
    if (!searchResults.contains(e.target) && e.target !== searchInput) {
      searchResults.classList.remove('open');
    }
  });

  // Cross-window awareness: if another tab/window changes the data (or this tab loads
  // data from a linked folder), refresh what's on screen instead of silently drifting.
  if (window.DBBroadcastChannel) {
    window.DBBroadcastChannel.onmessage = () => router();
  }
}

// Which firearm/lot nodes are expanded in the tree. Not persisted across reloads —
// navigating to something inside a collapsed node auto-expands its ancestors instead.
const expandedFirearms = new Set();
const expandedLots = new Set();

async function runSearch(query) {
  const q = query.toLowerCase();
  const matches = [];
  const firearms = await DB.getAll('firearms');
  for (const f of firearms) {
    if ([f.name, f.caliber].some((v) => v && v.toLowerCase().includes(q))) {
      matches.push({ label: f.name, sub: f.caliber || 'Firearm', hash: `#/firearm/${f.id}` });
    }
  }
  const lots = await DB.getAll('lots');
  for (const l of lots) {
    if ([l.name, l.powderLot, l.primerLot, l.bulletLot, l.brassLot, l.caliber, l.loadPowder, l.loadBullet, l.loadPrimer, l.loadBrass, l.location].some((v) => v && v.toLowerCase().includes(q))) {
      matches.push({ label: l.name, sub: 'Lot', hash: `#/lot/${l.id}` });
    }
  }
  const recipes = await DB.getAll('recipes');
  for (const r of recipes) {
    if ([r.primer, r.bullet, r.notes].some((v) => v && v.toLowerCase().includes(q))) {
      matches.push({ label: `${esc(r.primer || '')} ${esc(r.bullet || '')}`.trim() || 'Step', sub: 'Step', hash: `#/recipe/${r.id}` });
    }
  }
  const sources = await DB.getAll('sources');
  for (const s of sources) {
    if ([s.name, s.source].some((v) => v && v.toLowerCase().includes(q))) {
      matches.push({ label: s.name, sub: 'Saved source', hash: '#/sources' });
    }
  }
  return matches.slice(0, 20);
}

function renderSearchResults(container, matches) {
  container.innerHTML = '';
  if (matches.length === 0) {
    container.appendChild(el('<div class="search-result-empty">No matches</div>'));
  } else {
    matches.forEach((m) => {
      container.appendChild(el(`
        <a href="${m.hash}" class="search-result">
          <div class="search-result-label">${esc(m.label)}</div>
          <div class="search-result-sub">${esc(m.sub)}</div>
        </a>`));
    });
  }
  container.classList.add('open');
}

async function renderSidebarTree(selected, autoExpand = true) {
  const treeEl = document.getElementById('sidebar-tree');
  if (!treeEl) return;
  if (autoExpand) {
    if (selected.firearmId) expandedFirearms.add(selected.firearmId);
    if (selected.lotId) expandedLots.add(selected.lotId);
  }

  const firearms = await DB.getAll('firearms');
  const orphanLots = (await DB.getAll('lots')).filter((l) => !l.firearmId);
  treeEl.innerHTML = '';
  if (firearms.length === 0 && orphanLots.length === 0) {
    treeEl.appendChild(el('<p class="tree-empty">No firearms yet. Add one to get started.</p>'));
    return;
  }
  firearms.sort((a, b) => a.name.localeCompare(b.name));
  if (orphanLots.length) firearms.push({ id: '__none', name: 'Ammo (no firearm)', _none: true });
  for (const f of firearms) {
    const isExpanded = expandedFirearms.has(f.id);
    const row = el(`
      <div class="tree-row tree-firearm ${selected.firearmId === f.id && !selected.lotId ? 'active' : ''}">
        <span class="tree-toggle">${isExpanded ? '\u25be' : '\u25b8'}</span>
        <a href="${f._none ? '#/ammo' : '#/firearm/' + f.id}" class="tree-label">${esc(f.name)}</a>
      </div>`);
    treeEl.appendChild(row);
    row.querySelector('.tree-toggle').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (expandedFirearms.has(f.id)) expandedFirearms.delete(f.id); else expandedFirearms.add(f.id);
      renderSidebarTree(selected, false);
    });
    if (!isExpanded) continue;

    const lots = f._none ? orphanLots : await DB.getWhere('lots', 'firearmId', f.id);
    for (const l of lots) {
      const lotExpanded = expandedLots.has(l.id);
      const lotRow = el(`
        <div class="tree-row tree-lot ${selected.lotId === l.id && !selected.testRunId ? 'active' : ''}">
          <span class="tree-toggle">${lotExpanded ? '\u25be' : '\u25b8'}</span>
          <a href="#/lot/${l.id}" class="tree-label">${esc(l.name)}</a>
        </div>`);
      treeEl.appendChild(lotRow);
      lotRow.querySelector('.tree-toggle').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (expandedLots.has(l.id)) expandedLots.delete(l.id); else expandedLots.add(l.id);
        renderSidebarTree(selected, false);
      });
      if (!lotExpanded) continue;

      const runs = await DB.getWhere('testRuns', 'lotId', l.id);
      for (const r of runs) {
        const type = TEST_TYPES[r.testType];
        treeEl.appendChild(el(`
          <div class="tree-row tree-run ${selected.testRunId === r.id ? 'active' : ''}">
            <a href="#/testrun/${r.id}" class="tree-label">${esc(r.name || type?.label || r.testType)}</a>
          </div>`));
      }
    }
  }
}

// Every content-rendering function ends by handing its title/breadcrumb/body here, which
// swaps the main pane's content without touching the sidebar next to it.
function mainShell(title, breadcrumbHtml, bodyNode) {
  const mainPane = document.getElementById('main-pane');
  if (!mainPane) return;
  mainPane.innerHTML = '';
  const header = el(`
    <div class="pane-header">
      ${breadcrumbHtml ? `<div class="breadcrumb">${breadcrumbHtml}</div>` : ''}
      <div class="pane-header-row">
        <h1>${esc(title)}</h1>
        <span id="save-indicator" class="save-indicator no-print"></span><button class="print-btn no-print" title="Print this page">\u2399 Print</button>
      </div>
    </div>`);
  header.querySelector('.print-btn').addEventListener('click', () => window.print());
  mainPane.appendChild(header);
  mainPane.appendChild(bodyNode);
  mainPane.scrollTop = 0;
}

function firearmCrumb(lot, firearm) {
  return lot?.firearmId ? `<a href="#/firearm/${lot.firearmId}">${esc(firearm?.name || 'Firearm')}</a>` : '<a href="#/ammo">Ammo inventory</a>';
}

function disclaimerBanner(text = DISCLAIMER_SHORT) {
  return el(`<div class="disclaimer">\u26a0 ${text}</div>`);
}

function confirmDialog(message) {
  return new Promise((resolve) => {
    const overlay = el(`
      <div class="modal-overlay">
        <div class="modal">
          <h3>Are you sure?</h3>
          <p>${message}</p>
          <div class="modal-actions">
            <button class="btn ghost cancel">Cancel</button>
            <button class="btn danger confirm">Delete</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(overlay);
    overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(false); });
    overlay.querySelector('.confirm').addEventListener('click', () => { overlay.remove(); resolve(true); });
    wireModalKeyboard(overlay, { submitSelector: '.confirm', cancelSelector: '.cancel' });
  });
}

// Desktop-native modal behavior: focus lands on the first field so typing can start
// immediately, Enter submits (except while a textarea has focus, where Enter should just
// add a newline), and Escape cancels — the same conventions any native dialog follows.
function wireModalKeyboard(overlay, { submitSelector = '.save', cancelSelector = '.cancel' } = {}) {
  // With no field to type into (confirm dialogs, info dialogs) focus the safe button so
  // Escape and Enter still work from the keyboard; Enter then activates whatever is focused.
  const firstField = overlay.querySelector('input, textarea, select') || overlay.querySelector(cancelSelector) || overlay.querySelector('button');
  if (firstField) setTimeout(() => firstField.focus(), 0);
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const cancelBtn = overlay.querySelector(cancelSelector);
      if (cancelBtn) cancelBtn.click(); else overlay.remove();
    } else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      const submitBtn = overlay.querySelector(submitSelector);
      if (submitBtn) submitBtn.click();
    }
  });
}

async function getDistinctFieldValues(store, field) {
  const all = await DB.getAll(store);
  const set = new Set();
  all.forEach((r) => { if (r[field]) set.add(r[field]); });
  return Array.from(set).sort();
}

function datalistHtml(id, values) {
  return `<datalist id="${id}">${values.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
}

// ---------- Cascading deletes ----------
async function deleteShotsForRecipe(recipeId) {
  const shots = await DB.getWhere('shots', 'recipeId', recipeId);
  for (const s of shots) await DB.del('shots', s.id);
}
async function deleteRecipeCascade(recipeId) {
  await deleteShotsForRecipe(recipeId);
  await DB.del('recipes', recipeId);
}
async function deleteTestRunCascade(testRunId) {
  const recipes = await DB.getWhere('recipes', 'testRunId', testRunId);
  for (const r of recipes) await deleteRecipeCascade(r.id);
  await DB.del('testRuns', testRunId);
}
async function deleteLotCascade(lotId) {
  const runs = await DB.getWhere('testRuns', 'lotId', lotId);
  for (const r of runs) await deleteTestRunCascade(r.id);
  await DB.del('lots', lotId);
}
async function deleteFirearmCascade(firearmId) {
  const lots = await DB.getWhere('lots', 'firearmId', firearmId);
  for (const l of lots) await deleteLotCascade(l.id);
  await DB.del('firearms', firearmId);
}

// ---------- Dashboard (overview — firearm navigation now lives in the sidebar) ----------
async function renderDashboard() {
  const __rid = startRender();
  const firearms = await DB.getAll('firearms');
  const lots = await DB.getAll('lots');
  const runs = await DB.getAll('testRuns');
  const shots = await DB.getAll('shots');
  const body = el('<div class="body"></div>');
  body.appendChild(disclaimerBanner());

  if (firearms.length === 0) {
    const start = el(`
      <div class="onboarding">
        <h2>Welcome to Reload Log</h2>
        <p class="blurb">Three steps to your first test. Everything stays on this computer.</p>
        <ol class="onboarding-steps">
          <li><strong>Add a firearm</strong> <span class="ga-muted">(name, caliber, barrel)</span></li>
          <li><strong>Add a lot</strong> <span class="ga-muted">(components and date loaded)</span></li>
          <li><strong>Start a test run</strong> <span class="ga-muted">(pick Satterlee, OCW, Ladder\u2026 and only the fields it needs appear)</span></li>
        </ol>
        <div class="ga-mode-row">
          <button class="btn primary" id="ob-add-firearm">+ Add your first firearm</button>
          <button class="btn ghost" id="ob-sample">Explore with sample data</button>
        </div>
        <p class="ga-muted">Sample data is fictional and clearly labeled; delete it from the sample rifle\u2019s page anytime (you can undo).</p>
      </div>`);
    start.querySelector('#ob-add-firearm').addEventListener('click', () => openFirearmForm());
    start.querySelector('#ob-sample').addEventListener('click', () => loadSampleData());
    body.appendChild(start);
  } else {
    body.appendChild(el(`
      <div class="overview-stats">
        <div class="overview-stat"><strong>${firearms.length}</strong><span>firearm${firearms.length === 1 ? '' : 's'}</span></div>
        <div class="overview-stat"><strong>${lots.length}</strong><span>lot${lots.length === 1 ? '' : 's'}</span></div>
        <div class="overview-stat"><strong>${runs.length}</strong><span>test run${runs.length === 1 ? '' : 's'}</span></div>
        <div class="overview-stat"><strong>${shots.filter((s) => typeof s.velocity === 'number').length}</strong><span>shots logged</span></div>
      </div>
    `));
    body.appendChild(el('<p class="blurb">Pick a firearm, lot, or test run from the sidebar to get started.</p>'));
  }

  if (shots.length > 0) {
    const age = backupAgeDays();
    if (age === null || age >= 7) {
      const banner = el(`<div class="backup-banner"><span>${age === null ? 'You haven\u2019t exported a copy yet.' : `Your last exported copy is ${age} days old.`} Your data is saved on this computer with automatic daily backups; an exported copy also keeps one somewhere else, such as a USB drive.</span> <button class="btn small">Export a copy</button> <a class="text-link" href="#/data">Data &amp; Storage</a></div>`);
      banner.querySelector('button').addEventListener('click', async () => { await exportData(); router(); });
      body.appendChild(banner);
    }
  }
  body.appendChild(el('<p class="ga-muted">All data stays on this computer. Backups are made automatically each day; see Data & Storage for where they are kept.</p>'));

  if (isStaleRender(__rid)) return;
  mainShell('Reload Log', '', body);
}

function openFirearmForm(existing) {
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>${existing ? 'Edit' : 'Add'} Firearm</h3>
        <label>Name <input class="f-name" value="${esc(existing?.name || '')}" placeholder="e.g. 6.5 CM Hunter"></label>
        <label>Caliber <input class="f-cal" value="${esc(existing?.caliber || '')}"></label>
        <label>Barrel length (${esc(Units.label('length'))}) <input type="number" step="any" class="f-barrel" value="${esc(Units.input('length', existing?.barrelLength))}"></label>
        <label>Twist rate <input class="f-twist" value="${esc(existing?.twist || '')}" placeholder="e.g. 1:8"></label>
        <label>Rounds fired on this barrel before using this app <input type="number" min="0" step="1" class="f-starting-rounds" value="${esc(existing?.startingRoundCount ?? '')}" placeholder="e.g. 0"></label>
        <label>Notes <textarea class="f-notes">${esc(existing?.notes || '')}</textarea></label>
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Save</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const obj = existing || { id: DB.uid() };
    obj.name = overlay.querySelector('.f-name').value.trim() || 'Unnamed Firearm';
    obj.caliber = overlay.querySelector('.f-cal').value.trim();
    obj.barrelLength = Units.read('length', overlay.querySelector('.f-barrel').value) || null;
    obj.twist = overlay.querySelector('.f-twist').value.trim();
    const startingRaw = overlay.querySelector('.f-starting-rounds').value;
    obj.startingRoundCount = startingRaw === '' ? 0 : parseInt(startingRaw, 10);
    obj.notes = overlay.querySelector('.f-notes').value.trim();
    await DB.put('firearms', obj);
    overlay.remove();
    router();
  });
}

// Walks Firearm -> Lot -> Test Run -> Recipe to gather every recipe belonging to a firearm.
// Several firearm-level views (favorites, barrel life) need this same traversal.
async function getRecipesForFirearm(firearmId) {
  const lots = await DB.getWhere('lots', 'firearmId', firearmId);
  const runs = [];
  for (const l of lots) runs.push(...(await DB.getWhere('testRuns', 'lotId', l.id)));
  const recipes = [];
  for (const r of runs) {
    const stepRecipes = await DB.getWhere('recipes', 'testRunId', r.id);
    stepRecipes.forEach((rec) => recipes.push({ ...rec, _testRun: r }));
  }
  return { lots, runs, recipes };
}

async function favoriteLoadsSection(firearmId) {
  const { recipes } = await getRecipesForFirearm(firearmId);
  const favorites = recipes.filter((r) => r.isFavorite);
  if (favorites.length === 0) return null;
  const wrap = el('<div></div>');
  wrap.appendChild(el('<h2>Favorite Loads</h2>'));
  const list = el('<div class="card-list"></div>');
  for (const r of favorites) {
    const type = TEST_TYPES[r._testRun.testType];
    const shots = await DB.getWhere('shots', 'recipeId', r.id);
    const vstats = Stats.velocityStats(shots);
    list.appendChild(el(`
      <a href="#/recipe/${r.id}" class="card">
        <div class="card-title">\u2605 ${esc(xText(type, r.x))}${esc(r.primer ? ' \u00b7 ' + r.primer : '')}${esc(r.bullet ? ' \u00b7 ' + r.bullet : '')}</div>
        <div class="card-sub">${vstats ? `Avg ${fmt(Units.toDisplay('velocity', vstats.avg))} ${Units.label('velocity')} \u00b7 SD ${fmt(Units.deltaToDisplay('velocity', vstats.sd))}` : 'No velocity data'}</div>
      </a>`));
  }
  wrap.appendChild(list);
  return wrap;
}

async function barrelLifeSection(firearm) {
  const { runs, recipes } = await getRecipesForFirearm(firearm.id);
  const sortedRuns = [...runs].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const startingRounds = firearm.startingRoundCount || 0;
  let cumulative = startingRounds;
  const rows = [];
  for (const run of sortedRuns) {
    const runRecipes = recipes.filter((r) => r._testRun.id === run.id);
    let shotCount = 0;
    let allShots = [];
    for (const rec of runRecipes) {
      const shots = await DB.getWhere('shots', 'recipeId', rec.id);
      shotCount += shots.filter((s) => typeof s.velocity === 'number').length;
      allShots = allShots.concat(shots);
    }
    cumulative += shotCount;
    const vstats = Stats.velocityStats(allShots);
    rows.push({ name: run.name || TEST_TYPES[run.testType]?.label || run.testType, shotCount, cumulative, avg: vstats?.avg ?? null });
  }
  const totalLogged = cumulative - startingRounds;
  if (totalLogged === 0 && startingRounds === 0) return null;

  const wrap = el('<div></div>');
  wrap.appendChild(el('<h2>Barrel Life</h2>'));
  wrap.appendChild(el(`<p class="meta-line">${cumulative} total rounds (${startingRounds} before this app${totalLogged ? ' + ' + totalLogged + ' logged here' : ''})</p>`));

  if (rows.length > 0) {
    const table = el(`
      <table class="data-table">
        <thead><tr><th>Test Run</th><th>Shots</th><th>Cumulative Rounds</th><th>Avg Velocity (${Units.label('velocity')})</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.shotCount}</td><td>${r.cumulative}</td><td>${r.avg != null ? fmt(Units.toDisplay('velocity', r.avg)) : '\u2014'}</td></tr>`).join('')}</tbody>
      </table>`);
    wrap.appendChild(table);

    const usableRows = rows.filter((r) => r.avg != null);
    if (usableRows.length >= 2) {
      if (typeof Chart === 'undefined') {
        wrap.appendChild(el('<p class="ga-muted">The chart library (vendor/chart.umd.min.js) failed to load, so this chart cannot be drawn. The table above is unaffected.</p>'));
      } else {
        try {
          const chartWrap = el('<div class="chart-wrap"><canvas></canvas></div>');
          wrap.appendChild(chartWrap);
          if (chartInstance) chartInstance.destroy();
          const ct = chartTheme();
          chartInstance = makeChart(chartWrap.querySelector('canvas'), {
            type: 'line',
            data: {
              datasets: [{
                label: 'Avg velocity vs. cumulative rounds',
                data: usableRows.map((r) => ({ x: r.cumulative, y: Units.show('velocity', r.avg) })),
                borderColor: ct.brass,
                backgroundColor: ct.brass,
                tension: 0.15,
              }],
            },
            options: {
              parsing: false,
              scales: {
                x: { type: 'linear', ...chartAxis(ct, 'Cumulative rounds fired') },
                y: chartAxis(ct, `Velocity (${Units.label('velocity')})`),
              },
              plugins: { legend: { labels: { color: ct.text } } },
            },
          });
        } catch (err) {
          wrap.appendChild(el(`<p class="ga-muted">Chart couldn\u2019t be drawn (${String(err.message || err)}).</p>`));
        }
      }
    }
  }
  return wrap;
}



// ---------- Firearm detail (lots) ----------
async function renderFirearm(id) {
  const __rid = startRender();
  const firearm = await DB.get('firearms', id);
  if (!firearm) return renderDashboard();
  const lots = await DB.getWhere('lots', 'firearmId', id);
  const body = el('<div class="body"></div>');

  const meta = el(`<p class="meta-line">${esc(firearm.caliber || '')} ${firearm.barrelLength ? '\u00b7 ' + Units.text('length', firearm.barrelLength) + ' barrel' : ''} ${firearm.twist ? '\u00b7 ' + firearm.twist : ''}</p>`);
  body.appendChild(meta);
  const btnRow = el('<div class="ga-mode-row"></div>');
  const editBtn = el(`<button class="btn small ghost">Edit firearm</button>`);
  editBtn.addEventListener('click', () => openFirearmForm(firearm));
  const deleteBtn = el(`<button class="btn small danger">Delete firearm</button>`);
  deleteBtn.addEventListener('click', async () => {
    const ok = await confirmDialog(`Delete "${esc(firearm.name)}" and every lot, test run, step, and shot logged under it? You can undo right after.`);
    if (!ok) return;
    deleteBtn.disabled = true;
    return deleteWithUndo('firearm', firearm.id, `"${firearm.name}"`, '#/');
    goto('#/');
  });
  btnRow.appendChild(editBtn);
  btnRow.appendChild(deleteBtn);
  body.appendChild(btnRow);

  const favSection = await favoriteLoadsSection(id);
  if (favSection) body.appendChild(favSection);
  const barrelSection = await barrelLifeSection(firearm);
  if (barrelSection) body.appendChild(barrelSection);

  const addBtn = el(`<button class="btn primary">+ Add Lot</button>`);
  addBtn.addEventListener('click', () => openLotForm(id));
  const head = el('<div class="section-head"><h2>Lots</h2></div>');
  head.appendChild(addBtn);
  body.appendChild(head);

  if (lots.length === 0) body.appendChild(el('<p class="empty">No lots yet. A lot groups powder/primer/bullet/brass info together for a set of tests.</p>'));

  const list = el('<div class="card-list"></div>');
  for (const l of lots) {
    const runs = await DB.getWhere('testRuns', 'lotId', l.id);
    const card = el(`
      <a href="#/lot/${l.id}" class="card">
        <div class="card-title">${esc(l.name)}${l.dateLoaded ? ` <span class="card-date">(${l.dateLoaded})</span>` : ''}</div>
        <div class="card-sub">${esc([l.powderLot && 'Powder ' + l.powderLot, l.primerLot && 'Primer ' + l.primerLot, l.bulletLot && 'Bullet ' + l.bulletLot, (l.brassFiringCount ?? null) !== null && l.brassFiringCount + ' firing' + (l.brassFiringCount === 1 ? '' : 's') + ' on brass'].filter(Boolean).join(' \u00b7 '))}</div>
        <div class="card-meta">${runs.length} test run${runs.length === 1 ? '' : 's'}</div>
      </a>`);
    list.appendChild(card);
  }
  body.appendChild(list);

  if (isStaleRender(__rid)) return;
  mainShell(firearm.name, '', body);
}

async function openLotForm(firearmId, existing) {
  const firearmList = (await DB.getAll('firearms')).sort((a, b) => a.name.localeCompare(b.name));
  const selFirearm = existing ? existing.firearmId : firearmId;
  const todayStr = new Date().toISOString().slice(0, 10);
  const [powderVals, primerVals, bulletVals, brassVals] = await Promise.all([
    getDistinctFieldValues('lots', 'powderLot'),
    getDistinctFieldValues('lots', 'primerLot'),
    getDistinctFieldValues('lots', 'bulletLot'),
    getDistinctFieldValues('lots', 'brassLot'),
  ]);
  const [cPowder, cBullet, cPrimer, cBrass] = await Promise.all(COMP_KINDS.map((k) => loadComponents(k.key, existing?.[k.link])));
  const cAny = cPowder.length + cBullet.length + cPrimer.length + cBrass.length > 0;
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>${existing ? 'Edit' : 'Add'} Lot</h3>
        <label>Lot number / name <input class="l-name" value="${esc(existing?.name || '')}" placeholder="your lot number, e.g. 24-0817-A"></label>
        <label>Firearm (optional) <select class="l-firearm"><option value="">\u2014 none / any firearm \u2014</option>${firearmList.map((f) => `<option value="${f.id}" data-cal="${esc(f.caliber || '')}" ${f.id === selFirearm ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
        <details class="lot-load-details" open>
          <summary>How this lot is loaded</summary>
          <label>Caliber <input class="l-caliber" value="${esc(existing?.caliber || '')}"></label>
          ${cAny ? '' : '<p class="ga-muted">Tip: add your powders, bullets, primers and brass under <a href="#/components" class="text-link">Component Inventory</a> and you can pick them from a list here.</p>'}
          <label>Powder ${componentSelectHtml(cPowder, 'l-pick-powder', 'Powder: pick from your inventory', existing?.powderComponentId)}<input class="l-loadpowder" value="${esc(existing?.loadPowder || '')}" placeholder="brand and type"></label>
          <label>Charge (${esc(Units.label('weight'))}) <input type="number" step="any" class="l-loadcharge" value="${esc(Units.input('weight', existing?.loadCharge))}"></label>
          <label>Bullet ${componentSelectHtml(cBullet, 'l-pick-bullet', 'Bullet: pick from your inventory', existing?.bulletComponentId)}<input class="l-loadbullet" value="${esc(existing?.loadBullet || '')}" placeholder="brand, weight, type"></label>
          <label>Primer ${componentSelectHtml(cPrimer, 'l-pick-primer', 'Primer: pick from your inventory', existing?.primerComponentId)}<input class="l-loadprimer" value="${esc(existing?.loadPrimer || '')}"></label>
          <label>Brass (make) ${componentSelectHtml(cBrass, 'l-pick-brass', 'Brass: pick from your inventory', existing?.brassComponentId)}<input class="l-loadbrass" value="${esc(existing?.loadBrass || '')}"></label>
          <label>Headstamp <input class="l-loadheadstamp" value="${esc(existing?.loadHeadstamp || '')}" placeholder="e.g. LC 23"></label>
          <label>COAL (${esc(Units.label('length'))}) <input type="number" step="any" class="l-loadcoal" value="${esc(Units.input('length', existing?.loadCoal))}"></label>
          <label>CBTO (${esc(Units.label('length'))}) <input type="number" step="any" class="l-loadcbto" value="${esc(Units.input('length', existing?.loadCbto))}"></label>
          <label>Notes for the label (crimp, case prep, etc.) <input class="l-loadother" value="${esc(existing?.loadOther || '')}"></label>
        </details>
        <label>Rounds loaded <input type="number" min="0" step="1" class="l-rounds" value="${esc(existing?.roundsLoaded ?? '')}"></label>
        <label>Stored in <input class="l-location" value="${esc(existing?.location || '')}" placeholder="e.g. ammo can 3"></label>
        <label>Date loaded <input type="date" class="l-date" value="${esc(existing?.dateLoaded || (existing ? '' : todayStr))}"></label>
        <label>Powder lot # <input class="l-powder" list="dl-lot-powder" value="${esc(existing?.powderLot || '')}"></label>
        <label>Primer lot # <input class="l-primer" list="dl-lot-primer" value="${esc(existing?.primerLot || '')}"></label>
        <label>Bullet lot # <input class="l-bullet" list="dl-lot-bullet" value="${esc(existing?.bulletLot || '')}"></label>
        <label>Brass lot # <input class="l-brass" list="dl-lot-brass" value="${esc(existing?.brassLot || '')}"></label>
        <label>Firings on this brass before this loading <input type="number" min="0" step="1" class="l-firings" value="${esc(existing?.brassFiringCount ?? '')}" placeholder="e.g. 0 for new brass"></label>
        <label>Cost per round, all components ($) <input type="number" min="0" step="0.01" class="l-cost" value="${esc(existing?.costPerRound ?? '')}" placeholder="optional \u2014 you work this out yourself"></label>
        <label>Notes <textarea class="l-notes">${esc(existing?.notes || '')}</textarea></label>
        ${datalistHtml('dl-lot-powder', powderVals)}
        ${datalistHtml('dl-lot-primer', primerVals)}
        ${datalistHtml('dl-lot-bullet', bulletVals)}
        ${datalistHtml('dl-lot-brass', brassVals)}
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Save</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  wireComponentPick(overlay, '.l-pick-powder', '.l-loadpowder', '.l-powder', cPowder);
  wireComponentPick(overlay, '.l-pick-bullet', '.l-loadbullet', '.l-bullet', cBullet);
  wireComponentPick(overlay, '.l-pick-primer', '.l-loadprimer', '.l-primer', cPrimer);
  wireComponentPick(overlay, '.l-pick-brass', '.l-loadbrass', '.l-brass', cBrass);
  overlay.querySelector('.l-firearm').addEventListener('change', (e) => {
    const cal = e.target.selectedOptions[0]?.dataset.cal;
    const calInput = overlay.querySelector('.l-caliber');
    if (cal && !calInput.value) calInput.value = cal;
  });
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const obj = existing || { id: DB.uid() };
    obj.firearmId = overlay.querySelector('.l-firearm').value || null;
    const q = (c) => overlay.querySelector(c).value.trim();
    const n = (c) => { const v = overlay.querySelector(c).value; return v === '' ? null : parseFloat(v); };
    const nq = (c, quantity) => Units.read(quantity, overlay.querySelector(c).value);
    obj.caliber = q('.l-caliber'); obj.loadPowder = q('.l-loadpowder'); obj.loadCharge = nq('.l-loadcharge', 'weight');
    obj.loadBullet = q('.l-loadbullet'); obj.loadPrimer = q('.l-loadprimer'); obj.loadBrass = q('.l-loadbrass');
    obj.loadCoal = nq('.l-loadcoal', 'length'); obj.loadCbto = nq('.l-loadcbto', 'length'); obj.loadHeadstamp = q('.l-loadheadstamp'); obj.loadOther = q('.l-loadother');
    obj.roundsLoaded = n('.l-rounds'); obj.location = q('.l-location');
    // Links to inventory items (only when one was picked and the text was not changed afterwards).
    const link = (sel) => overlay.querySelector(sel)?.value || null;
    obj.powderComponentId = link('.l-pick-powder'); obj.bulletComponentId = link('.l-pick-bullet');
    obj.primerComponentId = link('.l-pick-primer'); obj.brassComponentId = link('.l-pick-brass');
    obj.name = overlay.querySelector('.l-name').value.trim() || 'Unnamed Lot';
    obj.dateLoaded = overlay.querySelector('.l-date').value || null;
    obj.powderLot = overlay.querySelector('.l-powder').value.trim();
    obj.primerLot = overlay.querySelector('.l-primer').value.trim();
    obj.bulletLot = overlay.querySelector('.l-bullet').value.trim();
    obj.brassLot = overlay.querySelector('.l-brass').value.trim();
    const firingsRaw = overlay.querySelector('.l-firings').value;
    obj.brassFiringCount = firingsRaw === '' ? null : parseInt(firingsRaw, 10);
    const costRaw = overlay.querySelector('.l-cost').value;
    obj.costPerRound = costRaw === '' ? null : parseFloat(costRaw);
    obj.notes = overlay.querySelector('.l-notes').value.trim();
    await DB.put('lots', obj);
    overlay.remove();
    goto(existing ? `#/lot/${obj.id}` : (obj.firearmId ? `#/firearm/${obj.firearmId}` : `#/lot/${obj.id}`));
  });
}

// ---------- Lot detail (test runs) ----------
async function renderLot(id) {
  const __rid = startRender();
  const lot = await DB.get('lots', id);
  if (!lot) return renderDashboard();
  const firearm = await DB.get('firearms', lot.firearmId);
  const runs = await DB.getWhere('testRuns', 'lotId', id);
  const body = el('<div class="body"></div>');

  const metaBits = [
    lot.dateLoaded && `Loaded ${lot.dateLoaded}`,
    (lot.brassFiringCount ?? null) !== null && `${lot.brassFiringCount} firing${lot.brassFiringCount === 1 ? '' : 's'} on brass`,
  ].filter(Boolean);
  if (metaBits.length) body.appendChild(el(`<p class="meta-line">${metaBits.join(' \u00b7 ')}</p>`));
  body.appendChild(lotLoadPanel(lot));
  body.appendChild(await lotRoundsPanel(lot));
  const relatedBox = await relatedLotsSection(lot);
  if (relatedBox) body.appendChild(relatedBox);

  if (lot.costPerRound != null) {
    let totalShots = 0;
    for (const run of runs) {
      const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
      for (const r of recipes) {
        const shots = await DB.getWhere('shots', 'recipeId', r.id);
        totalShots += shots.filter((s) => typeof s.velocity === 'number').length;
      }
    }
    body.appendChild(el(`<p class="meta-line">Cost: $${fmt(lot.costPerRound, 2)}/round \u00d7 ${totalShots} round${totalShots === 1 ? '' : 's'} fired so far = <strong>$${fmt(lot.costPerRound * totalShots, 2)}</strong></p>`));
  }

  const editBtn = el(`<button class="btn small ghost">Edit lot</button>`);
  editBtn.addEventListener('click', () => openLotForm(lot.firearmId, lot));
  const csvBtn = el('<button class="btn small ghost">Export as CSV</button>');
  csvBtn.addEventListener('click', () => exportLotCsv(lot, firearm));
  const labelBtn = el('<button class="btn small">Print label</button>');
  labelBtn.addEventListener('click', () => Labels.openDialog([lot]));
  const deleteBtn = el(`<button class="btn small danger">Delete lot</button>`);
  deleteBtn.addEventListener('click', async () => {
    const ok = await confirmDialog(`Delete "${esc(lot.name)}" and every test run, step, and shot logged under it? You can undo right after.`);
    if (!ok) return;
    deleteBtn.disabled = true;
    return deleteWithUndo('lot', lot.id, `"${lot.name}"`, lot.firearmId ? `#/firearm/${lot.firearmId}` : '#/ammo');
  });
  const btnRow = el('<div class="ga-mode-row"></div>');
  btnRow.appendChild(editBtn);
  btnRow.appendChild(labelBtn);
  btnRow.appendChild(csvBtn);
  btnRow.appendChild(deleteBtn);
  body.appendChild(btnRow);

  const addBtn = el(`<button class="btn primary">+ New Test Run</button>`);
  addBtn.addEventListener('click', () => openTestRunForm(id));
  const head = el('<div class="section-head"><h2>Test Runs</h2></div>');
  head.appendChild(addBtn);
  body.appendChild(head);

  if (runs.length === 0) body.appendChild(el('<p class="empty">No test runs yet. Start one by picking a test protocol (Satterlee, OCW, Ladder, etc).</p>'));

  const list = el('<div class="card-list"></div>');
  runs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  for (const r of runs) {
    const type = TEST_TYPES[r.testType];
    const recipes = await DB.getWhere('recipes', 'testRunId', r.id);
    const card = el(`
      <a href="#/testrun/${r.id}" class="card">
        <div class="card-title">${esc(r.name || type?.label || r.testType)}</div>
        <div class="card-sub">${type?.label || r.testType}</div>
        <div class="card-meta">${recipes.length} step${recipes.length === 1 ? '' : 's'}</div>
      </a>`);
    list.appendChild(card);
  }
  body.appendChild(list);

  if (isStaleRender(__rid)) return;
  mainShell(lot.name, `${firearmCrumb(lot, firearm)}`, body);
}

function openTestRunForm(lotId) {
  const options = Object.entries(TEST_TYPES).map(([k, v]) => `<option value="${esc(k)}">${v.label}</option>`).join('');
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>New Test Run</h3>
        <label>Name <input class="t-name" placeholder="e.g. 178 ELD-M charge ladder, Aug 2026"></label>
        <label>Test type
          <select class="t-type">${options}</select>
        </label>
        <p class="t-blurb"></p>
        <div class="t-checklist"></div>
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Create</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  const sel = overlay.querySelector('.t-type');
  const blurb = overlay.querySelector('.t-blurb');
  const checklist = overlay.querySelector('.t-checklist');
  const updateBlurb = () => {
    const t = TEST_TYPES[sel.value];
    blurb.textContent = t.blurb;
    const photo = t.sharedTarget ? 'One shared target photo for the whole run' : (t.photoRequired ? 'A target photo for each step' : 'No photos needed');
    checklist.innerHTML = `<p class="checklist-title">You\u2019ll enter:</p><ul class="checklist">
      <li>${esc(t.xAxis.label)} for each step (at least ${t.minSteps} steps)</li>
      <li>${t.shotsPerStep} shot${t.shotsPerStep === 1 ? '' : 's'} per step${t.velocityRequired ? ' with velocity from your chronograph' : ' (velocity optional)'}</li>
      <li>${esc(photo)}</li>
      <li>Pressure-sign checks as you go</li></ul>`;
  };
  sel.addEventListener('change', updateBlurb);
  updateBlurb();
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const obj = {
      id: DB.uid(),
      lotId,
      name: overlay.querySelector('.t-name').value.trim(),
      testType: sel.value,
      createdAt: Date.now(),
    };
    await DB.put('testRuns', obj);
    overlay.remove();
    goto(`#/testrun/${obj.id}`);
  });
}

// ---------- Test Run detail (ladder of recipe steps + analysis) ----------
async function renderTestRun(id) {
  const __rid = startRender();
  const run = await DB.get('testRuns', id);
  if (!run) return renderDashboard();
  const lot = await DB.get('lots', run.lotId);
  const firearm = lot ? await DB.get('firearms', lot.firearmId) : null;
  const type = TEST_TYPES[run.testType];
  let recipes = await DB.getWhere('recipes', 'testRunId', id);
  recipes.sort((a, b) => (a.x ?? 0) - (b.x ?? 0));

  const body = el('<div class="body"></div>');
  body.appendChild(el(`<p class="meta-line">${type.label} \u00b7 x-axis: ${type.xAxis.label}</p>`));
  body.appendChild(el(`<p class="blurb">${type.blurb}</p>`));
  const btnRow = el('<div class="ga-mode-row"></div>');
  const csvBtn = el('<button class="btn small ghost">Export as CSV</button>');
  csvBtn.addEventListener('click', () => exportTestRunCsv(run, lot, firearm));
  const deleteRunBtn = el(`<button class="btn small danger">Delete test run</button>`);
  deleteRunBtn.addEventListener('click', async () => {
    deleteRunBtn.disabled = true;
    return deleteWithUndo('testrun', run.id, 'test run', `#/lot/${run.lotId}`);
  });
  const dupRunBtn = el('<button class="btn small ghost">Duplicate test run</button>');
  dupRunBtn.addEventListener('click', () => duplicateRun(run));
  const cardBtn = el('<button class="btn small ghost">Print range card</button>');
  cardBtn.addEventListener('click', () => printRangeCard(run, recipes, type, lot, firearm));
  btnRow.appendChild(csvBtn);
  btnRow.appendChild(dupRunBtn);
  btnRow.appendChild(cardBtn);
  btnRow.appendChild(deleteRunBtn);
  body.appendChild(btnRow);
  body.appendChild(disclaimerBanner('Results below describe patterns in your own data only. They are not a safety recommendation. Always cross-check against a current published manual and watch for pressure signs.'));

  if (type.sharedTarget) {
    body.appendChild(el('<h2>Shared Target Photo</h2>'));
    body.appendChild(el('<p class="blurb">This test fires every charge at one shared target. Upload and calibrate it once here \u2014 each step below will then mark its own shot location on this same image.</p>'));
    body.appendChild(sharedTargetSection(run));
  }

  const defaultsBox = el(`<details class="defaults-details" ${recipes.length === 0 ? 'open' : ''}><summary>Step defaults (primer, bullet, conditions, published data)</summary></details>`);
  defaultsBox.appendChild(el('<p class="blurb">Fill these in once and every new step starts pre-filled. Use "Apply to all existing steps" to update steps already created.</p>'));
  defaultsBox.appendChild(await stepDefaultsSection(run));
  body.appendChild(defaultsBox);

  const addStepBtn = el(`<button class="btn primary">+ Add Step</button>`);
  addStepBtn.addEventListener('click', () => openRecipeForm(id, run.testType, null, run));
  const genLadderBtn = el(`<button class="btn small ghost">+ Generate Ladder</button>`);
  genLadderBtn.addEventListener('click', () => openLadderGeneratorForm(run));
  const head = el('<div class="section-head"><h2>Steps</h2></div>');
  head.appendChild(addStepBtn);
  head.appendChild(genLadderBtn);
  body.appendChild(head);

  const progress = el(`<p class="progress">${recipes.length} of ${type.minSteps}+ recommended steps logged</p>`);
  body.appendChild(progress);

  if (recipes.length === 0) body.appendChild(el('<p class="empty">No steps yet.</p>'));

  if (recipes.length) {
    body.appendChild(el('<h2>Quick velocity entry</h2>'));
    body.appendChild(el('<p class="blurb">Type or paste a whole session here: Enter moves to the next box, and pasting a list of numbers fills across the row and down. Analysis refreshes when you click out of the table. Open a step for notes, photos, and pressure signs.</p>'));
    let gridDirty = false;
    const grid = await buildStepGrid(run, recipes, type, () => { gridDirty = true; });
    grid.addEventListener('focusout', () => {
      setTimeout(() => {
        if (gridDirty && !grid.contains(document.activeElement)) { gridDirty = false; router(); }
      }, 150);
    });
    body.appendChild(grid);
  }

  const stepData = [];
  const list = el('<div class="card-list step-cards"></div>');
  for (const r of recipes) {
    const shots = await DB.getWhere('shots', 'recipeId', r.id);
    const vstats = Stats.velocityStats(shots);
    const unitPoint = type.sharedTarget && r.sharedPoint && run.sharedPhoto
      ? GroupAnalysis.toUnitPoint(r.sharedPoint, run.sharedPhoto.calibPoints, run.sharedPhoto.knownDist)
      : null;
    stepData.push({
      x: r.x,
      recipeId: r.id,
      velocityStats: vstats,
      shots,
      unit: r.photo?.unit || null,
      groupSize: r.photo?.groupSize || null,
      unitPoint,
    });
    const flags = [];
    if (r.pressureSigns && Object.values(r.pressureSigns).some(Boolean)) flags.push('\u26a0 pressure sign noted');
    if (r.aboveMaxAck) flags.push('\u26a0 above published max');
    const card = el(`
      <a href="#/recipe/${r.id}" class="card step-card">
        <div class="card-title">${r.isFavorite ? '\u2605 ' : ''}${esc(r.x == null ? xName(type) + ': —' : xText(type, r.x))}</div>
        <div class="card-sub">${shots.length} shot${shots.length === 1 ? '' : 's'} ${vstats ? (() => { const sv = shownVelocityStats(shots); return `\u00b7 avg ${fmt(sv.avg)} ${Units.label('velocity')} \u00b7 SD ${fmt(sv.sd)} \u00b7 ES ${sv.es}`; })() : ''}</div>
        ${r.photo?.groupSize ? `<div class="card-sub">Group ES: ${r.photo.groupSize.extremeSpread} ${r.photo.unit}</div>` : ''}
        ${type.sharedTarget ? `<div class="card-sub">${r.sharedPoint ? 'Point marked on shared target' : 'No point marked yet'}</div>` : ''}
        ${flags.length ? `<div class="card-flags">${flags.join(' \u00b7 ')}</div>` : ''}
      </a>`);
    list.appendChild(card);
  }
  body.appendChild(list);

  if (recipes.length >= 2) {
    const analysisHead = el('<h2>Analysis</h2>');
    body.appendChild(analysisHead);
    const result = Stats.runAnalysis(run.testType, stepData);
    body.appendChild(el(`<p class="summary-box">${result.summary}</p>`));

    const pressureTimeline = renderPressureTimeline(recipes, type);
    if (pressureTimeline) body.appendChild(pressureTimeline);

    const dataTable = renderAnalysisDataTable(stepData, type, result);
    if (dataTable) {
      body.appendChild(el('<p class="blurb">The data behind that summary, so you can check it yourself. Highlighted rows are the ones the summary above is pointing to.</p>'));
      body.appendChild(dataTable);
    }

    if (type.sharedTarget && run.sharedPhoto?.imageDataUrl) {
      const points = recipes.filter((r) => r.sharedPoint).map((r) => ({ ...r.sharedPoint, label: String(Units.xShow(type, r.x)) }));
      if (points.length) {
        const compositeWrap = el('<div class="chart-wrap"><canvas></canvas></div>');
        body.appendChild(compositeWrap);
        GroupAnalysis.renderComposite(compositeWrap.querySelector('canvas'), run.sharedPhoto, points);
      }
    }

    // Chart picker: several views of the same data, switchable with tabs (see js/charts.js).
    if (window.__chartPanel) window.__chartPanel.rlDestroy();
    window.__chartPanel = null;
    // Charts get a copy converted to the units on screen; the analysis above ran on the stored values.
    const publishedPoints = recipes.filter((r) => r.publishedData?.velocity).map((r) => ({ x: Units.xToChart(type, r.x), y: Units.show('velocity', r.publishedData.velocity) }));
    const chartPanel = Charts.mount({ run, type, stepData: toShownStepData(stepData, type), publishedPoints });
    if (chartPanel) { body.appendChild(chartPanel); window.__chartPanel = chartPanel; }
  }

  if (isStaleRender(__rid)) return;
  mainShell(
    run.name || type.label,
    `${firearmCrumb(lot, firearm)} / <a href="#/lot/${run.lotId}">${esc(lot?.name || 'Lot')}</a>`,
    body
  );
}

function renderPressureTimeline(recipes, type) {
  const sorted = [...recipes].sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
  if (sorted.length < 2) return null;
  const cells = sorted.map((r) => {
    const hasSign = r.pressureSigns && (Object.entries(r.pressureSigns).some(([k, v]) => k !== 'other' && v) || r.pressureSigns.other);
    return `<div class="pressure-cell ${hasSign ? 'flagged' : 'clear'}" title="${esc(type.xAxis.label)}: ${esc(Units.xShow(type, r.x))}${hasSign ? ' \u2014 pressure sign noted' : ''}">
      <span class="pressure-cell-x">${esc(Units.xShow(type, r.x))}</span>
    </div>`;
  }).join('');
  return el(`
    <div class="pressure-timeline">
      <h3>Pressure Signs by Step</h3>
      <div class="pressure-timeline-row">${cells}</div>
    </div>`);
}

function renderAnalysisDataTable(stepData, type, result) {
  const sorted = [...stepData].sort((a, b) => a.x - b.x);
  const xLabel = type.xAxis.label;

  // Every analysis function reports which x-range (or single x) its headline claim is
  // based on, under one of these keys. Pull whichever is present so the matching rows
  // can be highlighted — this is what lets someone check the summary against the data.
  let from = null;
  let to = null;
  if (result.flatRegion) { from = result.flatRegion.from; to = result.flatRegion.to; }
  else if (result.tightCluster) { from = result.tightCluster.from; to = result.tightCluster.to; }
  else if (result.tightestVertical) { from = result.tightestVertical.from; to = result.tightestVertical.to; }
  else if (result.stableRegion) { from = result.stableRegion.from; to = result.stableRegion.to; }
  else if (result.smallestGroup) { from = result.smallestGroup.x; to = result.smallestGroup.x; }
  const inHighlight = (x) => from !== null && x >= from && x <= to;

  let headCols;
  let rowFor;

  if (type.analysis === 'velocityFlatSpot' || type.analysis === 'velocityVsTemp') {
    headCols = [xLabel, 'Shots (n)', `Avg (${Units.label('velocity')})`, 'SD', 'ES', 'Min', 'Max'];
    rowFor = (s) => {
      const v = shownVelocityStats(s.shots);
      return [Units.xShow(type, s.x), v?.n ?? '—', v ? fmt(v.avg) : '—', v ? fmt(v.sd) : '—', v?.es ?? '—', v?.min ?? '—', v?.max ?? '—'];
    };
  } else if (type.analysis === 'groupSizeVsX') {
    headCols = [xLabel, 'Shots', 'Extreme Spread', 'Mean Radius'];
    rowFor = (s) => {
      const g = s.groupSize;
      return [Units.xShow(type, s.x), g?.shotCount ?? '—', g?.extremeSpread ?? '—', g?.meanRadius ?? '—'];
    };
  } else if (type.analysis === 'poiConvergence') {
    headCols = [xLabel, 'Point-of-impact centroid (calibrated units)'];
    rowFor = (s) => {
      const c = s.groupSize?.centroidUnits;
      return [Units.xShow(type, s.x), c ? `(${fmt(c.x, 3)}, ${fmt(c.y, 3)})` : '—'];
    };
  } else if (type.analysis === 'clusterOnSharedTarget' || type.analysis === 'verticalDispersion') {
    headCols = [xLabel, 'Point on shared target (calibrated units)'];
    rowFor = (s) => {
      const p = s.unitPoint;
      return [Units.xShow(type, s.x), p ? `(${fmt(p.x, 3)}, ${fmt(p.y, 3)})` : '—'];
    };
  } else {
    return null; // custom test type — no standard analysis to tabulate
  }

  const rows = sorted.map((s) => {
    const cells = rowFor(s);
    const cls = inHighlight(s.x) ? ' class="highlight-row"' : '';
    return `<tr${cls}>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  }).join('');

  return el(`
    <table class="data-table">
      <thead><tr>${headCols.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`);
}

function sharedTargetSection(run) {
  const wrap = el('<div class="photo-section"></div>');
  if (!run.sharedPhoto?.imageDataUrl) {
    const input = el('<input type="file" accept="image/*" capture="environment" class="photo-input">');
    input.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        run.sharedPhoto = { imageDataUrl: reader.result, calibPoints: [], knownDist: null, unit: 'in' };
        await DB.put('testRuns', run);
        renderTestRun(run.id);
      };
      reader.readAsDataURL(file);
    });
    wrap.appendChild(el('<p class="blurb">Upload the single target photo this whole test will use.</p>'));
    wrap.appendChild(input);
    return wrap;
  }
  const editorContainer = el('<div class="editor-container"></div>');
  wrap.appendChild(editorContainer);
  const replaceBtn = el('<button class="btn small ghost">Replace shared photo (clears all steps\u2019 marked points)</button>');
  replaceBtn.addEventListener('click', async () => {
    run.sharedPhoto = null;
    const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
    for (const r of recipes) { r.sharedPoint = null; await DB.put('recipes', r); }
    await DB.put('testRuns', run);
    renderTestRun(run.id);
  });
  wrap.appendChild(replaceBtn);

  GroupAnalysis.createSharedCalibrationEditor(editorContainer, {
    imageDataUrl: run.sharedPhoto.imageDataUrl,
    existing: run.sharedPhoto,
    onChange: async (data) => {
      run.sharedPhoto = data;
      await DB.put('testRuns', run);
    },
  });
  return wrap;
}

async function stepDefaultsSection(run) {
  run.defaults = run.defaults || {};
  run.publishedDefaults = run.publishedDefaults || {};
  const d = run.defaults;
  const pd = run.publishedDefaults;
  const sources = await DB.getAll('sources');
  const [primerVals, bulletVals] = await Promise.all([
    getDistinctFieldValues('recipes', 'primer'),
    getDistinctFieldValues('recipes', 'bullet'),
  ]);
  const [cPrimers, cBullets] = await Promise.all([loadComponents('primer'), loadComponents('bullet')]);
  const wrap = el('<div class="step-defaults"></div>');
  const sourceOptions = ['<option value="">\u2014 pick a saved source \u2014</option>']
    .concat(sources.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`))
    .join('');
  const form = el(`
    <div class="pd-form">
      <label>Primer ${componentSelectHtml(cPrimers, 'sd-pick-primer', 'Primer: pick from your inventory')}<input class="sd-primer" list="dl-sd-primer" value="${esc(d.primer || '')}"></label>
      <label>Bullet ${componentSelectHtml(cBullets, 'sd-pick-bullet', 'Bullet: pick from your inventory')}<input class="sd-bullet" list="dl-sd-bullet" value="${esc(d.bullet || '')}"></label>
      <label>Seating depth / CBTO note <input class="sd-seating" value="${esc(d.seatingDepthNote || '')}"></label>
      <label>Temp (${esc(Units.label('temp'))}) <input type="number" step="any" class="sd-temp" value="${esc(Units.input('temp', d.envTemp))}"></label>
      <label>Humidity (%) <input type="number" class="sd-hum" value="${esc(d.envHumidity ?? '')}"></label>
      <label>Altitude (${esc(Units.label('altitude'))}) <input type="number" step="any" class="sd-alt" value="${esc(Units.input('altitude', d.envAltitude))}"></label>
      <label>Chronograph model <input class="sd-chrono" value="${esc(d.chronoModel || '')}"></label>
      <h3>Published data defaults</h3>
      <label>Load from a saved source <select class="sd-source-pick">${sourceOptions}</select></label>
      <label>Source (manual/edition/site) <input class="sd-pd-source" value="${esc(pd.source || '')}"></label>
      <label>Data date/edition <input class="sd-pd-date" value="${esc(pd.editionDate || '')}"></label>
      <label>Published test barrel length (${esc(Units.label('length'))}) <input type="number" step="any" class="sd-pd-barrel" value="${esc(Units.input('length', pd.barrelLength))}"></label>
      <label>Published max charge (${esc(Units.label('weight'))}) <input type="number" step="any" class="sd-pd-maxcharge" value="${esc(Units.input('weight', pd.maxCharge))}"></label>
      <label>Published pressure (CUP/PSI) <input class="sd-pd-pressure" value="${esc(pd.pressure || '')}"></label>
      <button class="btn small save-defaults">Save defaults</button>
      <button class="btn small ghost apply-all-defaults" title="Overwrite these fields on every step already in this test run">Apply to all existing steps</button>
      ${datalistHtml('dl-sd-primer', primerVals)}
      ${datalistHtml('dl-sd-bullet', bulletVals)}
    </div>
  `);
  wrap.appendChild(form);
  wireComponentPick(form, '.sd-pick-primer', '.sd-primer', null, cPrimers);
  wireComponentPick(form, '.sd-pick-bullet', '.sd-bullet', null, cBullets);
  form.querySelector('.sd-source-pick').addEventListener('change', (e) => {
    const src = sources.find((s) => s.id === e.target.value);
    if (!src) return;
    form.querySelector('.sd-pd-source').value = src.source || src.name || '';
    form.querySelector('.sd-pd-date').value = src.editionDate || '';
  });
  form.querySelector('.save-defaults').addEventListener('click', async () => {
    run.defaults = {
      primer: form.querySelector('.sd-primer').value.trim(),
      bullet: form.querySelector('.sd-bullet').value.trim(),
      seatingDepthNote: form.querySelector('.sd-seating').value.trim(),
      envTemp: Units.read('temp', form.querySelector('.sd-temp').value),
      envHumidity: parseFloat(form.querySelector('.sd-hum').value) || null,
      envAltitude: Units.read('altitude', form.querySelector('.sd-alt').value),
      chronoModel: form.querySelector('.sd-chrono').value.trim(),
    };
    run.publishedDefaults = {
      source: form.querySelector('.sd-pd-source').value.trim(),
      editionDate: form.querySelector('.sd-pd-date').value.trim(),
      barrelLength: Units.read('length', form.querySelector('.sd-pd-barrel').value) || null,
      maxCharge: Units.read('weight', form.querySelector('.sd-pd-maxcharge').value) || null,
      pressure: form.querySelector('.sd-pd-pressure').value.trim(),
    };
    await DB.put('testRuns', run);
    form.querySelector('.save-defaults').textContent = 'Saved \u2713';
    setTimeout(() => { form.querySelector('.save-defaults').textContent = 'Save defaults'; }, 1200);
  });
  form.querySelector('.apply-all-defaults').addEventListener('click', async () => {
    form.querySelector('.save-defaults').click();
    await new Promise((r) => setTimeout(r, 50));
    const d2 = run.defaults || {};
    const pd2 = run.publishedDefaults || {};
    const ok = await confirmDialog('Copy every filled-in default above onto all existing steps in this test run? Blank defaults are skipped; steps you customized will be overwritten for those fields.');
    if (!ok) return;
    const recs = await DB.getWhere('recipes', 'testRunId', run.id);
    for (const r of recs) {
      ['primer', 'bullet', 'seatingDepthNote', 'envTemp', 'envHumidity', 'envAltitude', 'chronoModel'].forEach((f) => { if (d2[f] !== null && d2[f] !== undefined && d2[f] !== '') r[f] = d2[f]; });
      r.publishedData = r.publishedData || {};
      ['source', 'editionDate', 'barrelLength', 'maxCharge', 'pressure'].forEach((f) => { if (pd2[f] !== null && pd2[f] !== undefined && pd2[f] !== '') r.publishedData[f] = pd2[f]; });
      await DB.put('recipes', r);
    }
    toast(`Updated ${recs.length} step(s).`, { ms: 4000 });
    router();
  });
  return wrap;
}

function openLadderGeneratorForm(run) {
  const type = TEST_TYPES[run.testType];
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>Generate Ladder</h3>
        <p class="blurb">Creates one step for every value from start to end, at the given increment. Existing steps at the same value are left alone.</p>
        <label>Start (${esc(type.xAxis.label)}) <input type="number" step="any" class="lg-start"></label>
        <label>End (${type.xAxis.label}) <input type="number" step="any" class="lg-end"></label>
        <label>Increment <input type="number" step="any" class="lg-step" value="0.5"></label>
        <p class="lg-preview ga-muted"></p>
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Generate</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  const startInput = overlay.querySelector('.lg-start');
  const endInput = overlay.querySelector('.lg-end');
  const stepInput = overlay.querySelector('.lg-step');
  const preview = overlay.querySelector('.lg-preview');
  function computeValues() {
    const start = parseFloat(startInput.value);
    const end = parseFloat(endInput.value);
    const step = parseFloat(stepInput.value);
    if (!isFinite(start) || !isFinite(end) || !isFinite(step) || step <= 0 || end < start) return [];
    const values = [];
    const decimals = Math.max((String(step).split('.')[1] || '').length, (String(start).split('.')[1] || '').length);
    for (let v = start; v <= end + 1e-9; v += step) {
      values.push(parseFloat(v.toFixed(decimals)));
      if (values.length > 200) break;
    }
    return values;
  }
  function updatePreview() {
    const values = computeValues();
    preview.textContent = values.length ? `Will create: ${values.join(', ')}` : 'Enter a valid start, end, and increment.';
  }
  [startInput, endInput, stepInput].forEach((i) => i.addEventListener('input', updatePreview));
  updatePreview();
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const values = computeValues().map((v) => Units.xRead(type, v));
    if (!values.length) return;
    const existing = await DB.getWhere('recipes', 'testRunId', run.id);
    const existingX = new Set(existing.map((r) => r.x));
    for (const v of values) {
      if (existingX.has(v)) continue;
      const obj = seedNewRecipe(run, v);
      await DB.put('recipes', obj);
    }
    overlay.remove();
    goto(`#/testrun/${run.id}`);
  });
}

function seedNewRecipe(run, xValue) {
  const d = run.defaults || {};
  const pd = run.publishedDefaults || {};
  return {
    id: DB.uid(),
    testRunId: run.id,
    x: xValue,
    primer: d.primer || '',
    bullet: d.bullet || '',
    seatingDepthNote: d.seatingDepthNote || '',
    envTemp: d.envTemp ?? null,
    envHumidity: d.envHumidity ?? null,
    envAltitude: d.envAltitude ?? null,
    chronoModel: d.chronoModel || '',
    pressureSigns: {},
    publishedData: {
      source: pd.source || '',
      editionDate: pd.editionDate || '',
      barrelLength: pd.barrelLength ?? null,
      maxCharge: pd.maxCharge ?? null,
      pressure: pd.pressure || '',
    },
  };
}

async function openRecipeForm(testRunId, testType, existing, run) {
  const type = TEST_TYPES[testType];
  const d = (!existing && run?.defaults) || {};
  const [primerVals, bulletVals] = await Promise.all([
    getDistinctFieldValues('recipes', 'primer'),
    getDistinctFieldValues('recipes', 'bullet'),
  ]);
  const [cPrimers, cBullets] = await Promise.all([loadComponents('primer'), loadComponents('bullet')]);
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>${existing ? 'Edit' : 'Add'} Step</h3>
        <label>${esc(type.xAxis.label)} <input type="number" step="any" class="r-x" value="${esc(Units.xInput(type, existing?.x))}"></label>
        <label>Primer ${componentSelectHtml(cPrimers, 'r-pick-primer', 'Primer: pick from your inventory')}<input class="r-primer" list="dl-recipe-primer" value="${esc(existing?.primer ?? d.primer ?? '')}"></label>
        <label>Bullet ${componentSelectHtml(cBullets, 'r-pick-bullet', 'Bullet: pick from your inventory')}<input class="r-bullet" list="dl-recipe-bullet" value="${esc(existing?.bullet ?? d.bullet ?? '')}"></label>
        <label>Seating depth / CBTO note <input class="r-seating" value="${esc(existing?.seatingDepthNote ?? d.seatingDepthNote ?? '')}"></label>
        <label>Notes <textarea class="r-notes">${esc(existing?.notes || '')}</textarea></label>
        ${datalistHtml('dl-recipe-primer', primerVals)}
        ${datalistHtml('dl-recipe-bullet', bulletVals)}
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Save</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  wireComponentPick(overlay, '.r-pick-primer', '.r-primer', null, cPrimers);
  wireComponentPick(overlay, '.r-pick-bullet', '.r-bullet', null, cBullets);
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    const xVal = Units.xRead(type, overlay.querySelector('.r-x').value);
    const obj = existing || (run ? seedNewRecipe(run, xVal) : { id: DB.uid(), testRunId, pressureSigns: {}, publishedData: {} });
    obj.x = xVal;
    obj.primer = overlay.querySelector('.r-primer').value.trim();
    obj.bullet = overlay.querySelector('.r-bullet').value.trim();
    obj.seatingDepthNote = overlay.querySelector('.r-seating').value.trim();
    obj.notes = overlay.querySelector('.r-notes').value.trim();
    await DB.put('recipes', obj);
    overlay.remove();
    goto(existing ? `#/recipe/${obj.id}` : `#/testrun/${testRunId}`);
  });
}

// ---------- Recipe / step detail ----------
async function renderRecipe(id) {
  const __rid = startRender();
  const recipe = await DB.get('recipes', id);
  if (!recipe) return renderDashboard();
  const run = await DB.get('testRuns', recipe.testRunId);
  const lot = run ? await DB.get('lots', run.lotId) : null;
  const firearm = lot ? await DB.get('firearms', lot.firearmId) : null;
  const type = TEST_TYPES[run.testType];
  let shots = await DB.getWhere('shots', 'recipeId', id);
  shots.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const body = el('<div class="body"></div>');
  const btnRow = el('<div class="ga-mode-row"></div>');
  const editBtn = el('<button class="btn small ghost">Edit step details</button>');
  editBtn.addEventListener('click', () => openRecipeForm(recipe.testRunId, run.testType, recipe));
  const favBtn = el(`<button class="btn small star ${recipe.isFavorite ? 'active' : ''}">${recipe.isFavorite ? '\u2605 Best load' : '\u2606 Mark as best load'}</button>`);
  favBtn.addEventListener('click', async () => {
    recipe.isFavorite = !recipe.isFavorite;
    await DB.put('recipes', recipe);
    favBtn.textContent = recipe.isFavorite ? '\u2605 Best load' : '\u2606 Mark as best load';
    favBtn.classList.toggle('active', recipe.isFavorite);
  });
  const dupBtn = el('<button class="btn small ghost">Duplicate step</button>');
  dupBtn.addEventListener('click', () => duplicateStep(recipe));
  const deleteBtn = el('<button class="btn small danger">Delete step</button>');
  deleteBtn.addEventListener('click', async () => {
    deleteBtn.disabled = true;
    return deleteWithUndo('recipe', recipe.id, 'step', `#/testrun/${recipe.testRunId}`);
  });
  btnRow.appendChild(editBtn);
  btnRow.appendChild(favBtn);
  btnRow.appendChild(dupBtn);
  btnRow.appendChild(deleteBtn);
  body.appendChild(btnRow);
  const sibs = (await DB.getWhere('recipes', 'testRunId', recipe.testRunId)).sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
  const myIdx = sibs.findIndex((r) => r.id === recipe.id);
  const navRow = el('<div class="step-nav"></div>');
  if (myIdx > 0) navRow.appendChild(el(`<a id="nav-prev-step" class="btn small ghost" href="#/recipe/${sibs[myIdx - 1].id}" title="Shortcut: [">\u25c2 Previous (${esc(sibs[myIdx - 1].x)})</a>`));
  navRow.appendChild(el(`<span class="ga-muted">Step ${myIdx + 1} of ${sibs.length}</span>`));
  if (myIdx < sibs.length - 1) navRow.appendChild(el(`<a id="nav-next-step" class="btn small primary" href="#/recipe/${sibs[myIdx + 1].id}" title="Shortcut: ]">Next (${esc(Units.xShow(type, sibs[myIdx + 1].x))}) \u25b8</a>`));
  body.appendChild(navRow);
  body.appendChild(el(`<p class="meta-line">${esc(xName(type))}: <strong>${esc(xText(type, recipe.x).slice(xName(type).length + 2))}</strong> ${esc(recipe.primer ? '\u00b7 Primer: ' + recipe.primer : '')} ${esc(recipe.bullet ? '\u00b7 Bullet: ' + recipe.bullet : '')}</p>`));

  // Pressure signs (mandatory-feeling section, always visible)
  body.appendChild(el('<h2>Pressure Signs</h2>'));
  body.appendChild(el('<p class="blurb">Log what you observed on fired brass at this step. This is a record of what you saw — it does not replace a pressure test.</p>'));
  body.appendChild(pressureSignsForm(recipe));

  // Published data comparison
  body.appendChild(el('<h2>Published Data Comparison</h2>'));
  body.appendChild(publishedDataSection(recipe));

  // Velocity / shots
  if (type.velocityRequired || true) {
    body.appendChild(el('<h2>Velocity Data</h2>'));
    body.appendChild(await velocitySection(recipe, shots, type));
  }

  // Photo / group analysis
  if (type.sharedTarget) {
    body.appendChild(el('<h2>Shot Location on Shared Target</h2>'));
    body.appendChild(await sharedPointSection(recipe, run));
  } else if (type.photoRequired) {
    body.appendChild(el('<h2>Target Photo</h2>'));
    body.appendChild(await photoSection(recipe));
  }

  if (isStaleRender(__rid)) return;
  mainShell(
    xText(type, recipe.x),
    `${firearmCrumb(lot, firearm)} / <a href="#/lot/${run?.lotId}">${esc(lot?.name || 'Lot')}</a> / <a href="#/testrun/${recipe.testRunId}">${esc(run?.name || type.label)}</a>`,
    body
  );
}

function pressureSignsForm(recipe) {
  const wrap = el('<div class="pressure-signs"></div>');
  const fields = [
    ['flattenedPrimer', 'Flattened / cratered primer'],
    ['ejectorMark', 'Ejector mark on case head'],
    ['hardBoltLift', 'Hard bolt lift / sticky extraction'],
    ['caseHeadExpansion', 'Case head expansion'],
  ];
  recipe.pressureSigns = recipe.pressureSigns || {};
  fields.forEach(([key, label]) => {
    const row = el(`<label class="checkbox-row"><input type="checkbox" ${recipe.pressureSigns[key] ? 'checked' : ''}> ${label}</label>`);
    row.querySelector('input').addEventListener('change', async (e) => {
      recipe.pressureSigns[key] = e.target.checked;
      await DB.put('recipes', recipe);
    });
    wrap.appendChild(row);
  });
  const other = el(`<label>Other observations <input class="ps-other" value="${esc(recipe.pressureSigns.other || '')}"></label>`);
  other.querySelector('input').addEventListener('change', async (e) => {
    recipe.pressureSigns.other = e.target.value.trim();
    await DB.put('recipes', recipe);
  });
  wrap.appendChild(other);
  return wrap;
}

function publishedDataSection(recipe) {
  const wrap = el('<div class="published-data"></div>');
  recipe.publishedData = recipe.publishedData || {};
  const pd = recipe.publishedData;
  const form = el(`
    <div class="pd-form">
      <label>Source (manual/edition/site) <input class="pd-source" value="${esc(pd.source || '')}" placeholder="e.g. Hornady 10th Ed."></label>
      <label>Data date/edition <input class="pd-date" value="${esc(pd.editionDate || '')}" placeholder="e.g. 2023"></label>
      <label>Published charge weight (${esc(Units.label('weight'))}) <input type="number" step="any" class="pd-charge" value="${esc(Units.input('weight', pd.charge))}"></label>
      <label>Published max charge (${esc(Units.label('weight'))}) <input type="number" step="any" class="pd-maxcharge" value="${esc(Units.input('weight', pd.maxCharge))}"></label>
      <label>Published velocity (${esc(Units.label('velocity'))}) <input type="number" step="any" class="pd-velocity" value="${esc(Units.input('velocity', pd.velocity))}"></label>
      <label>Published test barrel length (${esc(Units.label('length'))}) <input type="number" step="any" class="pd-barrel" value="${esc(Units.input('length', pd.barrelLength))}"></label>
      <label>Published pressure (CUP/PSI) <input class="pd-pressure" value="${esc(pd.pressure || '')}"></label>
      <label>Published primer <input class="pd-primer" value="${esc(pd.primer || '')}" placeholder="what the manual specifies"></label>
      <label>Published bullet <input class="pd-bullet" value="${esc(pd.bullet || '')}" placeholder="what the manual specifies"></label>
      <button class="btn small save-pd">Save published data</button>
    </div>
  `);
  const compareBox = el('<div class="pd-compare"></div>');
  wrap.appendChild(form);
  wrap.appendChild(compareBox);
  const saveBtn = form.querySelector('.save-pd');
  saveBtn.addEventListener('click', async () => {
    pd.source = form.querySelector('.pd-source').value.trim();
    pd.editionDate = form.querySelector('.pd-date').value.trim();
    pd.charge = Units.read('weight', form.querySelector('.pd-charge').value) || null;
    pd.maxCharge = Units.read('weight', form.querySelector('.pd-maxcharge').value) || null;
    pd.velocity = Units.read('velocity', form.querySelector('.pd-velocity').value) || null;
    pd.barrelLength = Units.read('length', form.querySelector('.pd-barrel').value) || null;
    pd.pressure = form.querySelector('.pd-pressure').value.trim();
    pd.primer = form.querySelector('.pd-primer').value.trim();
    pd.bullet = form.querySelector('.pd-bullet').value.trim();
    await DB.put('recipes', recipe);
    renderCompare();
  });

  async function renderCompare() {
    const shots = await DB.getWhere('shots', 'recipeId', recipe.id);
    const vstats = Stats.velocityStats(shots);
    compareBox.innerHTML = '';
    const primerMismatch = pd.primer && recipe.primer && !recipe.primer.toLowerCase().includes(pd.primer.toLowerCase()) && !pd.primer.toLowerCase().includes(recipe.primer.toLowerCase());
    const bulletMismatch = pd.bullet && recipe.bullet && !recipe.bullet.toLowerCase().includes(pd.bullet.toLowerCase()) && !pd.bullet.toLowerCase().includes(recipe.bullet.toLowerCase());
    if (primerMismatch || bulletMismatch) {
      compareBox.appendChild(el(`
        <div class="max-warning">
          <p>\u26a0 Component mismatch: ${primerMismatch ? `this step's primer ("${esc(recipe.primer)}") doesn\u2019t match the published primer ("${esc(pd.primer)}"). ` : ''}${bulletMismatch ? `this step's bullet ("${esc(recipe.bullet)}") doesn\u2019t match the published bullet ("${esc(pd.bullet)}"). ` : ''}Published velocity/pressure data is specific to the components it was tested with \u2014 a different component can shift both.</p>
        </div>`));
    }
    if (pd.maxCharge && recipe.x > pd.maxCharge && !recipe.aboveMaxAck) {
      const warn = el(`
        <div class="max-warning">
          <p>\u26a0 This step's charge (${Units.text('weight', recipe.x)}) is above the published max charge you entered (${Units.text('weight', pd.maxCharge)}).</p>
          <label class="checkbox-row"><input type="checkbox" class="ack-max"> I acknowledge this is outside published data and understand the added risk.</label>
        </div>`);
      warn.querySelector('.ack-max').addEventListener('change', async (e) => {
        recipe.aboveMaxAck = e.target.checked;
        await DB.put('recipes', recipe);
      });
      compareBox.appendChild(warn);
    }
    if (pd.velocity && vstats) {
      const delta = vstats.avg - pd.velocity;
      const pct = (delta / pd.velocity) * 100;
      const barrelNote = pd.barrelLength && recipe.firearmBarrelLength && pd.barrelLength !== recipe.firearmBarrelLength
        ? '<p class="barrel-mismatch-note">Note: published data was tested in a different barrel length than yours — velocity differences may partly reflect that, not just this load.</p>' : '';
      compareBox.appendChild(el(`
        <table class="compare-table">
          <tr><th></th><th>Actual</th><th>Published</th><th>Delta</th></tr>
          <tr><td>Velocity (${Units.label('velocity')})</td><td>${fmt(Units.toDisplay('velocity', vstats.avg))}</td><td>${Units.show('velocity', pd.velocity)}</td><td>${delta >= 0 ? '+' : ''}${fmt(Units.deltaToDisplay('velocity', delta))} (${pct >= 0 ? '+' : ''}${fmt(pct)}%)</td></tr>
        </table>
        ${Math.abs(pct) > 5 ? '<p class="pct-flag">This is more than 5% off published velocity — double check chronograph setup, and treat this as a prompt to look more closely at pressure signs, not as a pressure measurement.</p>' : ''}
        ${barrelNote}
      `));
    }
  }
  renderCompare();
  return wrap;
}

// Chronograph CSV export formats vary a lot (LabRadar, Garmin Xero, MagnetoSpeed, etc.),
// but nearly all either have a header column naming velocity/speed/fps, or are just a
// plain list of numbers. This tries the header case first and falls back to "first
// numeric column", which covers the common exports without hardcoding any one brand.
async function parseChronoCSV(file) {
  const text = await file.text();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const headerCells = lines[0].split(',').map((c) => c.trim().toLowerCase().replace(/["']/g, ''));
  let velCol = headerCells.findIndex((c) => /velocity|speed|fps|m\/s|mps|ft\/s/.test(c));
  let dataLines = lines;
  // If the header names the unit, believe it. Otherwise the numbers are taken to be in the unit shown on screen.
  let unitHint = null;
  if (velCol !== -1) {
    dataLines = lines.slice(1);
    const h = headerCells[velCol];
    if (/m\/s|mps|metre|meter/.test(h)) unitHint = 'mps';
    else if (/fps|ft\/s|feet/.test(h)) unitHint = 'fps';
  } else {
    velCol = 0;
  }
  const values = [];
  for (const line of dataLines) {
    const cells = line.split(',').map((c) => c.trim().replace(/["']/g, ''));
    const num = parseFloat(cells[velCol]);
    if (!Number.isNaN(num) && num > 0) values.push(Units.storedVelocity(num, unitHint));
  }
  return values;
}

async function velocitySection(recipe, shots, type) {
  const wrap = el('<div class="velocity-section"></div>');

  // Pre-create the expected number of blank shot rows for this test type so the user can
  // start typing immediately instead of clicking "+ Add shot" repeatedly.
  if (shots.length === 0 && type?.shotsPerStep > 0) {
    for (let i = 0; i < type.shotsPerStep; i++) {
      const s = { id: DB.uid(), recipeId: recipe.id, velocity: null, excluded: false, order: i };
      await DB.put('shots', s);
      shots.push(s);
    }
  }

  const statsBox = el('<div class="stats-box"></div>');
  wrap.appendChild(statsBox);

  function renderStats() {
    statsBox.innerHTML = '';
    const s = shownVelocityStats(shots);
    if (!s) {
      statsBox.appendChild(el('<p class="ga-muted">No velocity data yet.</p>'));
      return;
    }
    if (s.n < 5) statsBox.appendChild(el(`<p class="low-n-warning">Only ${s.n} shot(s) — stats will firm up with 5+ for a more reliable SD/ES.</p>`));
    statsBox.appendChild(el(`
      <div class="ga-stats">
        <span>n = <strong>${s.n}</strong></span>
        <span>Avg <strong>${fmt(s.avg)}</strong> ${esc(Units.label('velocity'))}</span>
        <span>SD <strong>${fmt(s.sd)}</strong></span>
        <span>ES <strong>${s.es}</strong></span>
        <span>Min ${s.min} / Max ${s.max}</span>
      </div>`));
  }
  renderStats();

  const list = el('<div class="shot-list"></div>');
  function renderList(focusIdx) {
    list.innerHTML = '';
    const suspects = suspectVelocities(shots.map((x) => (x.excluded ? null : x.velocity)));
    shots.forEach((s, i) => {
      const row = el(`
        <div class="shot-row ${s.excluded ? 'excluded' : ''}">
          <span class="shot-idx">#${i + 1}</span>
          <input type="number" step="any" class="shot-v${suspects[i] ? ' suspect' : ''}" value="${esc(Units.input('velocity', s.velocity))}" placeholder="${esc(Units.label('velocity'))}" title="${esc(suspects[i] || '')}">
          <input class="shot-note" tabindex="-1" value="${esc(s.note || '')}" placeholder="note (e.g. called flier)">
          <label class="excl-label"><input type="checkbox" tabindex="-1" class="shot-excl" ${s.excluded ? 'checked' : ''}> exclude</label>
          <button class="btn small ghost del-shot" tabindex="-1" title="Delete this shot">\u2715</button>
        </div>`);
      const vInput = row.querySelector('.shot-v');
      vInput.addEventListener('change', async (e) => {
        let v = Units.read('velocity', e.target.value);
        if (e.target.value !== '' && (v === null || v <= 0)) { v = null; e.target.value = ''; toast('Velocity must be a positive number.', { kind: 'warn', ms: 3000 }); }
        s.velocity = v; await DB.put('shots', s); renderStats();
        const sus = suspectVelocities(shots.map((x) => (x.excluded ? null : x.velocity)));
        list.querySelectorAll('.shot-v').forEach((inp, k) => { inp.classList.toggle('suspect', !!sus[k]); inp.title = sus[k] || ''; });
      });
      vInput.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const typed = Units.read('velocity', e.target.value);
        if (typed !== null && s.velocity !== typed) {
          s.velocity = typed; await DB.put('shots', s); renderStats();
        }
        if (i < shots.length - 1) { const n = list.querySelectorAll('.shot-v')[i + 1]; n.focus(); n.select(); }
        else if (e.target.value !== '') await addShot(true);
      });
      vInput.addEventListener('paste', async (e) => {
        const vals = parseVelocityText(e.clipboardData.getData('text'));
        if (vals.length < 2) return;
        e.preventDefault();
        await applyVelocities(vals, i);
        toast(`Pasted ${vals.length} velocities.`, { ms: 2500 });
      });
      row.querySelector('.shot-note').addEventListener('change', async (e) => {
        s.note = e.target.value.trim(); await DB.put('shots', s);
      });
      row.querySelector('.shot-excl').addEventListener('change', async (e) => {
        s.excluded = e.target.checked; await DB.put('shots', s); renderStats(); renderList();
      });
      row.querySelector('.del-shot').addEventListener('click', async () => {
        await DB.del('shots', s.id);
        shots = shots.filter((x) => x.id !== s.id);
        renderStats(); renderList();
      });
      list.appendChild(row);
    });
    if (typeof focusIdx === 'number') { const n = list.querySelectorAll('.shot-v')[focusIdx]; if (n) n.focus(); }
  }
  renderList();
  wrap.appendChild(list);

  const addShotBtn = el('<button class="btn small">+ Add shot</button>');
  async function addShot(focus) {
    const s = { id: DB.uid(), recipeId: recipe.id, velocity: null, excluded: false, order: shots.length };
    await DB.put('shots', s);
    shots.push(s);
    renderList(focus ? shots.length - 1 : undefined); renderStats();
  }
  addShotBtn.addEventListener('click', () => addShot(true));
  wrap.appendChild(addShotBtn);

  // Bulk paste: matches how chronograph apps typically export a string of numbers.
  async function applyVelocities(values, startAt = 0) {
    if (!values.length) return;
    for (let k = 0; k < values.length; k++) {
      const i = startAt + k;
      if (shots[i]) {
        shots[i].velocity = values[k];
        await DB.put('shots', shots[i]);
      } else {
        const s = { id: DB.uid(), recipeId: recipe.id, velocity: values[k], excluded: false, order: shots.length };
        await DB.put('shots', s);
        shots.push(s);
      }
    }
    renderList(); renderStats();
  }

  const bulkWrap = el(`
    <div class="bulk-paste">
      <label>Paste velocities (space, comma, or newline separated)
        <textarea class="bulk-input" placeholder="e.g. ${[2705, 2711, 2698, 2702, 2709].map((v) => Units.show('velocity', v)).join(' ')}" rows="2"></textarea>
      </label>
      <button class="btn small ghost apply-bulk">Apply</button>
      <div class="csv-import-row">
        <label class="csv-label">or import a chronograph CSV export (LabRadar, Garmin Xero, MagnetoSpeed, etc.)
          <input type="file" accept=".csv,text/csv" class="chrono-csv-input">
        </label>
      </div>
    </div>`);
  bulkWrap.querySelector('.apply-bulk').addEventListener('click', async () => {
    const raw = bulkWrap.querySelector('.bulk-input').value;
    const values = parseVelocityText(raw);
    await applyVelocities(values);
    bulkWrap.querySelector('.bulk-input').value = '';
  });
  bulkWrap.querySelector('.chrono-csv-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const values = await parseChronoCSV(file);
    if (!values.length) {
      toast('Couldn\u2019t find any velocity values in that file. It should have a column labeled with "velocity", "fps", or "speed", or just be a plain list of numbers.', { kind: 'warn', ms: 9000 });
      return;
    }
    await applyVelocities(values);
    e.target.value = '';
  });
  wrap.appendChild(bulkWrap);

  // Environmental conditions (once per string)
  const env = el(`
    <div class="env-box">
      <h3>Conditions for this string</h3>
      <label>Temp (${esc(Units.label('temp'))}) <input type="number" step="any" class="env-temp" value="${esc(Units.input('temp', recipe.envTemp))}"></label>
      <label>Humidity (%) <input type="number" class="env-hum" value="${esc(recipe.envHumidity ?? '')}"></label>
      <label>Altitude (${esc(Units.label('altitude'))}) <input type="number" step="any" class="env-alt" value="${esc(Units.input('altitude', recipe.envAltitude))}"></label>
      <label>Chronograph model <input class="env-chrono" value="${esc(recipe.chronoModel ?? '')}"></label>
    </div>`);
  ['temp', 'hum', 'alt', 'chrono'].forEach((f) => {
    const map = { temp: 'envTemp', hum: 'envHumidity', alt: 'envAltitude', chrono: 'chronoModel' };
    env.querySelector(`.env-${f}`).addEventListener('change', async (e) => {
      recipe[map[f]] = f === 'chrono' ? e.target.value.trim()
        : f === 'temp' ? Units.read('temp', e.target.value)
        : f === 'alt' ? Units.read('altitude', e.target.value)
        : (e.target.value === '' ? null : parseFloat(e.target.value));
      await DB.put('recipes', recipe);
    });
  });
  wrap.appendChild(env);

  return wrap;
}

async function sharedPointSection(recipe, run) {
  const wrap = el('<div class="photo-section"></div>');
  if (!run.sharedPhoto?.imageDataUrl) {
    wrap.appendChild(el(`<p class="blurb">No shared target photo has been uploaded for this test run yet. <a href="#/testrun/${run.id}" class="text-link">Go set it up on the test run page \u2192</a></p>`));
    return wrap;
  }
  const otherRecipes = (await DB.getWhere('recipes', 'testRunId', run.id)).filter((r) => r.id !== recipe.id && r.sharedPoint);
  const otherPoints = otherRecipes.map((r) => ({ ...r.sharedPoint, label: String(Units.xShow(TEST_TYPES[run.testType], r.x)) }));
  const editorContainer = el('<div class="editor-container"></div>');
  wrap.appendChild(editorContainer);
  GroupAnalysis.createPointPicker(editorContainer, {
    sharedPhoto: run.sharedPhoto,
    myLabel: String(Units.xShow(TEST_TYPES[run.testType], recipe.x)),
    myPoint: recipe.sharedPoint || null,
    otherPoints,
    onChange: async (point) => {
      recipe.sharedPoint = point;
      await DB.put('recipes', recipe);
    },
  });
  return wrap;
}

async function photoSection(recipe) {
  const wrap = el('<div class="photo-section"></div>');
  if (!recipe.photo?.imageDataUrl) {
    const input = el('<input type="file" accept="image/*" capture="environment" class="photo-input">');
    input.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        // Carry over known-distance/unit from a sibling step's photo in this same test run,
        // since it's almost always the same target/distance setup — only the two calibration
        // taps (which depend on this specific photo's pixels) still need to be redone.
        const siblings = await DB.getWhere('recipes', 'testRunId', recipe.testRunId);
        const carryFrom = siblings.find((r) => r.id !== recipe.id && r.photo?.knownDist);
        recipe.photo = {
          imageDataUrl: reader.result,
          knownDist: carryFrom?.photo.knownDist ?? null,
          unit: carryFrom?.photo.unit ?? 'in',
        };
        await DB.put('recipes', recipe);
        renderRecipe(recipe.id);
      };
      reader.readAsDataURL(file);
    });
    wrap.appendChild(el('<p class="blurb">Upload a photo of the group. You\'ll calibrate scale and mark holes manually — this keeps you in control of which holes count.</p>'));
    wrap.appendChild(input);
    return wrap;
  }
  const editorContainer = el('<div class="editor-container"></div>');
  wrap.appendChild(editorContainer);
  const replaceBtn = el('<button class="btn small ghost">Replace photo</button>');
  replaceBtn.addEventListener('click', async () => {
    recipe.photo = null;
    await DB.put('recipes', recipe);
    renderRecipe(recipe.id);
  });
  wrap.appendChild(replaceBtn);

  GroupAnalysis.createEditor(editorContainer, {
    imageDataUrl: recipe.photo.imageDataUrl,
    existing: recipe.photo,
    onChange: async (data) => {
      recipe.photo = data;
      await DB.put('recipes', recipe);
    },
  });
  return wrap;
}

// ---------- Sources (reusable published-data references) ----------
async function renderSources() {
  const __rid = startRender();
  const sources = await DB.getAll('sources');
  const body = el('<div class="body"></div>');
  body.appendChild(el('<p class="blurb">Save commonly-used published data sources here to reuse across recipes without retyping.</p>'));
  const addBtn = el('<button class="btn primary">+ Add Source</button>');
  addBtn.addEventListener('click', () => openSourceForm());
  const head = el('<div class="section-head"><h2>Saved Sources</h2></div>');
  head.appendChild(addBtn);
  body.appendChild(head);
  const list = el('<div class="card-list"></div>');
  sources.forEach((s) => {
    list.appendChild(el(`
      <div class="card static">
        <div class="card-title">${esc(s.name)}</div>
        <div class="card-sub">${esc(s.source || '')} ${s.editionDate ? '(' + s.editionDate + ')' : ''}</div>
      </div>`));
  });
  body.appendChild(list);
  if (isStaleRender(__rid)) return;
  mainShell('Published Data Sources', '', body);
}

function openSourceForm() {
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal">
        <h3>Add Source</h3>
        <label>Display name <input class="s-name" placeholder="e.g. Hornady 10th Ed. — .308/168 ELD-M"></label>
        <label>Source/edition <input class="s-source"></label>
        <label>Date <input class="s-date"></label>
        <div class="modal-actions">
          <button class="btn ghost cancel">Cancel</button>
          <button class="btn primary save">Save</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  wireModalKeyboard(overlay);
  overlay.querySelector('.cancel').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.save').addEventListener('click', async () => {
    await DB.put('sources', {
      id: DB.uid(),
      name: overlay.querySelector('.s-name').value.trim(),
      source: overlay.querySelector('.s-source').value.trim(),
      editionDate: overlay.querySelector('.s-date').value.trim(),
    });
    overlay.remove();
    renderSources();
  });
}

// ---------- Compare Test Runs ----------
async function renderComparePane() {
  const __rid = startRender();
  const body = el('<div class="body"></div>');
  body.appendChild(el('<p class="blurb">Overlay two or more test runs on the same chart \u2014 useful for checking whether a node held up on a new powder lot, or comparing two seating-depth sweeps. Works best comparing runs of the same test type; mixing types still works but the x-axis meaning may differ between them.</p>'));

  const firearms = await DB.getAll('firearms');
  if (firearms.length === 0) {
    body.appendChild(el('<p class="empty">No firearms yet.</p>'));
    if (isStaleRender(__rid)) return;
    mainShell('Compare Test Runs', '', body);
    return;
  }

  const firearmSelect = el(`<select class="compare-firearm-select">${firearms.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select>`);
  body.appendChild(el('<label>Firearm</label>'));
  body.appendChild(firearmSelect);
  const runListEl = el('<div class="compare-run-list"></div>');
  body.appendChild(runListEl);
  const compareBtn = el('<button class="btn primary" style="margin-top:12px">Compare selected</button>');
  body.appendChild(compareBtn);
  const resultEl = el('<div class="compare-result"></div>');
  body.appendChild(resultEl);

  async function populateRuns() {
    runListEl.innerHTML = '';
    const lots = await DB.getWhere('lots', 'firearmId', firearmSelect.value);
    let any = false;
    for (const lot of lots) {
      const runs = await DB.getWhere('testRuns', 'lotId', lot.id);
      for (const run of runs) {
        any = true;
        const type = TEST_TYPES[run.testType];
        runListEl.appendChild(el(`
          <label class="checkbox-row compare-run-row">
            <input type="checkbox" class="compare-run-checkbox" value="${esc(run.id)}">
            ${esc(lot.name)} / ${esc(run.name || type.label)} <span class="ga-muted">(${type.label})</span>
          </label>`));
      }
    }
    if (!any) runListEl.appendChild(el('<p class="ga-muted">No test runs for this firearm yet.</p>'));
  }
  firearmSelect.addEventListener('change', populateRuns);
  await populateRuns();

  compareBtn.addEventListener('click', async () => {
    const ids = Array.from(runListEl.querySelectorAll('.compare-run-checkbox:checked')).map((cb) => cb.value);
    resultEl.innerHTML = '';
    if (ids.length < 2) {
      resultEl.appendChild(el('<p class="ga-muted">Pick at least 2 test runs to compare.</p>'));
      return;
    }
    const datasets = [];
    const summaryRows = [];
    const colors = ['#b8863b', '#7c8b6f', '#a75d3a', '#8b8a80', '#c0483b'];
    for (let i = 0; i < ids.length; i++) {
      const run = await DB.get('testRuns', ids[i]);
      const type = TEST_TYPES[run.testType];
      const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
      recipes.sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
      const points = [];
      for (const r of recipes) {
        const shots = await DB.getWhere('shots', 'recipeId', r.id);
        const vstats = Stats.velocityStats(shots);
        if (vstats) points.push({ x: Units.xToChart(type, r.x), y: Units.show('velocity', vstats.avg) });
      }
      datasets.push({ label: `${esc(run.name || type.label)}`, data: points, borderColor: colors[i % colors.length], backgroundColor: colors[i % colors.length], tension: 0.15 });
      const avgOfAvgs = points.length ? points.reduce((a, p) => a + p.y, 0) / points.length : null;
      summaryRows.push([run.name || type.label, type.label, points.length, avgOfAvgs != null ? fmt(avgOfAvgs) + ' ' + Units.label('velocity') : '\u2014']);
    }

    const table = el(`
      <table class="data-table">
        <thead><tr><th>Test Run</th><th>Type</th><th>Steps w/ velocity</th><th>Avg of step averages</th></tr></thead>
        <tbody>${summaryRows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>`);
    resultEl.appendChild(table);

    if (typeof Chart === 'undefined') {
      resultEl.appendChild(el('<p class="ga-muted">The chart library failed to load, so this chart cannot be drawn.</p>'));
    } else {
      const chartWrap = el('<div class="chart-wrap"><canvas></canvas></div>');
      resultEl.appendChild(chartWrap);
      if (chartInstance) chartInstance.destroy();
      const ct = chartTheme();
      chartInstance = makeChart(chartWrap.querySelector('canvas'), {
        type: 'line',
        data: { datasets },
        options: {
          parsing: false,
          scales: {
            x: { type: 'linear', ...chartAxis(ct, 'x-axis (see each run\u2019s own units)') },
            y: chartAxis(ct, `Velocity (${Units.label('velocity')})`),
          },
          plugins: { legend: { labels: { color: ct.text } } },
        },
      });
    }
  });

  if (isStaleRender(__rid)) return;
  mainShell('Compare Test Runs', '', body);
}

// ---------- Export ----------
async function exportData() {
  const dump = await DB.exportAll();
  const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `reload-log-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  markBackedUp();
  toast('Backup downloaded.', { ms: 3000 });
}
window.exportData = exportData;

function downloadCsv(filename, rows) {
  // rows: array of arrays; first row is the header. Quote any cell containing a comma,
  // quote, or newline, per standard CSV escaping, so this opens cleanly in Excel/Sheets.
  const csv = rows.map((row) => row.map((cell) => {
    const s = cell === null || cell === undefined ? '' : String(cell);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// One row per shot, with step/run/lot/firearm context repeated on every row — the flat,
// denormalized shape a spreadsheet pivot table expects, rather than a shape that mirrors
// this app's own nested view of the data.
async function buildTestRunCsvRows(run, lot, firearm) {
  const type = TEST_TYPES[run.testType];
  const recipes = await DB.getWhere('recipes', 'testRunId', run.id);
  recipes.sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
  const header = [
    'Firearm', 'Lot', 'Test Run', 'Test Type', type.xAxis.label, 'Primer', 'Bullet', 'Seating Note',
    `Temp (${Units.label('temp')})`, 'Humidity (%)', `Altitude (${Units.label('altitude')})`, 'Chrono Model',
    'Shot #', `Velocity (${Units.label('velocity')})`, 'Excluded', 'Shot Note',
    'Group Extreme Spread', 'Group Mean Radius', 'Group Unit',
    'Published Source', `Published Velocity (${Units.label('velocity')})`, `Published Charge (${Units.label('weight')})`, `Published Max Charge (${Units.label('weight')})`,
    'Pressure Signs Noted',
  ];
  const rows = [header];
  for (const r of recipes) {
    const shots = await DB.getWhere('shots', 'recipeId', r.id);
    shots.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const pressureFlags = Object.entries(r.pressureSigns || {}).filter(([k, v]) => k !== 'other' && v).map(([k]) => k).join('; ') || (r.pressureSigns?.other || '');
    const base = [
      firearm?.name || '', lot?.name || '', run.name || type.label, type.label, Units.xShow(type, r.x),
      r.primer || '', r.bullet || '', r.seatingDepthNote || '',
      Units.show('temp', r.envTemp) ?? '', r.envHumidity ?? '', Units.show('altitude', r.envAltitude) ?? '', r.chronoModel || '',
    ];
    const groupCells = [r.photo?.groupSize?.extremeSpread ?? '', r.photo?.groupSize?.meanRadius ?? '', r.photo?.unit || ''];
    const pubCells = [r.publishedData?.source || '', Units.show('velocity', r.publishedData?.velocity) ?? '', Units.show('weight', r.publishedData?.charge) ?? '', Units.show('weight', r.publishedData?.maxCharge) ?? ''];
    if (shots.length === 0) {
      rows.push([...base, '', '', '', '', ...groupCells, ...pubCells, pressureFlags]);
    } else {
      shots.forEach((s, i) => {
        rows.push([...base, i + 1, Units.show('velocity', s.velocity) ?? '', s.excluded ? 'yes' : '', s.note || '', ...groupCells, ...pubCells, pressureFlags]);
      });
    }
  }
  return rows;
}

async function exportTestRunCsv(run, lot, firearm) {
  const rows = await buildTestRunCsvRows(run, lot, firearm);
  const safeName = (run.name || TEST_TYPES[run.testType]?.label || 'test-run').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  downloadCsv(`${safeName}.csv`, rows);
}

async function exportLotCsv(lot, firearm) {
  const runs = await DB.getWhere('testRuns', 'lotId', lot.id);
  let rows = null;
  for (const run of runs) {
    const runRows = await buildTestRunCsvRows(run, lot, firearm);
    if (rows === null) rows = runRows;
    else rows = rows.concat(runRows.slice(1)); // drop repeated header
  }
  if (!rows) rows = [['No test runs in this lot yet']];
  const safeName = (lot.name || 'lot').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  downloadCsv(`${safeName}.csv`, rows);
}

buildSkeleton();
syncUnitsFromServer().finally(startApp);
