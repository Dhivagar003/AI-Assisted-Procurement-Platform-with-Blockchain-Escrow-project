@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\vite\bin\vite.js (
  call bun install --frozen-lockfile
  if errorlevel 1 goto failed
)
if not exist chain\node_modules\hardhat\package.json (
  call npm --prefix chain ci
  if errorlevel 1 goto failed
)
if not exist verification\node_modules\@electric-sql\pglite\package.json (
  call npm --prefix verification ci
  if errorlevel 1 goto failed
)
node scripts\verify.mjs
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo Verification failed. Read the first error above.
pause
exit /b 1
