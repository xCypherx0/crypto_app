@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv || goto failed
)
if not exist ".venv\installed" (
  .venv\Scripts\python.exe -m pip install -r requirements.txt || goto failed
  echo ok>.venv\installed
)
if exist ".local\pg\PG_VERSION" goto db
if exist ".env" goto run
:db
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\postgres.ps1 || goto failed
:run
echo Open http://127.0.0.1:8000/
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 || goto failed
exit /b
:failed
echo Startup failed. See README.md
pause
exit /b 1
