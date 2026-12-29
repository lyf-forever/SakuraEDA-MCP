@echo off
chcp 65001 >nul
title 电小樱 · 停止控制台服务
echo 正在查找占用 7357 端口的进程...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :7357 ^| findstr LISTENING') do (
  echo 结束进程 PID=%%p
  taskkill /F /PID %%p >nul 2>nul
)
echo.
echo ✓ 已停止（如果没有输出 PID，说明服务本来就没在跑）
timeout /t 2 >nul
