@echo off
rem Chạy trên laptop Windows trong mạng nội bộ hội trường (cần Python 3.11 trở lên).
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv ( py -3 -m venv .venv )
.venv\Scripts\pip install -q -r requirements.txt
if not exist .env (
  set /p PW=Dat mat khau quan tri ^(it nhat 10 ky tu^): 
  call echo PD_ADMIN_PASSWORD=%%PW%%> .env
)
echo Mo http://localhost:8080/admin tren chinh may nay.
.venv\Scripts\python -m phiendich
