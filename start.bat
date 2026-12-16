@echo off
cd /d "%~dp0"
node --version >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 oder neuer ist erforderlich. Bitte Node.js installieren.
  pause
  exit /b 1
)
node server.js
echo.
echo Der Testserver wurde beendet.
pause
