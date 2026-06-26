@echo off
:: Batch file to launch the PowerShell Sage Focus server as Administrator
title Sage Focus Helper Server Launcher

:: Check for administrative rights
net session >nul 2>&1
if %errorLevel% == 0 (
    echo Administrator privileges confirmed. Starting helper server...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
) else (
    echo Requesting Administrator privileges...
    powershell -Command "Start-Process '%~dp0run_server.bat' -Verb RunAs"
)
