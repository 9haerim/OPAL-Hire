@echo off
setlocal
cd /d "%~dp0"

if not exist ".env" (
  echo Create .env and configure Supabase first.
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo Python environment not found.
  echo Run: python -m venv .venv
  exit /b 1
)

set "OPAL_MODE=production"

call npm.cmd run build
if errorlevel 1 exit /b 1

echo Open http://localhost:8000
".venv\Scripts\python.exe" -m uvicorn backend.member_app:app --host 127.0.0.1 --port 8000