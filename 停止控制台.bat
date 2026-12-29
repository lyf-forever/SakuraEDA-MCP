@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title SakuraEDA MCP - Stop Console
echo Looking for process listening on port 7357...
set KILLED=0
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :7357 ^| findstr LISTENING') do (
  echo Killing PID=%%p
  taskkill /F /PID %%p >nul 2>nul
  set KILLED=1
)
echo.
if "!KILLED!"=="1" (
  echo [OK] Console stopped.
) else (
  echo [i] Nothing was listening on 7357 - service was already stopped.
)
