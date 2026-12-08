#requires -Version 5.1
<#
  后端一键验收：起真实 HTTP 服务 -> 跑本目录自测 -> 跑 qa/api-runner.ps1 的独立断言 -> 关服务。
  在 backend/ 内执行：
    powershell -NoProfile -ExecutionPolicy Bypass -File verify.ps1
    powershell ... -File verify.ps1 -Port 39117
    powershell ... -File verify.ps1 -SkipQa        # 只跑本目录自测
  退出码 0 = 两轮都通过；非 0 = 有失败或服务起不来。脚本结束一定关闭自己起的进程。
#>
param(
    [int]$Port = 39117,
    [switch]$SkipQa
)

$ErrorActionPreference = 'Stop'
$backendDir = $PSScriptRoot
$repoRoot = Split-Path $backendDir -Parent
$qaDir = Join-Path $repoRoot 'qa'
$runner = Join-Path $qaDir 'api-runner.ps1'
$base = "http://127.0.0.1:$Port"
$node = (Get-Command node -ErrorAction Stop).Source

function Test-PortBusy([string]$url) {
    try {
        $null = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1
        return $true
    } catch {
        $r = $_.Exception.Response
        if ($null -ne $r) { return $true }
        return $false
    }
}

if (Test-PortBusy "$base/recipes") {
    Write-Host "端口 $Port 已有服务在响应，先停掉它或换 -Port。" -ForegroundColor Red
    exit 2
}

$oldPort = $env:PORT
$env:PORT = [string]$Port
$proc = $null
$selftestCode = 1
$qaCode = 1
$hasQa = Test-Path $runner

try {
    $proc = Start-Process -FilePath $node -ArgumentList 'server.cjs' -WorkingDirectory $backendDir -PassThru -WindowStyle Hidden
    Write-Host ("后端服务 PID {0} -> {1}" -f $proc.Id, $base)

    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        if ($proc.HasExited) { break }
        if (Test-PortBusy "$base/recipes") { $ready = $true; break }
        Start-Sleep -Milliseconds 100
    }
    if (-not $ready) {
        Write-Host "服务在 6 秒内没有就绪，退出码 $($proc.ExitCode)" -ForegroundColor Red
        exit 3
    }

    Write-Host ""
    if ($hasQa -and -not $SkipQa) {
        Write-Host "=== 第一轮：backend/selftest.cjs（样例 + qa 预期 + 协议） ==="
        & $node (Join-Path $backendDir 'selftest.cjs') --base $base --qa $qaDir
    } else {
        Write-Host "=== 第一轮：backend/selftest.cjs（仅样例 + 协议；未找到 qa 或已 -SkipQa） ==="
        & $node (Join-Path $backendDir 'selftest.cjs') --base $base
    }
    $selftestCode = $LASTEXITCODE

    if ($SkipQa) {
        Write-Host ""
        Write-Host "=== 第二轮：已按 -SkipQa 跳过 qa/api-runner.ps1 ==="
        $qaCode = 0
    } elseif (-not $hasQa) {
        Write-Host ""
        Write-Host "找不到 $runner，无法跑独立断言轮。" -ForegroundColor Yellow
        $qaCode = 4
    } else {
        Write-Host ""
        Write-Host "=== 第二轮：qa/api-runner.ps1（独立预期，只判接口） ==="
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner -BaseUrl $base -QaRoot $qaDir
        $qaCode = $LASTEXITCODE
    }
} finally {
    if ($null -ne $proc -and -not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        $proc.WaitForExit(3000) | Out-Null
        Write-Host ("已关闭服务 PID {0}" -f $proc.Id)
    }
    if ($null -eq $oldPort) { Remove-Item Env:\PORT -ErrorAction SilentlyContinue } else { $env:PORT = $oldPort }
}

Write-Host ""
if ($selftestCode -eq 0 -and $qaCode -eq 0) {
    if ($SkipQa) { Write-Host "验收通过：自测轮全绿，独立断言已按 -SkipQa 跳过。" -ForegroundColor Green }
    else { Write-Host "验收通过：自测与独立断言两轮全绿。" -ForegroundColor Green }
    exit 0
}
Write-Host ("验收失败：selftest 退出码 {0}，qa/api-runner 退出码 {1}" -f $selftestCode, $qaCode) -ForegroundColor Red
exit 1
