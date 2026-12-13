// groupAnalysis.js — target photo calibration + hole marking.
// MVP approach: user taps two points a known real-world distance apart to set scale,
// then taps each shot hole. This is deliberately manual/assisted rather than fully
// automatic computer-vision detection — it's reliable across any lighting/target and
// keeps the user in control of what counts as a hole (calling fliers, etc).

const GroupAnalysis = {};

function drawPoint(ctx, x, y, color, radius = 5) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

// Maps a click/tap event to the canvas's internal pixel-buffer coordinates. The canvas's
// on-screen CSS size (getBoundingClientRect) and its internal buffer size (canvas.width/
// height) can differ — from responsive CSS, the container not being laid out yet when the
// buffer size was chosen, page zoom, etc. Using clientX/clientY directly against
// getBoundingClientRect without correcting for that ratio is what causes a marked point to
// land somewhere other than where the user actually tapped. This always recomputes the
// ratio at click time, so it's correct regardless of what caused the mismatch.
function canvasPointFromEvent(canvas, e) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const clientX = e.touches?.[0]?.clientX ?? e.clientX;
  const clientY = e.touches?.[0]?.clientY ?? e.clientY;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

// Adds a zoom control row (buttons + wheel-with-ctrl) to a canvas, using a CSS transform
// rather than resizing the canvas buffer itself. This is what makes zoom "free" to add
// correctly: canvasPointFromEvent() above already recomputes the display-to-buffer ratio
// fresh at every click, so a CSS-scaled canvas keeps mapping clicks to the right pixel
// without any extra coordinate math here. The wrap element needs overflow:auto (set in
// CSS) so a zoomed-in canvas can be scrolled/panned via normal scrollbars.
function addZoomControls(toolbarEl, canvasEl, wrapEl) {
  let zoom = 1;
  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 4;
  const row = document.createElement('div');
  row.className = 'ga-zoom-row';
  row.innerHTML = `
    <button type="button" class="btn small ghost zoom-out">\u2212</button>
    <span class="zoom-level">100%</span>
    <button type="button" class="btn small ghost zoom-in">+</button>
    <button type="button" class="btn small ghost zoom-reset">Reset</button>
    <span class="ga-hint zoom-hint">Ctrl/Cmd + scroll to zoom</span>
  `;
  toolbarEl.appendChild(row);
  const levelEl = row.querySelector('.zoom-level');

  function apply() {
    canvasEl.style.transform = `scale(${zoom})`;
    canvasEl.style.transformOrigin = '0 0';
    levelEl.textContent = `${Math.round(zoom * 100)}%`;
  }
  function setZoom(z) {
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    apply();
  }
  row.querySelector('.zoom-in').addEventListener('click', () => setZoom(zoom + 0.25));
  row.querySelector('.zoom-out').addEventListener('click', () => setZoom(zoom - 0.25));
  row.querySelector('.zoom-reset').addEventListener('click', () => setZoom(1));
  wrapEl.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(zoom + (e.deltaY < 0 ? 0.15 : -0.15));
  }, { passive: false });
  apply();
  return { getZoom: () => zoom, setZoom };
}

GroupAnalysis.pxPerUnit = function (calibPoints, knownDist) {
  if (!calibPoints || calibPoints.length !== 2 || !knownDist) return null;
  const d = Math.hypot(calibPoints[1].x - calibPoints[0].x, calibPoints[1].y - calibPoints[0].y);
  return d / knownDist;
};

GroupAnalysis.toUnitPoint = function (point, calibPoints, knownDist) {
  const scale = GroupAnalysis.pxPerUnit(calibPoints, knownDist);
  if (!scale || !point) return null;
  return { x: point.x / scale, y: point.y / scale };
};

GroupAnalysis.createEditor = function (container, { imageDataUrl, existing, onChange }) {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'group-editor';

  const toolbar = document.createElement('div');
  toolbar.className = 'group-toolbar';
  toolbar.innerHTML = `
    <div class="ga-mode-row">
      <button type="button" data-mode="calibrate" class="btn small">1. Set scale</button>
      <button type="button" data-mode="mark" class="btn small">2. Mark holes</button>
      <button type="button" data-action="undo" class="btn small ghost">Undo last point</button>
      <button type="button" data-action="clear" class="btn small ghost">Clear all</button>
    </div>
    <div class="ga-calib-row">
      <label>Known distance between the two calibration points:</label>
      <input type="number" step="0.001" class="ga-known-dist" placeholder="e.g. 1.0" style="width:80px">
      <select class="ga-unit"><option value="in">inches</option><option value="mm">mm</option></select>
    </div>
    <p class="ga-hint">Tap two points a known distance apart (a ruler in frame, or a known target feature) to set scale. Then switch to "Mark holes" and tap the center of each shot hole.</p>
  `;

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'ga-canvas-wrap';
  const canvas = document.createElement('canvas');
  canvasWrap.appendChild(canvas);

  const resultBox = document.createElement('div');
  resultBox.className = 'ga-result';

  wrap.appendChild(toolbar);
  wrap.appendChild(canvasWrap);
  wrap.appendChild(resultBox);
  container.appendChild(wrap);

  const state = {
    mode: 'calibrate',
    calibPoints: existing?.calibPoints || [],
    knownDist: existing?.knownDist || null,
    unit: existing?.unit || Units.defaultPhotoUnit(),
    holes: existing?.holes || [],
    img: null,
  };

  const img = new Image();
  img.onload = () => {
    const maxW = Math.min(820, container.clientWidth || 700);
    const scale = maxW / img.width;
    canvas.width = maxW;
    canvas.height = img.height * scale;
    canvas._imgScale = scale;
    state.img = img;
    render();
  };
  img.src = imageDataUrl;

  const knownDistInput = toolbar.querySelector('.ga-known-dist');
  const unitSelect = toolbar.querySelector('.ga-unit');
  if (state.knownDist) knownDistInput.value = state.knownDist;
  unitSelect.value = state.unit;

  toolbar.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.mode;
      toolbar.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
  toolbar.querySelector('[data-action="undo"]').addEventListener('click', () => {
    if (state.mode === 'calibrate') state.calibPoints.pop();
    else state.holes.pop();
    render();
    emit();
  });
  toolbar.querySelector('[data-action="clear"]').addEventListener('click', () => {
    if (state.mode === 'calibrate') state.calibPoints = [];
    else state.holes = [];
    render();
    emit();
  });
  knownDistInput.addEventListener('input', () => { state.knownDist = parseFloat(knownDistInput.value) || null; emit(); });
  unitSelect.addEventListener('change', () => { state.unit = unitSelect.value; emit(); });
  addZoomControls(toolbar, canvas, canvasWrap);

  canvas.addEventListener('click', (e) => {
    const { x, y } = canvasPointFromEvent(canvas, e);
    if (state.mode === 'calibrate') {
      if (state.calibPoints.length >= 2) state.calibPoints = [];
      state.calibPoints.push({ x, y });
    } else {
      state.holes.push({ x, y });
    }
    render();
    emit();
  });

  toolbar.querySelector('[data-mode="calibrate"]').classList.add('active');

  function render() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (state.img) ctx.drawImage(state.img, 0, 0, canvas.width, canvas.height);

    // calibration points + line
    ctx.strokeStyle = '#b8863b';
    ctx.fillStyle = '#b8863b';
    ctx.lineWidth = 2;
    state.calibPoints.forEach((p) => drawPoint(ctx, p.x, p.y, '#b8863b'));
    if (state.calibPoints.length === 2) {
      ctx.beginPath();
      ctx.moveTo(state.calibPoints[0].x, state.calibPoints[0].y);
      ctx.lineTo(state.calibPoints[1].x, state.calibPoints[1].y);
      ctx.stroke();
    }

    // holes
    state.holes.forEach((p, i) => {
      drawPoint(ctx, p.x, p.y, '#c0483b');
      ctx.fillStyle = '#e8e4da';
      ctx.font = '11px monospace';
      ctx.fillText(String(i + 1), p.x + 7, p.y - 7);
    });

    updateResult();
  }

  function pxPerUnit() {
    if (state.calibPoints.length !== 2 || !state.knownDist) return null;
    const d = Math.hypot(state.calibPoints[1].x - state.calibPoints[0].x, state.calibPoints[1].y - state.calibPoints[0].y);
    return d / state.knownDist;
  }

  function updateResult() {
    const scale = pxPerUnit();
    if (!scale) {
      resultBox.innerHTML = `<p class="ga-muted">Set two calibration points and a known distance to calculate group size.</p>`;
      return;
    }
    if (state.holes.length < 2) {
      resultBox.innerHTML = `<p class="ga-muted">Mark at least 2 shot holes to calculate group size. (${state.holes.length} marked)</p>`;
      return;
    }
    const result = Stats.groupSizeFromPoints(state.holes, scale);
    resultBox.innerHTML = `
      <div class="ga-stats">
        <span><strong>${result.shotCount}</strong> holes marked</span>
        <span>Extreme spread: <strong>${result.extremeSpread} ${state.unit}</strong></span>
        <span>Mean radius: <strong>${result.meanRadius} ${state.unit}</strong></span>
      </div>`;
  }

  function emit() {
    const scale = pxPerUnit();
    const result = state.holes.length >= 2 && scale ? Stats.groupSizeFromPoints(state.holes, scale) : null;
    if (result) {
      result.centroidUnits = { x: result.centroidPx.x / scale, y: result.centroidPx.y / scale };
    }
    onChange({
      calibPoints: state.calibPoints,
      knownDist: state.knownDist,
      unit: state.unit,
      holes: state.holes,
      imageDataUrl,
      groupSize: result,
    });
  }
};

// ---------- Shared-target support (Ladder / Tall Target) ----------
// These tests fire multiple charges at ONE shared target photo. Calibration happens once
// at the test-run level; each step then places a single labeled point on that same image.
// All points are stored in natural image-pixel space (not display-canvas space) so they
// stay valid no matter what screen size they were placed or later viewed on.

GroupAnalysis.createSharedCalibrationEditor = function (container, { imageDataUrl, existing, onChange }) {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'group-editor';
  const toolbar = document.createElement('div');
  toolbar.className = 'group-toolbar';
  toolbar.innerHTML = `
    <div class="ga-calib-row">
      <label>Known distance between the two calibration points:</label>
      <input type="number" step="0.001" class="ga-known-dist" placeholder="e.g. 1.0" style="width:80px">
      <select class="ga-unit"><option value="in">inches</option><option value="mm">mm</option></select>
      <button type="button" class="btn small ghost" data-action="clear">Clear</button>
    </div>
    <p class="ga-hint">Tap two points a known distance apart, once for this whole target. Each charge step will then mark its own shot location on this same image below.</p>
  `;
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'ga-canvas-wrap';
  const canvas = document.createElement('canvas');
  canvasWrap.appendChild(canvas);
  wrap.appendChild(toolbar);
  wrap.appendChild(canvasWrap);
  container.appendChild(wrap);

  const state = {
    calibPoints: existing?.calibPoints || [], // natural image space
    knownDist: existing?.knownDist || null,
    unit: existing?.unit || Units.defaultPhotoUnit(),
  };
  const knownDistInput = toolbar.querySelector('.ga-known-dist');
  const unitSelect = toolbar.querySelector('.ga-unit');
  if (state.knownDist) knownDistInput.value = state.knownDist;
  unitSelect.value = state.unit;

  let displayScale = 1;
  const img = new Image();
  img.onload = () => {
    const maxW = Math.min(820, container.clientWidth || 700);
    displayScale = maxW / img.naturalWidth;
    canvas.width = maxW;
    canvas.height = img.naturalHeight * displayScale;
    render();
  };
  img.src = imageDataUrl;

  canvas.addEventListener('click', (e) => {
    const { x: cx, y: cy } = canvasPointFromEvent(canvas, e);
    const natX = cx / displayScale;
    const natY = cy / displayScale;
    if (state.calibPoints.length >= 2) state.calibPoints = [];
    state.calibPoints.push({ x: natX, y: natY });
    render();
    emit();
  });
  toolbar.querySelector('[data-action="clear"]').addEventListener('click', () => {
    state.calibPoints = [];
    render();
    emit();
  });
  knownDistInput.addEventListener('input', () => { state.knownDist = parseFloat(knownDistInput.value) || null; emit(); });
  unitSelect.addEventListener('change', () => { state.unit = unitSelect.value; emit(); });
  addZoomControls(toolbar, canvas, canvasWrap);

  function render() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    state.calibPoints.forEach((p) => drawPoint(ctx, p.x * displayScale, p.y * displayScale, '#b8863b'));
    if (state.calibPoints.length === 2) {
      ctx.strokeStyle = '#b8863b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(state.calibPoints[0].x * displayScale, state.calibPoints[0].y * displayScale);
      ctx.lineTo(state.calibPoints[1].x * displayScale, state.calibPoints[1].y * displayScale);
      ctx.stroke();
    }
  }
  function emit() {
    onChange({ imageDataUrl, calibPoints: state.calibPoints, knownDist: state.knownDist, unit: state.unit });
  }
};

GroupAnalysis.createPointPicker = function (container, { sharedPhoto, myLabel, myPoint, otherPoints, onChange }) {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'group-editor';
  const hint = document.createElement('p');
  hint.className = 'ga-hint';
  hint.textContent = `Tap this step's shot location on the shared target (labeled "${myLabel}"). Other steps' points are shown for reference.`;
  const toolbar = document.createElement('div');
  toolbar.className = 'group-toolbar';
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'ga-canvas-wrap';
  const canvas = document.createElement('canvas');
  canvasWrap.appendChild(canvas);
  const resultBox = document.createElement('div');
  resultBox.className = 'ga-result';
  wrap.appendChild(hint);
  wrap.appendChild(toolbar);
  wrap.appendChild(canvasWrap);
  wrap.appendChild(resultBox);
  container.appendChild(wrap);
  addZoomControls(toolbar, canvas, canvasWrap);

  let displayScale = 1;
  let point = myPoint ? { ...myPoint } : null; // natural image space
  const img = new Image();
  img.onload = () => {
    const maxW = Math.min(820, container.clientWidth || 700);
    displayScale = maxW / img.naturalWidth;
    canvas.width = maxW;
    canvas.height = img.naturalHeight * displayScale;
    render();
  };
  img.src = sharedPhoto.imageDataUrl;

  canvas.addEventListener('click', (e) => {
    const { x: cx, y: cy } = canvasPointFromEvent(canvas, e);
    point = { x: cx / displayScale, y: cy / displayScale };
    render();
    emit();
  });

  function render() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (sharedPhoto.calibPoints?.length === 2) {
      ctx.strokeStyle = 'rgba(184,134,59,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sharedPhoto.calibPoints[0].x * displayScale, sharedPhoto.calibPoints[0].y * displayScale);
      ctx.lineTo(sharedPhoto.calibPoints[1].x * displayScale, sharedPhoto.calibPoints[1].y * displayScale);
      ctx.stroke();
    }
    (otherPoints || []).forEach((op) => {
      drawPoint(ctx, op.x * displayScale, op.y * displayScale, '#8b8a80', 4);
      const ctxFont = ctx.font;
      ctx.fillStyle = '#8b8a80';
      ctx.font = '10px monospace';
      ctx.fillText(String(op.label), op.x * displayScale + 6, op.y * displayScale - 6);
      ctx.font = ctxFont;
    });
    if (point) {
      drawPoint(ctx, point.x * displayScale, point.y * displayScale, '#c0483b', 6);
      ctx.fillStyle = '#e8e4da';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(String(myLabel), point.x * displayScale + 8, point.y * displayScale - 8);
    }
    resultBox.innerHTML = point
      ? `<p class="ga-muted">Point placed. Tap again anywhere on the image to move it.</p>`
      : `<p class="ga-muted">Tap the target to mark this step's shot location.</p>`;
  }
  function emit() { onChange(point); }
};

GroupAnalysis.renderComposite = function (canvas, sharedPhoto, points) {
  // points: [{x, y, label}] in natural image space — draws the full shared target
  // annotated with every step's point at once, for the test-run analysis view.
  const img = new Image();
  img.onload = () => {
    const maxW = Math.min(820, canvas.parentElement?.clientWidth || 700);
    const scale = maxW / img.naturalWidth;
    canvas.width = maxW;
    canvas.height = img.naturalHeight * scale;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (sharedPhoto.calibPoints?.length === 2) {
      ctx.strokeStyle = 'rgba(184,134,59,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sharedPhoto.calibPoints[0].x * scale, sharedPhoto.calibPoints[0].y * scale);
      ctx.lineTo(sharedPhoto.calibPoints[1].x * scale, sharedPhoto.calibPoints[1].y * scale);
      ctx.stroke();
    }
    points.forEach((p) => {
      drawPoint(ctx, p.x * scale, p.y * scale, '#c0483b', 5);
      ctx.fillStyle = '#e8e4da';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(String(p.label), p.x * scale + 7, p.y * scale - 7);
    });
  };
  img.src = sharedPhoto.imageDataUrl;
};

window.GroupAnalysis = GroupAnalysis;
