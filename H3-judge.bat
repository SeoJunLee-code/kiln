@echo off
chcp 65001 >nul
rem H3 screen judging: double-click this file. It must stay in the kiln folder.
cd /d "%~dp0"
set "ARCHIVE=%~dp0..\_archive\kiln-compare"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist "%ARCHIVE%" (
  echo Cannot find the archive folder:
  echo   %ARCHIVE%
  echo The _archive folder must sit next to the kiln folder.
  pause
  exit /b 1
)

echo H3 judging. Keys: Enter = pass / f = fail / s = skip / r = relaunch game / q = save and quit
echo Progress is saved; run this file again to continue.
echo.
node scripts/judge.ts "%ARCHIVE%" --spec H3 --engine "%ARCHIVE%\engine-1f50d8d"

echo.
echo ===== Summary =====
node scripts/judge.ts "%ARCHIVE%" --spec H3 --report
echo.
pause
