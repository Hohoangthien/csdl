@echo off
setlocal
cd /d "%~dp0\.."
if "%~1"=="" (set MODE=all) else (set MODE=%~1)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0check-status.ps1" -Mode %MODE%
exit /b %ERRORLEVEL%