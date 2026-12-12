@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org then run this again.
  start "" https://nodejs.org
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning server.js
echo.
echo Reload Log has stopped. If this was unexpected, the messages above explain why.
pause
