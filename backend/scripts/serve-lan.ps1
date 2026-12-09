<#
  零采购路线：本机 + 局域网启动后端。

  在 backend/ 内执行：
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/serve-lan.ps1
    powershell ... -File scripts/serve-lan.ps1 -Port 3001 -DataDir D:\meal-data
    powershell ... -File scripts/serve-lan.ps1 -OpenFirewall   # 需要管理员，放行入站 3001

  默认监听 0.0.0.0，同一 Wi-Fi 下的手机/模拟器可直接用打印出来的局域网地址。
  数据目录仍是 backend/data/private，除非用 -DataDir 或环境变量 MEAL_DATA_DIR 改。
#>
param(
    [int]$Port = 3001,
    [string]$DataDir = '',
    [switch]$OpenFirewall
)

$ErrorActionPreference = 'Stop'
$backendDir = Split-Path $PSScriptRoot -Parent
$node = (Get-Command node -ErrorAction Stop).Source

if ($DataDir) { $env:MEAL_DATA_DIR = $DataDir }
$env:HOST = '0.0.0.0'
$env:PORT = [string]$Port

$ips = @(
    Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress
)

Write-Host ''
Write-Host "后端监听 0.0.0.0:$Port（局域网可访问，Ctrl+C 停止）" -ForegroundColor Green
Write-Host "  本机            http://127.0.0.1:$Port"
foreach ($ip in $ips) {
    Write-Host "  局域网          http://${ip}:$Port"
}
Write-Host "  安卓模拟器      http://10.0.2.2:$Port"
if ($DataDir) { Write-Host "  数据目录        $DataDir" }
Write-Host ''

if ($OpenFirewall) {
    try {
        if (-not (Get-NetFirewallRule -DisplayName 'yewuchen backend' -ErrorAction SilentlyContinue)) {
            New-NetFirewallRule -DisplayName 'yewuchen backend' -Direction Inbound -Protocol TCP `
                -LocalPort $Port -Action Allow -Profile Private | Out-Null
            Write-Host "已添加防火墙规则：入站 TCP $Port（专用网络）" -ForegroundColor Green
        } else {
            Write-Host '防火墙规则已存在，无需重复添加。' -ForegroundColor Yellow
        }
    } catch {
        Write-Host "添加防火墙规则失败（需要管理员）：$($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host "请用管理员 PowerShell 执行：New-NetFirewallRule -DisplayName 'yewuchen backend' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private"
    }
}

Push-Location $backendDir
try {
    & $node server.cjs
} finally {
    Pop-Location
}
