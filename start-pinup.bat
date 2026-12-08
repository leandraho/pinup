@echo off
rem Double-click to run Pinup at http://localhost:5173 (close this window to stop it).
cd /d "%~dp0"
start "" "http://localhost:5173"
python -m http.server 5173
