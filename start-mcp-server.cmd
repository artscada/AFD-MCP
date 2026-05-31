@echo off
setlocal
cd /d "%~dp0"
"C:\nodejs\node.exe" "dist\index.js"
exit /b %ERRORLEVEL%
