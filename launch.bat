@echo off
cd /d "%~dp0"
echo Starting JKReels Desktop Studio...
start "" "%~dp0node_modules\electron\dist\electron.exe" .
exit
