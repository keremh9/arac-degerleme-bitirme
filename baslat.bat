@echo off
title Arac Deger - Gelistirme Sunuculari
cd /d "%~dp0"

echo [1/4] Eski port surecleri (8000 ve 5173) temizleniyor...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8000 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5173 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1

echo [2/4] Backend (FastAPI - Port 8000) baslatiliyor...
start "Arac Deger Backend (8000)" cmd /k "uvicorn backend.main:app --reload --port 8000"

echo [3/4] Frontend (Vite - Port 5173) baslatiliyor...
start "Arac Deger Frontend (5173)" cmd /k "cd frontend && npm run dev -- --port 5173"

echo [4/4] Tarayici aciliyor...
timeout /t 4 /nobreak >nul
start http://localhost:5173