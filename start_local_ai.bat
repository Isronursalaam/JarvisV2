@echo off
title JARVIS Local AI Core - Qwen2.5-7B (NVIDIA RTX 3050 GPU)
echo =========================================================
echo   Starting J.A.R.V.I.S Local Neural Core (Qwen2.5-7B)
echo   Hardware: NVIDIA GeForce RTX 3050 (Vulkan GPU Acceleration)
echo   Endpoint: http://127.0.0.1:8080/v1
echo =========================================================
echo.
"%~dp0llama-bin\llama-server.exe" -m "%~dp0Qwen2.5-7B-Instruct-Q4_K_M.gguf" --device Vulkan1 -ngl 24 -c 2048 -np 1 --port 8080
pause

