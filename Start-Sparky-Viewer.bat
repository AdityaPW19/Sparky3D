@echo off
rem Double-click to open the Sparky 3D viewer in your browser (needs Node.js).
cd /d "%~dp0web"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
)
if not exist dist\index.html (
  echo Building...
  call npm run build
)
echo.
echo Sparky viewer: http://localhost:4173   (phones on the same Wi-Fi: use the Network URL below)
echo Close this window to stop the server.
echo.
call npm run preview
