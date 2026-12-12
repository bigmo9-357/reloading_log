# Reload Log 2.0

Local-first tracker for ammunition reloading data: lots, test runs (Satterlee, OCW, Ladder, Round Robin, Tall Target, Seating Depth, Temperature, Custom), velocity statistics, target-photo group measurement, published-data comparison, and an ammo inventory by lot.

It records and analyzes your own data. It does not recommend, validate or certify any load.

## Run it

Requires **Node.js 22.13 or newer** (current LTS): https://nodejs.org . Nothing else to install.

- **Windows:** double-click `start.bat` (shows a console you can read), or `start-app-window.bat` for a clean app window with no browser tabs. To get a Desktop icon, right-click `create-desktop-shortcut.ps1` and choose Run with PowerShell.
- **Mac/Linux:** `./start.command` or `./start.sh`.
- Or: `npm start`, then open http://localhost:8080 .

Your data is stored in a database file in your user profile (the exact folder is shown under **Data & Storage**), with automatic daily backups, so closing the browser, clearing its data, or changing the port never loses it. Coming from the earlier browser-only version? The app offers to move that data in on first start, or use Import with an old export file.

If it will not start: run it from a Command Prompt (`node server.js`) and read the message. "Port in use" means another copy is running. "Node.js 22.13 or newer" means update Node.

## Tests

`npm test` (details in docs/ARCHITECTURE.md). Statistics definitions: docs/STATS.md.

---

## Features

- Test types: Satterlee, OCW, Ladder, Round Robin, Tall Target, Seating Depth, Temperature Sensitivity, Custom, each asking only for the data it needs.
- Quick velocity entry grid, keyboard-first shot entry, paste from a chronograph, CSV import, typo flags.
- Target photo calibration and group measurement; shared-target tests.
- Published data comparison with mismatch and above-published-max flags.
- Ammo inventory: every lot with how it is loaded, rounds on hand, use log, cross-reference by component.
- Undo for deletes, duplicate steps and test runs, printable range card, CSV export, light theme and larger text.
- Backups, restore, validated import/export, diagnostics (Data & Storage).

## License

Free for personal and other noncommercial use; the source is available to read and change. Selling it, or using it in a paid product or service, needs a commercial license from the owner. This is the PolyForm Noncommercial License 1.0.0 (see [LICENSE](LICENSE) and the plain-language [LICENSING.md](LICENSING.md)). The name "Reload Log" is covered separately in [TRADEMARK.md](TRADEMARK.md). Contributions are welcome under [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues as described in [SECURITY.md](SECURITY.md).

## Lot labels

"Print label" on a lot page, or tick lots in Ammo Inventory and use "Print labels". Each label shows caliber, lot #, date, bullet, powder and charge, primer, brass (headstamp, make, times fired before), COAL / CBTO and notes, with write-in lines for anything left blank. Sizes: 2 x 4 in (10 per page, Avery 5163 layout), 1 x 2 5/8 in (30 per page, Avery 5160 layout) and plain paper with cut lines. You can set copies, skip labels already used on a part-used sheet, and turn off the handload reminder line. Print at 100% / actual size. Labels only print what you entered; they never add advice.

## Charts

Each test run has a chart picker under its analysis table. Tabs: velocity by step (with SD or lowest-to-highest whiskers), change between steps, shot-by-shot string (average and one-SD band), running ES, group size (with optional velocity line), group centers (POI), vertical impact on a shared target, and velocity vs temperature with a straight-line fit. Only views that suit the test and have enough data are enabled; the rest are greyed out with the reason. Charts describe your own data and never rank loads. The math lives in `js/charts.js` (`Charts.calc`) and is unit-tested.

## Not done yet

- Desktop wrapper (Electron, `desktop/`) is built but the Windows installer (.exe) and the app window are untested on real Windows; auto-update and code signing are not done.
- Moving the UI to a component framework with TypeScript; photos stored as files instead of inside records.
- Accessibility audit; metric units and settings; real chronograph-format importers; component inventory ledger; sync and phone entry; automatic hole detection.
