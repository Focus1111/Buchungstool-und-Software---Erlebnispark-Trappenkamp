@echo off
setlocal
cd /d "%~dp0"

set "NODE=%~dp0runtime\node.exe"
if not exist "%NODE%" (
  echo Portable Node-Laufzeit fehlt. Bitte das ZIP zuerst vollstaendig entpacken.
  pause
  exit /b 1
)

if not exist "node_modules\qrcode\package.json" (
  echo Paketdateien sind unvollstaendig. Bitte das ZIP erneut vollstaendig entpacken.
  pause
  exit /b 1
)

"%NODE%" -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 (
  echo Die mitgelieferte Node-Version ist zu alt oder kann nicht gestartet werden.
  pause
  exit /b 1
)

if not exist "testdaten" mkdir "testdaten"
set "DATABASE_PATH=%~dp0testdaten\bookings.sqlite"
set "PORT=4178"

"%NODE%" prepare-test-data.js
if errorlevel 1 (
  echo Testdaten konnten nicht vorbereitet werden.
  pause
  exit /b 1
)

echo Starte den lokalen Testserver.
start "ErlebnisWald Testserver" /D "%~dp0" "%NODE%" server.js
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4178/"
echo.
echo Buchungsseite: http://127.0.0.1:4178/
echo Familienportal: http://127.0.0.1:4178/gast
echo Mitarbeiterbereich: http://127.0.0.1:4178/team
echo Admin-Testzugang: test-admin@example.invalid / Trappenkamp-Test-2026!
echo Familien-Testzugang: test-familie@example.invalid / Trappenkamp-Familie-2026!
