<#
  零采购路线：临时公网 HTTPS 地址（Cloudflare Quick Tunnel）。

  先用：
    winget install --id Cloudflare.cloudflared
  然后：
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/serve-tunnel.ps1

  脚本会：端口没服务就先在 127.0.0.1 起一个（隐藏窗口，日志写 data/private/），
  等 /recipes 能响应后运行 cloudflared，退出时把脚本自己起的服务一并关掉。
  Quick Tunnel 地址是临时的、每次不同，电脑关机或 Ctrl+C 就断，只适合联调与内测演示。
#>
param(
    [int]$Port = 3001,
    [string]$DataDir = ''
)

$ErrorActionPreference = 'Stop'
$backendDir = Split-Path $PSScriptRoot -Parent
$node = (Get-Command node -ErrorAction Stop).Source
$cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cloudflared) {
    Write-Host '没有找到 cloudflared。先安装：' -ForegroundColor Yellow
    Write-Host '  winget install --id Cloudflare.cloudflared'
    Write-Host '或从 https://github.com/cloudflare/cloudflared/releases 下载后把目录加进 PATH。'
    exit 1
}

function Test-Service {
    param([int]$TargetPort)
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$TargetPort/recipes" -TimeoutSec 2
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

$spawned = $null
if (-not (Test-Service -TargetPort $Port)) {
    if ($DataDir) { $env:MEAL_DATA_DIR = $DataDir }
    $env:HOST = '127.0.0.1'
    $env:PORT = [string]$Port
    $logDir = if ($DataDir) { $DataDir } else { Join-Path $backendDir 'data\private' }
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $spawned = Start-Process -FilePath $node -ArgumentList 'server.cjs' -WorkingDirectory $backendDir -PassThru -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDir 'serve-tunnel.out.log') `
        -RedirectStandardError (Join-Path $logDir 'serve-tunnel.err.log')
    Write-Host "已启动本地服务 PID $($spawned.Id)，等待 /recipes 就绪…"
    $ready = $false
    for ($i = 0; $i -lt 50; $i++) {
        Start-Sleep -Milliseconds 200
        if (Test-Service -TargetPort $Port) { $ready = $true; break }
        if ($spawned.HasExited) { break }
    }
    if (-not $ready) {
        Write-Host '本地服务没起来，先看 data/private/serve-tunnel.err.log' -ForegroundColor Red
        if ($spawned -and -not $spawned.HasExited) { Stop-Process -Id $spawned.Id -Force }
        exit 1
    }
} else {
    Write-Host "端口 $Port 已有服务在响应，直接复用。"
}

Write-Host ''
Write-Host '正在建立 Cloudflare 临时隧道，稍后会打印一个 https://xxx.trycloudflare.com 地址。' -ForegroundColor Green
Write-Host '把这个地址填进各端 base URL；Ctrl+C 结束后服务会一起停。'
Write-Host ''
try {
    & $cloudflared.Source tunnel --url "http://127.0.0.1:$Port"
} finally {
    if ($spawned -and -not $spawned.HasExited) {
        Stop-Process -Id $spawned.Id -Force -ErrorAction SilentlyContinue
        Write-Host "已关闭脚本启动的服务 PID $($spawned.Id)。"
    }
}
