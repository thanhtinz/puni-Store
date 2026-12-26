@echo off
setlocal
pushd "%~dp0"
node discord-server.cjs Puni.html
if errorlevel 1 pause
popd
endlocal
