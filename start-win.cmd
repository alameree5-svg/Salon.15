@echo off
setlocal EnableDelayedExpansion
set "BASEPORT=3000"
if not "%PORT%"=="" ( set /a BASEPORT=%PORT% )
set "PORTTRY=%BASEPORT%"
:CHECKPORT
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R /C:":%PORTTRY% " ') do ( set "INUSE=1" )
if defined INUSE ( set INUSE= & set /a PORTTRY+=1 & goto CHECKPORT )
set "PORT=%PORTTRY%"
echo Using PORT %PORT%
where node >nul 2>&1 || ( echo [ERROR] Node.js not found. Install from nodejs.org & pause & exit /b 1 )
if not exist "node_modules" ( echo Installing dependencies... & npm install )
echo Starting server on http://localhost:%PORT%
start "" "http://localhost:%PORT%"
npm start
