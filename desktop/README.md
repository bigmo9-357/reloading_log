# Reload Log desktop build

Wraps the same local server (`server/app.js`) in an Electron window so users need no Node install.
Data location is unchanged: `%APPDATA%\ReloadLog`.

Build on a Windows machine (recommended, needed for the NSIS installer):

    cd desktop
    npm install
    npm run dist:win      # -> dist\ReloadLog-Setup-<version>.exe

Run without packaging: `npm start`. Headless self-check: `npm run smoke`.

Notes: the installer is unsigned (Windows SmartScreen will warn). No auto-update yet.
Cross-building the NSIS installer from Linux needs Wine; `dist/win-unpacked` (a runnable folder) builds without it.
