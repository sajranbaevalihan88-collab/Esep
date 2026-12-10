@echo off
title Esep - Offline PWA & Sync Server
cd /d "%~dp0"
echo Starting Esep on http://localhost:3456 ...
start "" http://localhost:3456
node server/index.mjs
pause
