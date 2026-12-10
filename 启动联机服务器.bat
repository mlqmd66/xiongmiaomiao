@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 忍界决斗场 联机对战服务器...
node server.js
pause
