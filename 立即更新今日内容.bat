@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".env" (
  echo [提示] 检测到尚未创建 .env 文件！
  echo 请先把 .env.example 复制为 .env，并在里面填入你的 DEEPSEEK_API_KEY。
  echo.
  pause
  exit /b 1
)

python scripts\daily_update.py
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [失败] 更新未完成，请查看上方报错信息。
  pause
  exit /b 1
)

echo.
echo 正在打开最新版网页...
start "" "%~dp0index.html"
timeout /t 2 >nul
