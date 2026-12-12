# Changelog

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
