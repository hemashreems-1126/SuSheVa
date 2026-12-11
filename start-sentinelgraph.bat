@echo off
title SentinelGraph launcher
cd /d "%~dp0"
echo ============================================================
echo  SentinelGraph (Susheva Bank) - starting backend + frontend
echo ============================================================

echo Stopping anything already running on ports 8000 and 3000...
taskkill /F /T /FI "WINDOWTITLE eq SentinelGraph BACKEND*" >nul 2>&1
taskkill /F /T /FI "WINDOWTITLE eq SentinelGraph FRONTEND*" >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8000 " ^| findstr LISTENING') do taskkill /F /T /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr LISTENING') do taskkill /F /T /PID %%a >nul 2>&1
timeout /t 3 /nobreak >nul

if not exist "backend\.venv\Scripts\python.exe" (
  echo Creating Python environment...
  python -m venv backend\.venv
)
if not exist "backend\.env" copy ".env.example" "backend\.env" >nul

echo Fresh demo data (so cases are investigated with the AI model)...
del /q "backend\sentinelgraph.db" "backend\sentinelgraph.db-shm" "backend\sentinelgraph.db-wal" >nul 2>&1

start "SentinelGraph BACKEND (keep open)" cmd /k "cd /d "%~dp0backend" && .venv\Scripts\python.exe -m pip install -q -r requirements.txt && .venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"

start "SentinelGraph FRONTEND (keep open)" cmd /k "cd /d "%~dp0frontend" && (if not exist node_modules npm install) && npm run dev"

echo Waiting for the app to start (about 60-90 seconds)...
timeout /t 75 /nobreak >nul
start "" http://localhost:3000
echo.
echo Done. The app is at http://localhost:3000
echo Keep the BACKEND and FRONTEND windows open while you use it.
pause
