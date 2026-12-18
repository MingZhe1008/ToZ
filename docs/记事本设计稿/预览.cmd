@echo off
setlocal
set "electron=%~dp0..\..\node_modules\electron\dist\electron.exe"
if not exist "%electron%" (
  start "" "%~dp0index.html"
  exit /b
)
start "" "%electron%" "%~dp0preview.cjs"
