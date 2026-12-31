@echo off
rem Serves Phomeme on this computer and opens it in the browser. Needs Python
cd /d "%~dp0"
rem Wait a second, so the server is ready before the browser asks for the page
start "" /b cmd /c "timeout /t 1 >nul & start http://localhost:8000"
python -m http.server 8000 --bind 127.0.0.1
pause
