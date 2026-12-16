@echo off
rem Stop SWG360. Data stays in the Docker volume; start.bat brings it back.
cd /d "%~dp0"
docker compose down
pause
