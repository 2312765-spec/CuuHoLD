@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo May chua co Node.js. Tai ban LTS tai https://nodejs.org roi chay lai tep nay.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Lan dau chay: dang cai thu vien, cho vai phut...
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Cai thu vien bi loi. Kiem tra mang roi chay lai.
    rmdir /s /q node_modules 2>nul
    pause
    exit /b 1
  )
)
node src/main.js
pause
