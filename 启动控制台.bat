@echo off
chcp 65001 >nul
title SakuraEDA MCP - Hub Console
cd /d "%~dp0"

echo.
echo  ============================================================
echo    SakuraEDA MCP  -  Hub Console Launcher
echo  ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [X] Node.js not found.
  echo      Please install Node.js LTS: https://nodejs.org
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
echo  [2/3] Environment check...
echo        Note: "Hub service unreachable" below is expected here - the Hub
echo        starts in step 3. It will be healthy once the console is up.
node "bin\lceda-mcp.js" doctor

echo.
echo  [3/3] Starting console  ^(keep this window open; closing stops the service^)
echo.
echo  ------------------------------------------------------------
echo    Console     http://127.0.0.1:7357/
echo    Guide       http://127.0.0.1:7357/guide
echo    Mobile      http://127.0.0.1:7357/m/
echo    Website     http://127.0.0.1:7357/site/
echo  ------------------------------------------------------------
echo.
echo  Browser opens automatically once the server is ready ^(~1-3s^).
echo.

node "bin\lceda-mcp.js" hub --port 7357 --lan --open

echo.
echo Service stopped.
pause
