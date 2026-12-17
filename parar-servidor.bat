@echo off
REM Para o servidor da Groselheira (o processo que está ouvindo a porta 3000).
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; 'Servidor parado.' } else { 'O servidor nao estava rodando.' }"
pause
