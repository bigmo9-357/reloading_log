# Reload Log

**A private, offline logbook for ammunition reloaders.** Keep every lot, test and chronograph string in one place, see your own velocity data as charts, and print lot labels for the ammo box.

[**Download for Windows**](https://github.com/bigmo9-357/reloading_log/releases/latest) · [Website](https://bigmo9-357.github.io/reloading_log/) · [Share feedback](https://github.com/bigmo9-357/reloading_log/issues/new/choose)

![Velocity-by-step chart with standard-deviation whiskers](docs/screenshots/03-chart.png)

> **Reload Log records and analyzes the data you enter. It does not recommend, rank, or validate any load.** Always work from current published load data and watch for pressure signs. Everything in the screenshots is fictional sample data.

## What it does

- **Log the tests reloaders actually run:** Satterlee, OCW, Ladder, Round Robin, Tall Target, Seating Depth, Temperature Sensitivity, and Custom. Each asks only for the data it needs.
- **Fast velocity entry:** type or paste a whole string from your chronograph, move between boxes with Enter, import CSV, and get a flag when a number looks like a typo.
- **See your data.** Charts sit right under the table they come from, so you can check the numbers yourself:
  velocity by step, change between steps, shot-by-shot string, running extreme spread, group size, group centers, vertical impact on a shared target, and velocity versus temperature.
- **Measure groups from a photo:** calibrate a target photo, mark the holes, and get extreme spread and mean radius.
- **Compare with published data:** enter what the manual says and see where your numbers differ.
- **Track every lot you load,** tested or not: components, how many rounds are left, a use log, and a cross-reference by powder, bullet, primer or brass.
- **Print lot labels** (details below).
- **Component inventory.** Keep your powders, bullets, primers and brass with their lot numbers and quantities, then pick them from drop-downs when you build a lot or a test. It estimates how much of each you have used from the lots you built.
- **US or metric units.** Pick fps or m/s, grains or grams, inches or mm, °F or °C under **Settings (units)**. Your saved data is never converted, only what is shown and typed.
- **Your data stays yours.** It is stored in a database on your own computer, backed up automatically every day, and never sent anywhere. No account and no internet connection needed.

| Test runs and charts | Temperature sensitivity |
| --- | --- |
| ![A test run with its analysis table and chart picker](docs/screenshots/02-test-run.png) | ![Velocity versus temperature with a straight-line fit](docs/screenshots/04-temperature.png) |

| Ammo inventory | Printable lot labels |
| --- | --- |
| ![Ammo inventory table of lots with select boxes](docs/screenshots/05-ammo.png) | ![Print lot label dialog with a label preview](docs/screenshots/06-label.png) |

There is also a light theme and a larger-text option:

![Light theme](docs/screenshots/07-light.png)

## Install

### Windows (easiest)

1. Open the [latest release](https://github.com/bigmo9-357/reloading_log/releases/latest) and download **ReloadLog-Setup-&lt;version&gt;.exe**.
2. Run it. The installer is not yet code-signed, so Windows SmartScreen may say it is unrecognized. Choose **More info**, then **Run anyway**. You can compare the file's SHA-256 with the checksum file on the release page.
3. Start **Reload Log** from the Start menu.

On first start the app shows a short notice (it does not recommend or validate loads) and offers to load sample data so you can look around. Delete the sample rifle from its page when you are done.

### Run it from source (Windows, Mac, Linux)

Requires [Node.js](https://nodejs.org) **22.13 or newer**. Nothing else to install.

```
git clone https://github.com/bigmo9-357/reloading_log.git
cd reloading_log
npm start
```

Then open http://localhost:8080 . Windows users can also double-click `start.bat`, or `start-app-window.bat` for a window without browser tabs. Mac and Linux: `./start.command` or `./start.sh`.

If it will not start, run `node server.js` from a Command Prompt and read the message. "Port in use" means another copy is already running; "Node.js 22.13 or newer" means update Node.

## Your data and backups

The database lives in `%APPDATA%\ReloadLog` on Windows (the exact folder is shown under **Data & Storage** in the app). It is backed up automatically each day, and you can make a manual backup, restore from one, export everything, or import an export. If the database file is ever damaged, the app sets it aside and restores the newest backup on startup.

Target photos are saved as ordinary image files in a `photos` folder next to the database. A `.sqlite` backup contains your records only, so to move everything to another computer use **Export** (it includes the pictures) or copy the whole data folder.

## Lot labels

Use **Print label** on a lot page, or tick lots in Ammo Inventory and choose **Print labels**. Each label shows caliber, lot number, date, bullet, powder and charge, primer, brass (headstamp and how many times it was fired before), COAL / CBTO, and notes. Anything left blank prints as a write-in line.

Sizes: 2 × 4 in (10 per page, Avery 5163 layout), 1 × 2⅝ in (30 per page, Avery 5160 layout), and plain paper with cut lines. You can set the number of copies, skip labels already used on a part-used sheet, and turn off the handload reminder line. Print at 100% / actual size. Labels only print what you entered; they never add advice. Label layouts have been checked on screen and as PDF output but not yet on real label stock, so please tell us how they print on yours.

## Feedback

New to testing it? The [tester guide](docs/TESTER-GUIDE.md) lists five things to try and what is most useful to report.

First impressions are the most useful thing right now. [Tell us what worked and what didn't](https://github.com/bigmo9-357/reloading_log/issues/new/choose): bugs, confusing screens, a chronograph format you'd like imported, or a test type that is missing. Requests for built-in load data or load recommendations cannot be accepted (see above).

## License

Free for personal and other noncommercial use; the source is available to read and change. Selling it, or using it in a paid product or service, needs a commercial license from the owner. This is the PolyForm Noncommercial License 1.0.0 (see [LICENSE](LICENSE) and the plain-language [LICENSING.md](LICENSING.md)). It is source-available, not OSI "open source". The name "Reload Log" is covered separately in [TRADEMARK.md](TRADEMARK.md). Contributions are welcome under [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues as described in [SECURITY.md](SECURITY.md).

## For developers

- `npm test` runs the unit and server tests; the browser tests run too if Playwright is installed (`npm install --no-save playwright`). Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Statistics definitions are in [docs/STATS.md](docs/STATS.md).
- `node scripts/screenshots.js` regenerates the screenshots above from the built-in sample data.
- Releases: see [docs/RELEASING.md](docs/RELEASING.md). The desktop app (Electron) lives in `desktop/`.

## Not done yet

- Code signing and automatic updates for the Windows installer.
- Importers for common chronograph file formats (LabRadar, MagnetoSpeed, Garmin Xero, and others).
- Automatic hole detection on target photos; phone entry and sync.
- An accessibility audit.
- A lawyer's review of the license, trademark and contributor documents.
