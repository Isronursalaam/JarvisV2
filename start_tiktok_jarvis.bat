@echo off
chcp 65001 >nul
title JARVIS - TikTok Live Streamer
cd /d "%~dp0"
echo ========================================================
echo   Starting J.A.R.V.I.S TikTok Live Interactive Streamer
echo   Local AI Engine: NVIDIA RTX 3050 GPU
echo   Web HUD: http://localhost:5173
echo ========================================================
echo.
venv\Scripts\python.exe tiktok_jarvis.py -u bjiramat.d
pause
