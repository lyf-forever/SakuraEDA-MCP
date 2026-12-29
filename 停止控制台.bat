@echo off
chcp 65001 >nul
title SakuraEDA MCP - Stop Console
node "%~dp0bin\sakura-hubd.js" --stop
echo.
timeout /t 3 >nul
