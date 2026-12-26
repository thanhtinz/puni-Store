@echo off
setlocal
pushd "%~dp0"
powershell.exe -NoProfile -STA -File ".\Ket-noi-Decor.ps1"
if errorlevel 1 pause
popd
endlocal
