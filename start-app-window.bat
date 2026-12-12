@echo off
rem Starts Reload Log in its own app window (no browser tabs or address bar).
rem The server runs hidden and stops by itself shortly after you close the window.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)
start "" /min cmd /c "node --disable-warning=ExperimentalWarning server.js --app"
