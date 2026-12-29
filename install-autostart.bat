@echo off
chcp 65001 >nul
title SakuraEDA MCP - Install Autostart
cd /d "%~dp0"

echo.
echo  ============================================================
echo    SakuraEDA MCP  -  Install auto-start on login
echo  ============================================================
echo.

cscript //nologo "tools\make-autostart.vbs"

echo.
echo  Done. The Hub daemon will start automatically when you log in.
echo  Remove it with: uninstall-autostart.bat
echo.
pause
