# How the numbers are calculated

All math lives in `js/stats.js` and is checked by `test/stats.test.js` against values worked out by hand.

| Measure | Definition |
|---|---|
| n | Count of shots with a numeric velocity that are not marked excluded |
| Average | Arithmetic mean, shown to 0.1 fps |
| SD | **Sample** standard deviation, divisor n-1, shown to 0.1 fps. With one shot SD is 0. |
| ES | Maximum minus minimum velocity (not rounded) |
| Group extreme spread | Largest center-to-center distance between any two marked holes, divided by the calibrated pixels-per-unit |
| Mean radius | Average distance from the centroid of the marked holes, same scaling |
| Velocity flat region | For every run of 3 consecutive steps: score = |change in average velocity / change in charge| + 0.5 x average SD. The lowest score wins. It describes the data only. |

Rules that tests enforce: excluded shots never count; analysis wording never says a load is safe, best, optimal or recommended; fewer than 3 usable steps returns "not enough data" instead of a guess.

Known limits: the flat-region window is fixed at 3 steps; analysis text currently shows group sizes in inches regardless of the unit chosen when calibrating.
