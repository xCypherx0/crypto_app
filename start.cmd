@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "try { if ((Invoke-RestMethod 'http://127.0.0.1:8000/openapi.json' -TimeoutSec 2).info.title -eq 'MacroBTC') { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
  start "" http://127.0.0.1:8000/
  exit /b
)
if not exist ".local\runtime\Scripts\python.exe" (
  python -m venv .local\runtime || goto failed
)
if not exist ".local\runtime\installed" (
  .local\runtime\Scripts\python.exe -m pip install -r requirements.txt || goto failed
  echo ok>.local\runtime\installed
)
if exist ".local\pg\PG_VERSION" goto db
if exist ".env" goto run
:db
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\postgres.ps1 || goto failed
:run
echo Open http://127.0.0.1:8000/
.local\runtime\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 || goto failed
exit /b
:failed
echo Startup failed. See README.md
pause
exit /b 1

