# Changelog

## 2.4.0
- **Metric units and a Settings page.** Choose velocity (fps or m/s), weight (gr or g), length (in or mm), temperature (°F or °C) and altitude (ft or m), or pick the US or Metric preset. Entry boxes, tables, charts, the analysis text, CSV exports and printed lot labels all follow the choice, and every box shows its unit. Your saved data is not converted or changed: numbers are stored in their original units and converted only on screen, so you can switch back and forth freely. The analysis always runs on the stored numbers, so results do not depend on the display unit. Chronograph CSV files whose velocity column says m/s or fps are read in that unit.
- **Component inventory.** A new page lists your powders, bullets, primers and brass with maker, details, the manufacturer's lot number and the quantity you received. They appear as drop-downs when you build a lot (powder, bullet, primer, brass, and their lot numbers fill in together) and when you add a step or set step defaults (primer, bullet). You can still type anything that is not in the inventory. Each item shows an estimated amount used and left, worked out from the lots built from it (powder: charge × rounds loaded; bullets and primers: rounds loaded; brass is not counted because it is reused). The estimate is arithmetic on what you entered and flags lots with missing numbers. Items can be retired (hidden from the drop-downs), edited, deleted and exported to CSV. Exports and backups include the inventory, and the data format version is now 3, so an older app refuses a newer export instead of silently dropping the inventory.
- **Target photos are now image files** in a `photos` folder inside the data folder, instead of being stored inside the database. Existing photos are moved out automatically on first start, after a safety backup. A `.sqlite` backup holds the records only; photos stay in the folder, and the app never deletes a picture that a backup still needs. Export includes the pictures.
- Fixed: the velocity chart on the rifle page was hard to read in the light theme.
- Added `docs/TESTER-GUIDE.md`.
- Updated the GitHub Actions used for builds (clears the Node.js 20 warning).

## 2.3.4
- Fixed wording on the home screen that still said data lives only in the browser. Data is saved on the computer with automatic daily backups.
- New README with screenshots, a project website (docs/), a first-impressions feedback template, and `scripts/screenshots.js` to regenerate the screenshots.

## 2.3.3
- Fixed (Windows): a damaged database file was not set aside before the backup was restored, because the integrity check kept the file open. The check now always releases it, and falls back to copying the damaged file if it cannot be moved.
- CI: the two operating systems no longer cancel each other when one fails.

## 2.3.2
- License (PolyForm Noncommercial 1.0.0), licensing summary, trademark policy, contributor terms, security policy, third-party notices, issue and pull request templates, release check script. The installer shows the license.

## 2.3.1
- Windows release workflow and releasing guide.

## 2.3.0
- Printable lot labels: 2 x 4 in, 1 x 2 5/8 in and plain-paper layouts, copies, skip, handload reminder line.
- Lot form: headstamp and CBTO fields.

## 2.2.0
- Chart picker: velocity by step with SD/ES whiskers, change between steps, shot-by-shot string, running ES, group size, group centers (POI), vertical impact, velocity vs temperature.

## 2.1.1
- Fixed: charts failed to draw ("getComputedStyle" of null).

## 2.1.0
- Desktop app (Electron) wrapper; Chart.js bundled locally (no internet needed).

## 2.0.0
- Local SQLite database owned by a local server; backups, restore, integrity check, schema versioning.
- Ammo inventory; first-run notice; automated tests.

## 1.x
- Test types (Satterlee, OCW, ladder, round robin, tall target, seating depth, temperature, custom), velocity statistics, target-photo group analysis, published-data comparison.
