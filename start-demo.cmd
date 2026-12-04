@echo off
setlocal
cd /d "%~dp0"
set "OPAL_MODE=demo"
set "OPAL_SECURE_COOKIE=0"
set "OPAL_ORIGIN=http://localhost:8000"
if not exist ".venv\Scripts\python.exe" exit /b 1
call npm.cmd run build
if errorlevel 1 exit /b 1
echo Open http://localhost:8000
".venv\Scripts\python.exe" -m uvicorn backend.member_app:app --host 127.0.0.1 --port 8000
