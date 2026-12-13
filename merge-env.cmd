@echo off
REM Ghep ips.env + mN.env -> .env (Windows CMD / double-click, khong can WSL)
setlocal
cd /d "%~dp0"

if "%~1"=="" (
    echo.
    echo   merge-env.cmd ^<may^>
    echo   may = 1 ^| 2 ^| 3 ^| 4 ^| 5 ^| ade
    echo.
    echo   Vi du: merge-env.cmd 2
    echo.
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0merge-env.ps1" -Machine "%~1"
exit /b %ERRORLEVEL%