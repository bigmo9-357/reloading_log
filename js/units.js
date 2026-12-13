// units.js - display units (US customary or metric) for the whole app.
//
// Stored data never changes: velocities are kept in fps, powder and bullet weights in grains,
// lengths in inches, temperatures in degrees F and altitude in feet. This module only converts
// what is SHOWN and what is TYPED, so switching units cannot alter, drift or lose a saved value.
// All analysis (stats.js) runs on the stored values; only the words and numbers it shows are converted.

const Units = (() => {
  // factor = how many display units in one stored unit.
  const DEF = {
    velocity: { fps: { label: 'fps', factor: 1, dp: 1 }, mps: { label: 'm/s', factor: 0.3048, dp: 1 } },
    weight: { gr: { label: 'gr', factor: 1, dp: 1 }, g: { label: 'g', factor: 0.06479891, dp: 3 } },
    length: { in: { label: 'in', factor: 1, dp: 3 }, mm: { label: 'mm', factor: 25.4, dp: 2 } },
    temp: { F: { label: '°F', factor: 1, dp: 1 }, C: { label: '°C', factor: 5 / 9, offset: -32, dp: 1 } },
    altitude: { ft: { label: 'ft', factor: 1, dp: 0 }, m: { label: 'm', factor: 0.3048, dp: 0 } },
  };
  const NAMES = {
    velocity: 'Velocity', weight: 'Powder and bullet weight', length: 'Length (COAL, CBTO, barrel)', temp: 'Temperature', altitude: 'Altitude',
  };
  const PRESETS = {
    us: { velocity: 'fps', weight: 'gr', length: 'in', temp: 'F', altitude: 'ft' },
    metric: { velocity: 'mps', weight: 'g', length: 'mm', temp: 'C', altitude: 'm' },
  };
  const STORAGE_KEY = 'unitPrefs';
  let prefs = { ...PRESETS.us };

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const def = (q) => DEF[q][prefs[q]] || DEF[q][PRESETS.us[q]];
  // -0 and floating noise (0.30000000000000004) must never reach the screen.
  const roundTo = (v, dp) => { const f = 10 ** dp; return Math.round(v * f) / f + 0; };

  function sanitize(p) {
    const out = { ...PRESETS.us };
    if (p && typeof p === 'object') for (const q of Object.keys(DEF)) if (typeof p[q] === 'string' && DEF[q][p[q]]) out[q] = p[q];
    return out;
  }

  const U = {
    DEF, NAMES, PRESETS,
    get prefs() { return { ...prefs }; },
    set(p) { prefs = sanitize({ ...prefs, ...p }); try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ } return U.prefs; },
    load() { try { prefs = sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch (e) { prefs = { ...PRESETS.us }; } return U.prefs; },
    // Used by tests and by the settings page preview; does not save.
    use(p) { prefs = sanitize(p); return U.prefs; },
    isDefault() { return Object.keys(DEF).every((q) => prefs[q] === PRESETS.us[q]); },
    isMetric() { return Object.keys(DEF).every((q) => prefs[q] === PRESETS.metric[q]); },

    label(q) { return def(q).label; },
    options(q) { return Object.entries(DEF[q]).map(([key, d]) => ({ key, label: d.label })); },
    decimals(q) { return def(q).dp; },

    // stored value -> number in the display unit (unrounded)
    toDisplay(q, v) {
      if (!isNum(v)) return v;
      const d = def(q);
      return d.offset !== undefined ? (v + d.offset) * d.factor : v * d.factor;
    },
    // number typed in the display unit -> stored value. Rounded to 4 decimals so repeated
    // edits cannot accumulate noise; with US units the number is returned exactly as typed.
    fromDisplay(q, v) {
      if (!isNum(v)) return v;
      const d = def(q);
      if (d.factor === 1 && d.offset === undefined) return v;
      const raw = d.offset !== undefined ? v / d.factor - d.offset : v / d.factor;
      return roundTo(raw, 4);
    },
    // difference (spread, change, slope numerator/denominator) -> display unit; no offset
    deltaToDisplay(q, v) { return isNum(v) ? v * def(q).factor : v; },
    deltaFromDisplay(q, v) { return isNum(v) ? v / def(q).factor : v; },
    // a rate "stored velocity per stored X" -> "display velocity per display X"
    rateToDisplay(numQ, denQ, v) { return isNum(v) ? (v * def(numQ).factor) / def(denQ).factor : v; },

    // rounded number for display, or the original value if it is not a number
    show(q, v) { return isNum(v) ? roundTo(U.toDisplay(q, v), def(q).dp) : v; },
    showDelta(q, v) { return isNum(v) ? roundTo(U.deltaToDisplay(q, v), def(q).dp) : v; },
    showRate(numQ, denQ, v, dp = 2) { return isNum(v) ? roundTo(U.rateToDisplay(numQ, denQ, v), dp) : v; },
    // "2700 fps" style text; empty text for missing values
    text(q, v) { return isNum(v) ? `${U.show(q, v)} ${def(q).label}` : ''; },
    // value for an <input>: '' when missing
    input(q, v) { return isNum(v) ? String(U.show(q, v)) : ''; },
    // text typed in an <input> -> stored value, or null when empty / not a number
    read(q, text) {
      if (text === '' || text === null || text === undefined) return null;
      const n = typeof text === 'number' ? text : parseFloat(String(text).replace(',', '.'));
      return Number.isFinite(n) ? U.fromDisplay(q, n) : null;
    },

    // Each test type's x axis is one of these quantities.
    xQuantity(type) { return (type && type.xAxis && type.xAxis.quantity) || 'weight'; },
    xShow(type, x) { return U.show(U.xQuantity(type), x); },
    xInput(type, x) { return U.input(U.xQuantity(type), x); },
    xRead(type, text) { return U.read(U.xQuantity(type), text); },
    // numeric x for a chart axis: converted, but not rounded to the display decimals
    xToChart(type, x) { return isNum(x) ? roundTo(U.toDisplay(U.xQuantity(type), x), 4) : x; },
    xLabelUnit(type) { return U.label(U.xQuantity(type)); },

    // The unit a new target photo is calibrated in by default.
    defaultPhotoUnit() { return prefs.length === 'mm' ? 'mm' : 'in'; },
    // Altitude follows the length choice (metric lengths -> metres), so there is one less setting to learn.
    // (Kept as its own quantity so it can be shown and read like the others.)

    // Parse velocities from text that may carry a unit ("2700", "823 m/s", "2,700 fps").
    // unitHint is 'fps' or 'mps' when the source says which; otherwise the display unit is assumed.
    storedVelocity(num, unitHint) {
      if (!isNum(num)) return num;
      if (unitHint === 'fps') return roundTo(num, 4);
      if (unitHint === 'mps') return roundTo(num / 0.3048, 4);
      return U.fromDisplay('velocity', num);
    },
  };
  U.load();
  return U;
})();

if (typeof window !== 'undefined') window.Units = Units;
if (typeof module !== 'undefined') module.exports = Units;
