@echo off
setlocal
pushd "%~dp0"
node lab-server.cjs Puni.html --admin --simulate-boost --simulate-decor
if errorlevel 1 pause
popd
endlocal
