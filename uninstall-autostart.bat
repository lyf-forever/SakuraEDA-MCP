@echo off
chcp 65001 >nul
title SakuraEDA MCP - Remove Autostart

set "TARGET=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SakuraEDA-Hub.vbs"

echo.
echo  ============================================================
echo    SakuraEDA MCP  -  Remove auto-start
echo  ============================================================
echo.

if exist "%TARGET%" (
  del /f /q "%TARGET%"
  echo  [OK] Removed auto-start shortcut.
) else (
  echo  [i] Auto-start was not installed.
)

echo.
pause
