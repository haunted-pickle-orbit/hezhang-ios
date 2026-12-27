@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title 合账 - 传到手机
if not exist "%~dp0合账\transfer.py" (
    echo 请完整解压安装包后再双击「传到手机」。
    goto failed
)
where.exe py.exe >nul 2>nul
if errorlevel 1 (
    python.exe -I -B -X utf8 "%~dp0合账\transfer.py"
) else (
    py.exe -3 -I -B -X utf8 "%~dp0合账\transfer.py"
)
if errorlevel 1 goto failed
exit /b 0
:failed
echo 需要 Python 3.9 或更高版本。也可用自己的 iCloud 云盘传输合账识别版.scriptable。
pause
exit /b 1
