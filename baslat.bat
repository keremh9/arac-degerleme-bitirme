@echo off
REM ===========================================================================
REM  Arac Deger - Gelistirme Sunucularini Tek Tikla Baslatma (Windows)
REM ---------------------------------------------------------------------------
REM  Ne yapar:
REM    1. 8000 (FastAPI) ve 5173 (Vite) portlarini dinleyen eski surecleri
REM       kapatir; boylece "port kullanimda" hatasi cikmaz.
REM    2. Backend'i ayri bir pencerede baslatir:
REM         uvicorn backend.main:app --reload --port 8000
REM    3. Frontend'i ayri bir pencerede baslatir:
REM         cd frontend && npm run dev -- --port 5173
REM    4. Tarayiciyi http://localhost:5173 adresinde acar.
REM
REM  Onkosullar (bir kez elle yapilir):
REM    - Sanal ortam olusturulup etkinlestirilmis olmali
REM      (`python -m venv .venv` + `.venv\Scripts\activate`)
REM    - `pip install -r requirements.txt` calistirilmis olmali
REM    - `cd frontend && npm install` calistirilmis olmali
REM    - models/ ve data/ altinda model artefaktlari ile ham veri seti
REM      bulunmali (depoya eklenmez; ayrinti icin README.md)
REM
REM  API dokumantasyonu: http://localhost:8000/docs
REM  Saglik kontrolu   : http://localhost:8000/health
REM ===========================================================================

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
