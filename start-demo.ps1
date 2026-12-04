# 현재 PC에서만 사용하는 개발 화면. 운영 서버에 사용하지 않음.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:OPAL_MODE = 'demo'
$env:OPAL_SECURE_COOKIE = '0'
$env:OPAL_ORIGIN = 'http://localhost:8000'
if (-not (Test-Path -LiteralPath '.venv/Scripts/python.exe')) { throw 'README의 최초 설치를 먼저 실행해 주세요.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '화면 빌드에 실패했습니다.' }
Write-Host 'http://localhost:8000 에 접속하세요. 종료: Ctrl+C'
& .\.venv\Scripts\python -m uvicorn backend.member_app:app --host 127.0.0.1 --port 8000
