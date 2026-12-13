// charts.js — the chart picker shown with each test run's analysis.
// Two layers: pure data builders (Charts.calc, unit-tested in Node) and the UI (Charts.mount).
// Everything here DESCRIBES the user's own data. It never ranks loads or labels a "best" one.

const Charts = {};

// ---------------------------------------------------------------- pure data builders
const C = {};
Charts.calc = C;

const r2 = (n, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f + 0; };
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// One point per step that has velocity data, in x order.
C.velocityPoints = function (stepData) {
  return stepData
    .filter((s) => s.velocityStats && num(s.x))
    .map((s) => ({ x: s.x, avg: s.velocityStats.avg, sd: s.velocityStats.sd, es: s.velocityStats.es, min: s.velocityStats.min, max: s.velocityStats.max, n: s.velocityStats.n }))
    .sort((a, b) => a.x - b.x);
};

// Change in average velocity between neighbouring steps, per unit of x (e.g. fps per grain).
C.velocityDeltas = function (points) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const dx = b.x - a.x;
    if (dx === 0) continue;
    out.push({ x: r2((a.x + b.x) / 2, 4), from: a.x, to: b.x, dv: r2(b.avg - a.avg, 1), slope: r2((b.avg - a.avg) / dx, 1) });
  }
  return out;
};

// Shots in firing order. Excluded shots are kept (so the picture matches the table) but flagged.
C.shotSeries = function (shots) {
  const ordered = [...(shots || [])].filter((s) => num(s.velocity)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const points = ordered.map((s, i) => ({ n: i + 1, v: s.velocity, excluded: !!s.excluded }));
  const used = points.filter((p) => !p.excluded).map((p) => p.v);
  let stats = null;
  if (used.length) {
    const avg = used.reduce((a, b) => a + b, 0) / used.length;
    const sd = used.length > 1 ? Math.sqrt(used.reduce((a, b) => a + (b - avg) ** 2, 0) / (used.length - 1)) : 0;
    stats = { n: used.length, avg: r2(avg, 1), sd: r2(sd, 1), es: Math.max(...used) - Math.min(...used) };
  }
  return { points, stats };
};

// Extreme spread of the first k (non-excluded) shots, for k = 2..n.
C.runningES = function (points) {
  const used = points.filter((p) => !p.excluded);
  const out = [];
  let lo = Infinity, hi = -Infinity;
  used.forEach((p, i) => {
    lo = Math.min(lo, p.v); hi = Math.max(hi, p.v);
    if (i >= 1) out.push({ k: i + 1, es: hi - lo });
  });
  return out;
};

// Group centres relative to the average of all group centres. Up and right are positive.
// Like the existing drift analysis, this assumes the target sits the same way in every photo.
C.poiOffsets = function (stepData) {
  const steps = stepData.filter((s) => s.groupSize && s.groupSize.centroidUnits && num(s.x)).sort((a, b) => a.x - b.x);
  if (!steps.length) return { points: [], unit: '' };
  const mx = steps.reduce((a, s) => a + s.groupSize.centroidUnits.x, 0) / steps.length;
  const my = steps.reduce((a, s) => a + s.groupSize.centroidUnits.y, 0) / steps.length;
  return {
    unit: steps.find((s) => s.unit)?.unit || '',
    points: steps.map((s) => ({ x: s.x, dx: r2(s.groupSize.centroidUnits.x - mx, 3), dy: r2(-(s.groupSize.centroidUnits.y - my), 3), n: s.groupSize.shotCount })),
  };
};

// Ladder / Tall Target: one marked point per step on a shared target. Vertical offset from the mean.
C.sharedOffsets = function (stepData) {
  const steps = stepData.filter((s) => s.unitPoint && num(s.x)).sort((a, b) => a.x - b.x);
  if (!steps.length) return { points: [] };
  const mx = steps.reduce((a, s) => a + s.unitPoint.x, 0) / steps.length;
  const my = steps.reduce((a, s) => a + s.unitPoint.y, 0) / steps.length;
  return { points: steps.map((s) => ({ x: s.x, dx: r2(s.unitPoint.x - mx, 3), dy: r2(-(s.unitPoint.y - my), 3) })) };
};

C.groupRows = function (stepData) {
  return stepData
    .filter((s) => s.groupSize && num(s.x))
    .map((s) => ({ x: s.x, es: s.groupSize.extremeSpread, mr: s.groupSize.meanRadius, n: s.groupSize.shotCount, v: s.velocityStats ? s.velocityStats.avg : null }))
    .sort((a, b) => a.x - b.x);
};

C.linearFit = function (pts) {
  const n = pts.length;
  if (n < 2) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n;
  const sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0);
  const syy = pts.reduce((a, p) => a + (p.y - my) ** 2, 0);
  const slope = sxy / sxx;
  return { n, slope: r2(slope, 3), intercept: r2(my - slope * mx, 2), r2: syy === 0 ? 1 : r2((sxy * sxy) / (sxx * syy), 3) };
};

C.tempPoints = function (stepData) {
  const steps = stepData.filter((s) => s.velocityStats && num(s.x)).sort((a, b) => a.x - b.x);
  return {
    avgs: steps.map((s) => ({ x: s.x, y: s.velocityStats.avg })),
    shots: steps.flatMap((s) => (s.shots || []).filter((h) => !h.excluded && num(h.velocity)).map((h) => ({ x: s.x, y: h.velocity }))),
  };
};

// ---------------------------------------------------------------- chart catalogue
// Which views exist, when they apply, and the one-line "how to read it" under each.
const VIEWS = [
  { key: 'velStep', label: 'Velocity by step', needs: (c) => C.velocityPoints(c.stepData).length >= 1, why: 'Needs velocity data on at least one step.' },
  { key: 'velDelta', label: 'Change between steps', needs: (c) => C.velocityPoints(c.stepData).length >= 2, why: 'Needs velocity on at least two steps.' },
  { key: 'shotString', label: 'Shot-by-shot string', needs: (c) => c.stepData.some((s) => C.shotSeries(s.shots).points.length >= 2), why: 'Needs a step with at least two shots recorded.' },
  { key: 'runningES', label: 'Running ES', needs: (c) => c.stepData.some((s) => C.shotSeries(s.shots).points.length >= 3), why: 'Needs a step with at least three shots recorded.' },
  { key: 'groupVsX', label: 'Group size', needs: (c) => C.groupRows(c.stepData).length >= 1, why: 'Needs target photos with holes marked.' },
  { key: 'poi', label: 'Group centers (POI)', needs: (c) => C.poiOffsets(c.stepData).points.length >= 2, why: 'Needs target photos with holes marked on at least two steps.' },
  { key: 'sharedY', label: 'Vertical impact', needs: (c) => !!c.type.sharedTarget && C.sharedOffsets(c.stepData).points.length >= 2, why: 'Needs points marked on the shared target (Ladder / Tall Target).' },
  { key: 'temp', label: 'Velocity vs temperature', needs: (c) => c.type.xAxis.field === 'temperatureF' && C.tempPoints(c.stepData).avgs.length >= 2, why: 'Needs at least two temperature steps with velocity.' },
];
const DEFAULT_VIEW = { satterlee: 'velStep', ocw: 'poi', ladder: 'sharedY', roundRobin: 'groupVsX', tallTarget: 'sharedY', seatingDepth: 'groupVsX', tempSensitivity: 'temp', custom: 'velStep' };
// Only offer views that make sense for the test (a temperature trend on an OCW run would be noise).
const OFFERED = {
  satterlee: ['velStep', 'velDelta', 'shotString', 'runningES'],
  ocw: ['poi', 'groupVsX', 'velStep', 'shotString'],
  ladder: ['sharedY', 'velStep', 'shotString'],
  roundRobin: ['groupVsX', 'poi', 'velStep', 'shotString'],
  tallTarget: ['sharedY', 'velStep', 'velDelta', 'shotString'],
  seatingDepth: ['groupVsX', 'poi', 'velStep', 'shotString'],
  tempSensitivity: ['temp', 'velStep', 'shotString', 'runningES'],
  custom: ['velStep', 'velDelta', 'shotString', 'runningES', 'groupVsX', 'poi'],
};
Charts.views = (testKey) => (OFFERED[testKey] || OFFERED.custom).map((k) => VIEWS.find((v) => v.key === k));

// ---------------------------------------------------------------- drawing (browser only)
// The step data handed to the charts is already in the user's chosen units (see units.js), so only the words change here.
const _chUnits = () => (typeof Units !== 'undefined' ? Units : require('./units.js'));
const VU = () => _chUnits().label('velocity');
const TU = () => _chUnits().label('temp');
function theme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
  return { text: v('--text', '#e8e4da'), dim: v('--text-dim', '#c9c4b6'), mute: v('--text-mute', '#8b8a80'), line: v('--line', '#3a3a35'), brass: v('--brass', '#b8863b'), sage: v('--sage', '#7c8b6f'), copper: v('--copper', '#a75d3a'), surface: v('--surface', '#24261f') };
}
function axis(t, title, extra = {}) {
  return { title: { display: !!title, text: title, color: t.dim }, ticks: { color: t.dim }, grid: { color: t.line }, ...extra };
}
function baseOptions(t, scales, extra = {}) {
  return { responsive: true, maintainAspectRatio: true, aspectRatio: 2.2, animation: false, scales, plugins: { legend: { labels: { color: t.text } }, ...(extra.plugins || {}) }, ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'plugins')) };
}

// Draws vertical whiskers (low..high) with end caps for points that carry a `whisker` range.
const whiskerPlugin = {
  id: 'rlWhiskers',
  afterDatasetsDraw(chart) {
    chart.data.datasets.forEach((ds, di) => {
      if (!ds.rlWhiskers) return;
      const meta = chart.getDatasetMeta(di);
      const ctx = chart.ctx;
      ctx.save(); ctx.strokeStyle = ds.rlWhiskerColor || '#888'; ctx.lineWidth = 1.5;
      ds.rlWhiskers.forEach((w, i) => {
        const el = meta.data[i]; if (!el || !w) return;
        const y1 = chart.scales.y.getPixelForValue(w.lo), y2 = chart.scales.y.getPixelForValue(w.hi), x = el.x;
        ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.moveTo(x - 5, y1); ctx.lineTo(x + 5, y1); ctx.moveTo(x - 5, y2); ctx.lineTo(x + 5, y2); ctx.stroke();
      });
      ctx.restore();
    });
  },
};

const BUILD = {
  velStep(ctx, opts) {
    const t = theme();
    const pts = C.velocityPoints(ctx.stepData);
    const mode = opts.spread || 'sd';
    const whisk = pts.map((p) => (mode === 'es' ? { lo: p.min, hi: p.max } : { lo: p.avg - p.sd, hi: p.avg + p.sd }));
    const lows = whisk.map((w) => w.lo), highs = whisk.map((w) => w.hi);
    const datasets = [{ label: `Average velocity (${VU()})`, data: pts.map((p) => ({ x: p.x, y: p.avg })), borderColor: t.brass, backgroundColor: t.brass, tension: 0, pointRadius: 4, rlWhiskers: whisk, rlWhiskerColor: t.dim }];
    if (ctx.publishedPoints && ctx.publishedPoints.length) datasets.push({ label: 'Published velocity', data: ctx.publishedPoints, borderColor: t.sage, backgroundColor: t.sage, borderDash: [6, 4], tension: 0 });
    const allLo = Math.min(...lows, ...(ctx.publishedPoints || []).map((p) => p.y)), allHi = Math.max(...highs, ...(ctx.publishedPoints || []).map((p) => p.y));
    return {
      config: {
        type: 'line', data: { datasets }, plugins: [whiskerPlugin],
        options: baseOptions(t, {
          x: axis(t, ctx.type.xAxis.label, { type: 'linear' }),
          y: axis(t, `Velocity (${VU()})`, { afterDataLimits(s) { const pad = Math.max(_chUnits().deltaToDisplay('velocity', 2), (allHi - allLo) * 0.08); s.min = Math.min(s.min, allLo - pad); s.max = Math.max(s.max, allHi + pad); } }),
        }, { parsing: false, plugins: { tooltip: { callbacks: { afterBody: (items) => { const p = pts[items[0].dataIndex]; return p ? [`n = ${p.n}`, `SD ${p.sd} ${VU()} · ES ${p.es} ${VU()}`, `min ${p.min} · max ${p.max}`] : []; } } } } }),
      },
      caption: `Each point is a step’s average velocity; the whiskers show ${mode === 'es' ? 'its lowest to highest shot (ES)' : 'one standard deviation either side of it'}. Steps with only one shot have no SD. Compare the whisker length to the gap between steps before reading anything into a flat stretch.`,
    };
  },

  velDelta(ctx) {
    const t = theme();
    const d = C.velocityDeltas(C.velocityPoints(ctx.stepData));
    const unit = (ctx.type.xAxis.label.match(/\(([^)]+)\)/) || [])[1] || 'unit';
    return {
      config: {
        type: 'bar',
        data: { labels: d.map((p) => `${p.from}→${p.to}`), datasets: [{ label: `Change in average velocity (${VU()} per ${unit})`, data: d.map((p) => p.slope), backgroundColor: t.brass }] },
        options: baseOptions(t, { x: axis(t, 'Between steps'), y: axis(t, `${VU()} per ${unit}`) }, { plugins: { tooltip: { callbacks: { afterLabel: (i) => `${d[i.dataIndex].dv} ${VU()} between the two steps` } } } }),
      },
      caption: 'How much the average velocity moves from one step to the next, per unit of the test variable. Bars near zero mark stretches where velocity barely changed. Single-shot steps make this noisy.',
    };
  },

  shotString(ctx, opts) {
    const t = theme();
    const s = ctx.stepData.find((x) => x.recipeId === opts.stepId) || ctx.stepData.find((x) => C.shotSeries(x.shots).points.length >= 2);
    const { points, stats } = C.shotSeries(s.shots);
    const n = points.length;
    const lo = stats.avg - stats.sd, hi = stats.avg + stats.sd;
    const datasets = [
      { label: '−1 SD', data: [{ x: 1, y: lo }, { x: n, y: lo }], borderColor: 'transparent', pointRadius: 0, fill: false, showLine: true },
      { label: `Average ± 1 SD (${stats.avg} ± ${stats.sd} ${VU()})`, data: [{ x: 1, y: hi }, { x: n, y: hi }], borderColor: 'transparent', pointRadius: 0, fill: '-1', showLine: true, backgroundColor: t.sage + '55' },
      { label: 'Average', data: [{ x: 1, y: stats.avg }, { x: n, y: stats.avg }], borderColor: t.sage, borderDash: [6, 4], pointRadius: 0, showLine: true },
      { label: 'Shots', data: points.filter((p) => !p.excluded).map((p) => ({ x: p.n, y: p.v })), borderColor: t.brass, backgroundColor: t.brass, showLine: true, borderWidth: 1, pointRadius: 5 },
    ];
    if (points.some((p) => p.excluded)) datasets.push({ label: 'Excluded shots', data: points.filter((p) => p.excluded).map((p) => ({ x: p.n, y: p.v })), showLine: false, borderColor: t.mute, backgroundColor: 'transparent', pointStyle: 'crossRot', pointRadius: 6 });
    const vmin = Math.min(...points.map((p) => p.v)), vmax = Math.max(...points.map((p) => p.v));
    return {
      config: {
        type: 'scatter', data: { datasets },
        options: baseOptions(t, { x: axis(t, 'Shot number', { type: 'linear', min: 0.5, max: n + 0.5, ticks: { color: t.dim, stepSize: 1, precision: 0 } }), y: axis(t, `Velocity (${VU()})`, { min: Math.floor(Math.min(vmin, lo) - _chUnits().deltaToDisplay('velocity', 3)), max: Math.ceil(Math.max(vmax, hi) + _chUnits().deltaToDisplay('velocity', 3)) }) }, {
          plugins: { legend: { labels: { color: t.text, filter: (i) => i.text !== '−1 SD' } } },
        }),
      },
      caption: `${n} shots at ${ctx.type.xAxis.label.split(' (')[0]} ${s.x}, in firing order. The band is one standard deviation around the average (n = ${stats.n}, SD ${stats.sd}, ES ${stats.es} ${VU()}). A steady climb or drop across the string shows up here and is hidden in an average.`,
    };
  },

  runningES(ctx, opts) {
    const t = theme();
    const s = ctx.stepData.find((x) => x.recipeId === opts.stepId) || ctx.stepData.find((x) => C.shotSeries(x.shots).points.length >= 3);
    const rows = C.runningES(C.shotSeries(s.shots).points);
    return {
      config: {
        type: 'line', data: { datasets: [{ label: `Extreme spread so far (${VU()})`, data: rows.map((r) => ({ x: r.k, y: r.es })), borderColor: t.copper, backgroundColor: t.copper, stepped: true, pointRadius: 4 }] },
        options: baseOptions(t, { x: axis(t, 'Shots fired', { type: 'linear', ticks: { color: t.dim, stepSize: 1, precision: 0 } }), y: axis(t, `ES (${VU()})`, { beginAtZero: true }) }, { parsing: false }),
      },
      caption: `The extreme spread of the first 2, 3, 4… shots at ${ctx.type.xAxis.label.split(' (')[0]} ${s.x}. ES can only grow as shots are added, so a short string understates it. This shows how much the number moved as the string got longer.`,
    };
  },

  groupVsX(ctx) {
    const t = theme();
    const rows = C.groupRows(ctx.stepData);
    const hasV = rows.some((r) => r.v != null);
    const datasets = [{ type: 'bar', label: 'Group extreme spread', data: rows.map((r) => r.es), backgroundColor: t.brass, yAxisID: 'y' }];
    if (hasV) datasets.push({ type: 'line', label: `Average velocity (${VU()})`, data: rows.map((r) => r.v), borderColor: t.sage, backgroundColor: t.sage, yAxisID: 'y1', spanGaps: true, pointRadius: 4 });
    const unit = ctx.stepData.find((s) => s.unit)?.unit || '';
    return {
      config: {
        type: 'bar', data: { labels: rows.map((r) => String(r.x)), datasets },
        options: baseOptions(t, {
          x: axis(t, ctx.type.xAxis.label),
          y: axis(t, `Group extreme spread${unit ? ' (' + unit + ')' : ''}`, { beginAtZero: true, position: 'left' }),
          ...(hasV ? { y1: { ...axis(t, `Velocity (${VU()})`), position: 'right', grid: { drawOnChartArea: false, color: t.line } } } : {}),
        }, { plugins: { tooltip: { callbacks: { afterLabel: (i) => (i.datasetIndex === 0 ? `${rows[i.dataIndex].n} holes, mean radius ${rows[i.dataIndex].mr}` : '') } } } }),
      },
      caption: 'Extreme spread of each step’s group (center to center of the two furthest holes). Groups of 3 to 5 shots are small samples, so one tight group is a weak signal.' + (hasV ? ' The line adds the step’s average velocity on the right axis.' : ''),
    };
  },

  poi(ctx) {
    const t = theme();
    const { points, unit } = C.poiOffsets(ctx.stepData);
    return {
      config: {
        type: 'line',
        data: { datasets: [
          { label: 'Horizontal center', data: points.map((p) => ({ x: p.x, y: p.dx })), borderColor: t.sage, backgroundColor: t.sage, pointRadius: 4 },
          { label: 'Vertical center', data: points.map((p) => ({ x: p.x, y: p.dy })), borderColor: t.brass, backgroundColor: t.brass, pointRadius: 4 },
        ] },
        options: baseOptions(t, { x: axis(t, ctx.type.xAxis.label, { type: 'linear' }), y: axis(t, `Offset from the average group center${unit ? ' (' + unit + ')' : ''}`) }, { parsing: false }),
      },
      caption: 'Where each group landed, relative to the average of all the group centers (right and up are positive). Where both lines stay close together and close to zero across neighboring steps, the point of impact moved little. This assumes the target was photographed the same way each time.',
    };
  },

  sharedY(ctx) {
    const t = theme();
    const { points } = C.sharedOffsets(ctx.stepData);
    return {
      config: {
        type: 'line', data: { datasets: [{ label: 'Vertical impact (marked point)', data: points.map((p) => ({ x: p.x, y: p.dy })), borderColor: t.brass, backgroundColor: t.brass, pointRadius: 5 }] },
        options: baseOptions(t, { x: axis(t, ctx.type.xAxis.label, { type: 'linear' }), y: axis(t, 'Offset from the average height (target units)') }, { parsing: false }),
      },
      caption: 'The height of each step’s marked impact on the shared target, relative to the average of all marked points. Steps that sit at about the same height form a cluster. One shot per step is a thin sample.',
    };
  },

  temp(ctx) {
    const t = theme();
    const { avgs, shots } = C.tempPoints(ctx.stepData);
    const fit = C.linearFit(avgs);
    const xs = avgs.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const datasets = [
      { label: 'Individual shots', data: shots, backgroundColor: t.mute + '99', borderColor: 'transparent', pointRadius: 3 },
      { label: 'Step average', data: avgs, backgroundColor: t.brass, borderColor: t.brass, pointRadius: 6 },
    ];
    if (fit) datasets.push({ label: `Straight-line fit: ${fit.slope} ${VU()} per ${TU()}`, data: [{ x: x0, y: fit.slope * x0 + fit.intercept }, { x: x1, y: fit.slope * x1 + fit.intercept }], type: 'line', borderColor: t.sage, borderDash: [6, 4], pointRadius: 0 });
    return {
      config: { type: 'scatter', data: { datasets }, options: baseOptions(t, { x: axis(t, `Temperature (${TU()})`, { type: 'linear' }), y: axis(t, `Velocity (${VU()})`) }) },
      caption: fit ? `A straight line through the step averages: ${fit.slope} ${VU()} per ${TU()} across ${x0}–${x1} ${TU()} (r² ${fit.r2}, ${fit.n} steps). It describes this test only; real temperature response is not always a straight line, and it depends on the powder and the rest of the load.` : 'Not enough temperature spread to fit a line.',
    };
  },
};
Charts.build = BUILD;

// ---------------------------------------------------------------- UI
// ctx: { run, type, stepData, publishedPoints }. Returns the panel element (or null if no view applies).
Charts.mount = function (ctx) {
  const views = Charts.views(ctx.run.testType).map((v) => ({ ...v, ok: v.needs(ctx) }));
  if (!views.some((v) => v.ok)) return null;
  const storeKey = 'chartTab:' + ctx.run.testType;
  let saved = null; try { saved = localStorage.getItem(storeKey); } catch (e) { /* ignore */ }
  const first = [saved, DEFAULT_VIEW[ctx.run.testType]].map((k) => views.find((v) => v.key === k && v.ok)).find(Boolean) || views.find((v) => v.ok);
  const state = { key: first.key, spread: 'sd', stepId: null };
  let handle = null;

  const panel = document.createElement('div');
  panel.className = 'chart-panel';
  panel.innerHTML = '<h3 class="chart-title">Charts</h3><div class="chart-tabs" role="tablist" aria-label="Chart type"></div><div class="chart-options"></div><div class="chart-wrap"></div><p class="ga-muted chart-caption"></p>';
  const tabs = panel.querySelector('.chart-tabs'), opts = panel.querySelector('.chart-options'), wrap = panel.querySelector('.chart-wrap'), cap = panel.querySelector('.chart-caption');

  views.forEach((v) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chart-tab'; b.setAttribute('role', 'tab'); b.dataset.view = v.key; b.textContent = v.label;
    if (!v.ok) { b.disabled = true; b.title = v.why; }
    b.addEventListener('click', () => select(v.key));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const enabled = [...tabs.querySelectorAll('.chart-tab:not(:disabled)')];
      const i = enabled.indexOf(b);
      const next = enabled[(i + (e.key === 'ArrowRight' ? 1 : enabled.length - 1)) % enabled.length];
      next.focus(); next.click(); e.preventDefault();
    });
    tabs.appendChild(b);
  });

  function select(key) {
    state.key = key;
    try { localStorage.setItem(storeKey, key); } catch (e) { /* ignore */ }
    draw();
  }

  function stepChoices(minShots) { return ctx.stepData.filter((s) => C.shotSeries(s.shots).points.length >= minShots); }

  function draw() {
    if (handle) { handle.destroy(); handle = null; }
    tabs.querySelectorAll('.chart-tab').forEach((b) => { const on = b.dataset.view === state.key; b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; b.classList.toggle('active', on); });
    opts.innerHTML = '';
    if (state.key === 'velStep') {
      const grp = document.createElement('div'); grp.className = 'chart-opt'; grp.innerHTML = '<span>Whiskers:</span>';
      [['sd', 'SD (±1)'], ['es', 'Lowest–highest']].forEach(([k, label]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'chart-toggle' + (state.spread === k ? ' active' : ''); b.setAttribute('aria-pressed', state.spread === k ? 'true' : 'false'); b.textContent = label; b.dataset.spread = k;
        b.addEventListener('click', () => { state.spread = k; draw(); }); grp.appendChild(b);
      });
      opts.appendChild(grp);
    }
    if (state.key === 'shotString' || state.key === 'runningES') {
      const choices = stepChoices(state.key === 'runningES' ? 3 : 2);
      if (!choices.find((s) => s.recipeId === state.stepId)) state.stepId = choices[0].recipeId;
      const lab = document.createElement('label'); lab.className = 'chart-opt'; lab.textContent = `${ctx.type.xAxis.label.split(' (')[0]}: `;
      const sel = document.createElement('select'); sel.className = 'chart-step-select';
      choices.forEach((s) => { const o = document.createElement('option'); o.value = s.recipeId; o.textContent = String(s.x); if (s.recipeId === state.stepId) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', () => { state.stepId = sel.value; draw(); });
      lab.appendChild(sel); opts.appendChild(lab);
    }
    wrap.innerHTML = '<canvas></canvas>';
    wrap.setAttribute('role', 'img');
    const built = BUILD[state.key](ctx, { spread: state.spread, stepId: state.stepId });
    wrap.setAttribute('aria-label', `${views.find((v) => v.key === state.key).label} chart. ${built.caption}`);
    cap.textContent = built.caption;
    if (typeof Chart === 'undefined') { wrap.innerHTML = '<p class="ga-muted">The chart library (vendor/chart.umd.min.js) failed to load, so charts cannot be drawn. The data table is unaffected.</p>'; return; }
    handle = makeChart(wrap.querySelector('canvas'), built.config);
  }

  panel.rlDestroy = () => { if (handle) handle.destroy(); };
  draw();
  return panel;
};

if (typeof window !== 'undefined') window.Charts = Charts;
if (typeof module !== 'undefined') module.exports = Charts;
