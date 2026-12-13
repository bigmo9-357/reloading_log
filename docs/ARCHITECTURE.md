# Architecture

```
Browser (vanilla JS UI)  --HTTP /api-->  server.js (Node, 127.0.0.1 only)  -->  SQLite file in your user profile
        js/db.js                         server/schema.js  validation/migration     reload-log.sqlite
                                         server/store.js   transactions/backups      backups/  logs/
```

- **Storage**: one SQLite file (Node's built-in `node:sqlite`, so nothing to install). Windows: `%APPDATA%\ReloadLog`. macOS: `~/Library/Application Support/ReloadLog`. Linux: `~/.local/share/reload-log`. Override with `RELOAD_LOG_DATA`.
- **Records**: `records(store, id, parent, data JSON, updated_at)`; `parent` is indexed (firearm -> lot -> test run -> step -> shot).
- **Atomicity**: multi-record changes (delete with undo, duplicate run, import, restore) run as one transaction through `/api/batch` or `/api/import`.
- **Backups**: automatic about daily (newest 14 kept), plus a safety copy before every import or restore. A file that fails SQLite's integrity check is set aside and rebuilt from the newest backup.
- **Schema**: `SCHEMA_VERSION` in `server/schema.js`. Exports are wrapped in `{app, schemaVersion, data}`. Add an entry to `MIGRATIONS` whenever the record shape changes; files from newer versions are refused.
- **Security**: server binds to 127.0.0.1; requests must have the right Host header and a custom `X-Reload-Log` header and an own Origin; only app files are served; content security policy blocks inline scripts.
- **Quiet app window** (`--app`): opens Edge or Chrome in app mode on Windows and exits about 2 minutes after the window stops pinging.

## Tests

`npm test` runs everything under `test/`: stats reference values, schema validation, store and backup behavior, API security, and (if Playwright is installed) browser tests. Unit/API tests need nothing but Node.

## Component inventory (2.4.0)

The `components` store holds `{ kind, name, maker, details, lotNumber, quantity, unit, acquired, notes, retired }`. A lot points at the items it was built from with `powderComponentId`, `bulletComponentId`, `primerComponentId` and `brassComponentId`; those are set only when an item is picked from a drop-down, and typing over the name clears the pick. Used and remaining amounts are never stored: `Components.estimateUsed` (`js/components.js`) works them out from the linked lots each time. Schema version 3 added the store.

## Units and photos (2.4.0)

- **Units.** Everything is stored in fps, grains, inches, degrees F and feet. `js/units.js` converts only at the edges: what is shown and what is typed. `Stats` runs on stored values and converts the words in its summaries; the charts get a display-unit copy of the step data (`toShownStepData` in `js/ux.js`). `test/units.test.js` includes a scan that fails if a screen hardcodes a unit label again.
- **Photos.** `server/store.js` moves picture data URLs out of records into content-addressed files in `<data>/photos/` (sha256 name) and serves them at `/photos/<name>`. Backups are `.sqlite` files of records only; `gcPhotos` never deletes a file that a current record or any readable backup references, and gives up if a backup cannot be read. Export embeds the pictures; import writes them back out as files.
