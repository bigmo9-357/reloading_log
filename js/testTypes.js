// testTypes.js — defines the data schema and analysis mode for each range-test protocol.
// This is the core of "select a test, get exactly the fields that test needs."

// Each test's x axis measures one quantity; its label follows the unit the user picked (see units.js).
const _ttUnits = () => (typeof Units !== 'undefined' ? Units : require('./units.js'));
const xAxisOf = (field, quantity, name) => ({ field, quantity, get label() { return `${name} (${_ttUnits().label(quantity)})`; } });

const TEST_TYPES = {
  satterlee: {
    label: 'Satterlee (velocity node finder)',
    blurb: 'One shot per charge across an incrementing ladder. Chronograph data only — finds a flat region in the velocity/charge curve.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 1,
    photoRequired: false,
    velocityRequired: true,
    analysis: 'velocityFlatSpot',
    minSteps: 6,
  },
  ocw: {
    label: 'OCW (Optimal Charge Weight)',
    blurb: '3+ shot groups per charge, same point of aim. Looks for the charge range where group centers (point of impact) stay consistent, not just where groups are smallest.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 3,
    photoRequired: true,
    velocityRequired: false,
    analysis: 'poiConvergence',
    minSteps: 3,
  },
  ladder: {
    label: 'Ladder / Audette',
    blurb: 'Single shot per charge, same point of aim, one shared target at distance. Charges that land in a vertical cluster suggest a node.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 1,
    photoRequired: true,
    sharedTarget: true,
    velocityRequired: false,
    analysis: 'clusterOnSharedTarget',
    minSteps: 6,
  },
  roundRobin: {
    label: 'Round Robin (group comparison)',
    blurb: 'Standard 5-shot groups per charge weight, compared for group size.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 5,
    photoRequired: true,
    velocityRequired: false,
    analysis: 'groupSizeVsX',
    minSteps: 3,
  },
  tallTarget: {
    label: 'Tall Target (node confirmation)',
    blurb: 'Fires a suspected node\u2019s charge range at one point of aim on a tall target at distance. Checks that vertical spread stays minimal despite velocity variance.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 1,
    photoRequired: true,
    sharedTarget: true,
    velocityRequired: true,
    analysis: 'verticalDispersion',
    minSteps: 4,
  },
  seatingDepth: {
    label: 'Seating Depth / CBTO',
    blurb: 'Same charge, varying cartridge base-to-ogive in small increments.',
    xAxis: xAxisOf('cbto', 'length', 'CBTO'),
    shotsPerStep: 3,
    photoRequired: true,
    velocityRequired: false,
    analysis: 'groupSizeVsX',
    minSteps: 3,
  },
  tempSensitivity: {
    label: 'Temperature Sensitivity',
    blurb: 'Same recipe fired across a range of temperatures. Tracks velocity shift with temperature.',
    xAxis: xAxisOf('temperatureF', 'temp', 'Temperature'),
    shotsPerStep: 3,
    photoRequired: false,
    velocityRequired: true,
    analysis: 'velocityVsTemp',
    minSteps: 3,
  },
  custom: {
    label: 'Custom / Manual Log',
    blurb: 'Free-form logging with no guided analysis. Use this if your test doesn\u2019t fit the patterns above.',
    xAxis: xAxisOf('chargeWeight', 'weight', 'Charge Weight'),
    shotsPerStep: 1,
    photoRequired: false,
    velocityRequired: false,
    analysis: 'none',
    minSteps: 1,
  },
};

if (typeof window !== 'undefined') window.TEST_TYPES = TEST_TYPES;
if (typeof module !== 'undefined') module.exports = TEST_TYPES;
