@echo off
cd /d "%~dp0"
title Threadweaver
set "NODE=node"
where node >nul 2>nul || set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" server.js
pause
