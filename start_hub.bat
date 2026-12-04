@echo off
cd /d "%~dp0"
echo Starting Personal Daily GA & World Current Affairs Hub...
start "" http://127.0.0.1:3000
node server.js
pause
