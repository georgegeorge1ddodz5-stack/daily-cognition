@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo 正在为你注册 Windows 定时任务：每天早上 07:00 自动更新 Daily Cognition ...
schtasks /Create /TN "DailyCognitionAutoUpdate" /TR "python \"%~dp0scripts\daily_update.py\"" /SC DAILY /ST 07:00 /F

if %ERRORLEVEL% EQU 0 (
  echo.
  echo [成功] 已开启每天 07:00 自动更新！
  echo 之后每天早上打开 index.html 即可直接阅读最新一期内容。
  echo （如需取消，在命令行运行：schtasks /Delete /TN "DailyCognitionAutoUpdate" /F）
) else (
  echo.
  echo [提示] 创建定时任务失败，请右键点击本文件选择「以管理员身份运行」再试一次。
)
echo.
pause
