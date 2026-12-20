@echo off
rem Project Merge server - double-click to start (close this window to stop)
chcp 65001 >nul
cd /d "%~dp0"
python server.py %*
echo.
echo Server stopped. Press any key to close.
pause >nul
