@echo off
setlocal
cd /d "%~dp0"
if not exist chain\checkout.mjs (
  echo Copy the patch into the folder containing your project package.json first.
  pause
  exit /b 1
)
findstr /C:"test-checkout" "src\components\payment\checkout-modal.tsx" >nul
if errorlevel 1 (
  echo Missing checkout update. Copy both src and chain folders to this project.
  pause
  exit /b 1
)
if not exist .env (
  echo Copy your configured Storeverse .env into this folder first.
  pause
  exit /b 1
)
if not exist node_modules\vite\bin\vite.js (
  call bun install --frozen-lockfile
  if errorlevel 1 goto failed
)
if not exist chain\node_modules\hardhat\package.json (
  call npm --prefix chain ci
  if errorlevel 1 goto failed
)
node -e "fetch('http://127.0.0.1:8545',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'web3_clientVersion',params:[]})}).then(r=>r.json()).then(r=>process.exit(r.result.includes('Hardhat')?0:1)).catch(()=>process.exit(1))"
if errorlevel 1 start "Storeverse Local Hardhat" cmd /k "npm --prefix chain run node"
set "STOREVERSE_TEST_PAYMENTS=1"
set "STOREVERSE_PRACTICE_ONLY=1"
set "VITE_DELIVERY_DEMO=1"
echo Use the Local address printed by Vite. Keep the Hardhat window open.
call npm run dev -- --host 127.0.0.1 --port 8091
:failed
pause
