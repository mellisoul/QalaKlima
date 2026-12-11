@echo off
setlocal
cd /d "%~dp0"
py -3 --version >nul 2>&1
if errorlevel 1 goto use_python
py -3 server.py --open
goto finished
:use_python
python --version >nul 2>&1
if errorlevel 1 goto no_python
python server.py --open
:finished
if errorlevel 1 pause
exit /b
:no_python
echo Python 3 is required. Install Python, then open Start.cmd again.
pause
exit /b 1
