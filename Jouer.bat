@echo off
chcp 65001 >nul
title Naturalchimie
cd /d "%~dp0"
where node >nul 2>nul || goto manque
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||a===22&&b>=18?0:1)" || goto manque
if exist node_modules\.package-lock.json goto lancer
echo Installation, une seule fois (quelques minutes)...
call npm ci --no-audit --no-fund || goto erreur
:lancer
node tools\essai.ts %*
if errorlevel 1 goto erreur
exit /b 0
:manque
echo.
echo Il faut d'abord installer Node.js 24, version "LTS" : https://nodejs.org/fr/download
echo Puis double-cliquez de nouveau sur Jouer.bat.
pause
exit /b 1
:erreur
echo.
echo Le jeu s'est arrêté sur une erreur. Envoyez une photo de cette fenêtre à Claude.
pause
exit /b 1
