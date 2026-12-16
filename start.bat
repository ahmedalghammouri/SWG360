@echo off
rem SWG360 by Industry360: start the whole platform on Docker Desktop.
rem First run builds the images (a few minutes) and loads the demo plant.
cd /d "%~dp0"
where docker >nul 2>nul
if errorlevel 1 (
  echo Docker Desktop is not installed or not running. Install it from https://www.docker.com/products/docker-desktop/ and start it.
  pause
  exit /b 1
)
docker info >nul 2>nul
if errorlevel 1 (
  echo Docker Desktop is installed but not running. Start Docker Desktop, wait until it says "Engine running", then run this file again.
  pause
  exit /b 1
)
if not exist .env (
  echo Creating .env with random secrets...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$r={-join ((48..57)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})}; (Get-Content .env.example) -replace 'POSTGRES_PASSWORD=change-me$', ('POSTGRES_PASSWORD=' + (& $r)) -replace 'change-me-to-a-long-random-string', (& $r) -replace 'change-me-to-another-long-random-string', (& $r) | Set-Content .env"
)
echo Building and starting SWG360 (database, API, web, nginx)...
docker compose up -d --build
if errorlevel 1 (
  echo Docker could not start SWG360. See the messages above.
  pause
  exit /b 1
)
echo Waiting for the platform to be ready...
powershell -NoProfile -Command "for($i=0;$i -lt 90;$i++){try{$s=(Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:8080/login).StatusCode; if($s -eq 200){exit 0}}catch{}; Start-Sleep 2}; exit 1"
start "" http://localhost:8080
echo.
echo SWG360 is running at http://localhost:8080
echo Demo sign-in: planner@swg360.demo  password Swg360!demo  (signature PIN 1234)
echo Stop it with stop.bat
pause
