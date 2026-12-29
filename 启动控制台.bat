@echo off
chcp 65001 >nul
title SakuraEDA MCP - Hub Console (Daemon)
cd /d "%~dp0"

echo.
echo  ============================================================
echo    SakuraEDA MCP  -  Hub Console  [daemon mode]
echo  ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [X] Node.js not found. Install Node.js LTS: https://nodejs.org
  echo.
  pause
  exit /b 1
)

echo  [1/3] Checking dependencies...
if not exist "node_modules" (
  echo        First run, installing dependencies ^(1-3 min^)...
  call npm install
  if errorlevel 1 ( echo  [X] npm install failed & pause & exit /b 1 )
) else (
  echo        OK
)

echo.
echo  [2/3] Checking supervisor status...
node "bin\sakura-hubd.js" --status

echo.
echo  [3/3] Starting daemon ^(auto-restart on crash^)...
echo.
node "bin\sakura-hubd.js" --daemon --open

echo.
echo  ------------------------------------------------------------
echo    Console     http://127.0.0.1:7357/
echo    Guide       http://127.0.0.1:7357/guide
echo    Mobile      http://127.0.0.1:7357/m/
echo    Website     http://127.0.0.1:7357/site/
echo  ------------------------------------------------------------
echo.
echo  The daemon keeps running in the background:
echo    status : node bin\sakura-hubd.js --status
echo    stop   : double-click the stop .bat
echo    log    : %%USERPROFILE%%\.lceda-mcp\logs\hub.log
echo.
echo  Press any key to close this window (the service keeps running).
pause >nul
