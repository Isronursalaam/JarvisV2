 
@echo off
title JARVIS - Local AI Assistant
cd /d "%~dp0"
call venv\Scripts\activate
echo.
echo  Starting JARVIS...
echo.
python jarvis.py
pause