@echo off
title Adeeb AI + Instinct (Visible Desktop Mode)
cd /d "C:\Users\hp\.gemini\antigravity\scratch\adeeb-ai-dev"
echo Stopping any hidden background Adeeb/Instinct processes...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'local-launcher|server\.js|local-agent-v2' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 1 /nobreak >nul
echo Starting Adeeb AI Server (Telegram Polling + Neon)...
start "Adeeb Server" /min "C:\Program Files\nodejs\node.exe" local-launcher.js
timeout /t 3 /nobreak >nul
echo Starting Instinct Agent on your visible Windows Desktop (G:\AdeebWorkspace)...
"C:\Program Files\nodejs\node.exe" instinct-agent\local-agent-v2.js
pause
