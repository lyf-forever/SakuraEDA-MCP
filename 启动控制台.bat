@echo off
chcp 65001 >nul
title 电小樱 · SakuraEDA MCP - Hub 控制台
cd /d "%~dp0"

echo.
echo  ============================================================
echo    电小樱 . SakuraEDA MCP   控制台启动器
echo  ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [X] 找不到 Node.js
  echo      请安装 Node.js LTS： https://nodejs.org
  echo.
  pause
  exit /b 1
)

echo  [1/3] 检查依赖...
if not exist "node_modules" (
  echo        首次运行，正在安装依赖（约 1-3 分钟）...
  call npm install
  if errorlevel 1 ( echo  [X] npm install 失败 & pause & exit /b 1 )
) else (
  echo        已就绪
)

echo.
echo  [2/3] 环境体检...
call npx lceda-mcp doctor

echo.
echo  [3/3] 启动控制台（保持此窗口开启，关闭即停止服务）
echo.
echo  ------------------------------------------------------------
echo    ⚡ 控制台    http://127.0.0.1:7357/
echo    📖 使用指南  http://127.0.0.1:7357/guide
echo    📱 手机端    http://127.0.0.1:7357/m/
echo    🌸 个人网站  http://127.0.0.1:7357/site/
echo  ------------------------------------------------------------
echo.

start "" "http://127.0.0.1:7357/guide"
call npx lceda-mcp hub --port 7357

echo.
echo 服务已停止。
pause
