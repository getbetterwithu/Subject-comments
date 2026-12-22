@echo off
rem Troubleshooting launcher for Student Record Studio (shows console output).
rem Normal hidden launch uses launch.vbs via wscript.exe. Keep this file ASCII only.
setlocal
mode con cols=66 lines=14 >nul 2>nul
set "NODE_USE_SYSTEM_CA=1"
set "NODE_EXE=%~dp0..\node\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
"%NODE_EXE%" "%~dp0server.mjs" %*
if errorlevel 1 pause
