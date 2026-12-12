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
