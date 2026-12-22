@echo off
rem Student Record Studio installer: double-click this one file. Keep this file ASCII only.
rem It downloads setup.ps1 from the official site and runs it. No admin rights are needed.
setlocal
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "SETEUK_SETUP=%TEMP%\seteuk-setup.ps1"
"%PS%" -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; $ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest 'https://getbetterwithu.github.io/Subject-comments/download/setup.ps1' -OutFile $env:SETEUK_SETUP -UseBasicParsing"
if errorlevel 1 goto fail
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%SETEUK_SETUP%" %*
set "CODE=%errorlevel%"
del "%SETEUK_SETUP%" >nul 2>nul
if not "%CODE%"=="0" goto done
timeout /t 8 >nul
exit /b 0
:fail
echo   Could not download the installer. Check the internet connection and try again.
:done
pause
exit /b 1
