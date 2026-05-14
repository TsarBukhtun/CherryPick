@echo off
REM install.bat — registers the native messaging host on Windows

setlocal enabledelayedexpansion

set SCRIPT_DIR=%~dp0
set HOST_SCRIPT=%SCRIPT_DIR%cherry_picker_host.py
set HOST_MANIFEST=%SCRIPT_DIR%com.bitbucket.cherrypicker.json
set WRAPPER=%SCRIPT_DIR%cherry_picker_host_wrapper.bat
set REG_KEY=HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bitbucket.cherrypicker

echo.
echo 🍒  BitBucket CherryPicker -- Native Host Installer (Windows)
echo ──────────────────────────────────────────────────────────────
echo.
echo Step 1: Load the extension in Chrome:
echo   1. Open chrome://extensions
echo   2. Enable Developer mode
echo   3. Click Load unpacked and select the extension\ folder
echo   4. Copy the Extension ID shown on the card
echo.
set /p EXT_ID="Paste your Chrome Extension ID here: "

if "%EXT_ID%"=="" (
  echo ERROR: Extension ID cannot be empty.
  exit /b 1
)

REM Create wrapper batch file (needed because Chrome needs a direct executable path)
(
echo @echo off
echo python "%HOST_SCRIPT%"
) > "%WRAPPER%"

REM Write the manifest JSON
(
echo {
echo   "name": "com.bitbucket.cherrypicker",
echo   "description": "BitBucket CherryPicker native git host",
echo   "path": "%WRAPPER:\=\\%",
echo   "type": "stdio",
echo   "allowed_origins": [
echo     "chrome-extension://%EXT_ID%/"
echo   ]
echo }
) > "%HOST_MANIFEST%"

REM Register in Windows Registry
reg add "%REG_KEY%" /ve /t REG_SZ /d "%HOST_MANIFEST%" /f

echo.
echo Installation complete!
echo   Registry key: %REG_KEY%
echo   Manifest: %HOST_MANIFEST%
echo.
echo Next: Open the extension popup, go to Settings, and click Test Connection
pause
