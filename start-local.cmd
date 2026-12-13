@echo off
setlocal
pushd "%~dp0" || exit /b 1
set /p "SIM_NODE_VERSION="<".node-version"
if exist ".tools\node-v%SIM_NODE_VERSION%-win-x64\npm.cmd" set "PATH=%CD%\.tools\node-v%SIM_NODE_VERSION%-win-x64;%PATH%"
where npm.cmd >nul 2>nul || goto setup
if not exist "node_modules\.bin\vite.cmd" goto setup
node -e "fetch('http://127.0.0.1:5173/',{redirect:'error',signal:AbortSignal.timeout(1200)}).then(r=>r.text()).then(s=>{process.exitCode=s.includes('asset-plan-simulator')?0:1}).catch(()=>{process.exitCode=1})" >nul 2>nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  exit /b 0
)
call npm.cmd run dev -- --open
if errorlevel 1 pause
exit /b
:setup
echo See the Windows setup instructions in README.md.
pause
exit /b 1
