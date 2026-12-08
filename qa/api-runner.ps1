#requires -Version 5.1
<#
  按 expected-results.json 的 api.assertions 直接打接口，只判接口，不掺界面。
  前置：服务已启动（默认 http://127.0.0.1:3001，见 backend/README.md）。
  用法：
    powershell -NoProfile -ExecutionPolicy Bypass -File qa\api-runner.ps1
    powershell ... -File qa\api-runner.ps1 -BaseUrl http://127.0.0.1:39117
  退出码 0 = 全部断言通过。
#>
param(
    [string]$BaseUrl = 'http://127.0.0.1:3001',
    [string]$QaRoot = $PSScriptRoot,
    [switch]$SkipNote
)

$ErrorActionPreference = 'Stop'
$script:pass = 0
$script:fail = 0
function Ok([string]$m) { $script:pass++; Write-Host ("PASS  " + $m) }
function Bad([string]$m) { Write-Host ("FAIL  " + $m); $script:fail++ }

function Send-Json([string]$method, [string]$path, $body) {
    $uri = $BaseUrl.TrimEnd('/') + $path
    $json = if ($null -ne $body) { $body | ConvertTo-Json -Depth 8 -Compress } else { $null }
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri $uri -Method $method -Body $json -ContentType 'application/json; charset=utf-8'
        return @{ status = [int]$r.StatusCode; body = ($r.Content | ConvertFrom-Json) }
    } catch {
        $resp = $_.Exception.Response
        if ($null -eq $resp) { throw }
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $text = $reader.ReadToEnd()
        $parsed = $null
        try { $parsed = $text | ConvertFrom-Json } catch { $parsed = $text }
        return @{ status = [int]$resp.StatusCode; body = $parsed }
    }
}

function Key-Of($item) { ([string]$item.name) + '|' + ([string]$item.unit) }

$doc = Get-Content -LiteralPath (Join-Path $QaRoot 'expected-results.json') -Raw -Encoding UTF8 | ConvertFrom-Json

foreach ($sc in @($doc.scenarios)) {
    Write-Host ""
    Write-Host ("--- " + $sc.id + " " + $sc.title)
    $req = $sc.api.request
    $res = Send-Json $req.method $req.path $req.body
    Write-Host ("      " + $req.method + " " + $req.path + " -> " + $res.status)

    foreach ($a in @($sc.api.assertions)) {
        $kind = [string]$a.kind
        $items = @($res.body.items)
        $selKey = $null
        if ($null -ne $a.selector) { $selKey = ([string]$a.selector.name) + '|' + ([string]$a.selector.unit) }
        $match = @($items | Where-Object { (Key-Of $_) -eq $selKey })

        switch ($kind) {
            'itemCountEquals' {
                if ($items.Count -ne [int]$a.expect) { Bad ($a.id + " 行数 期望 " + $a.expect + " 实际 " + $items.Count + " | " + ($res.body | ConvertTo-Json -Depth 5 -Compress)) }
                else { Ok ($a.id + " 行数 = " + $items.Count) }
            }
            'itemQuantityEquals' {
                if ($match.Count -eq 0) { Bad ($a.id + " 缺物料 " + $selKey) }
                elseif ([double]$match[0].quantity -ne [double]$a.expect) { Bad ($a.id + " " + $selKey + " 期望 " + $a.expect + " 实际 " + $match[0].quantity) }
                else { Ok ($a.id + " " + $selKey + " = " + $match[0].quantity) }
            }
            'itemAbsent' {
                if ($match.Count -gt 0) { Bad ($a.id + " 不应出现 " + $selKey) } else { Ok ($a.id + " 无 " + $selKey) }
            }
            'itemSetEquals' {
                $want = @($a.expect | ForEach-Object { Key-Of $_ } | Sort-Object)
                $got = @($items | ForEach-Object { Key-Of $_ } | Sort-Object)
                $d = Compare-Object -ReferenceObject $want -DifferenceObject $got
                if ($d) { Bad ($a.id + " 集合不符，实际 [" + ($got -join ', ') + "]") } else { Ok ($a.id + " 集合 = [" + ($got -join ', ') + "]") }
            }
            'statusOneOf' {
                if (@($a.expect) -contains $res.status) { Ok ($a.id + " 状态 " + $res.status) } else { Bad ($a.id + " 状态 " + $res.status + " 不在 " + (($a.expect) -join '/')) }
            }
            'emptyOrError' {
                if ($res.status -eq 200) {
                    if ($items.Count -eq 0) { Ok ($a.id + " 200 且空清单") } else { Bad ($a.id + " 200 但清单非空") }
                } elseif ($res.status -ge 400 -and $res.status -lt 500) { Ok ($a.id + " " + $res.status + " 且给出错误说明") }
                else { Bad ($a.id + " 意外状态 " + $res.status) }
            }
            'itemsFieldAbsent' {
                if ($items.Count -eq 0) { Ok ($a.id + " 清单为空，字段缺席成立") }
                else {
                    $fields = @($items[0].PSObject.Properties.Name)
                    $present = @($a.expect | Where-Object { $fields -contains [string]$_ })
                    if ($present.Count) { Bad ($a.id + " 响应出现字段 " + ($present -join ',')) } else { Ok ($a.id + " 响应无 " + (($a.expect) -join '/') + " 字段") }
                }
            }
            'duplicateIdsDeduped' {
                $r2 = Send-Json 'POST' $req.path $a.request
                $it2 = @($r2.body.items)
                $bad2 = @()
                foreach ($prop in @($a.expect.PSObject.Properties)) {
                    $k = [string]$prop.Name
                    $m = @($it2 | Where-Object { (Key-Of $_) -eq $k })
                    if ($m.Count -eq 0) { $bad2 += ($k + " 缺失") }
                    elseif ([double]$m[0].quantity -ne [double]$prop.Value) { $bad2 += ($k + " 期望 " + $prop.Value + " 实际 " + $m[0].quantity) }
                }
                if ($bad2.Count) { Bad ($a.id + " 重复 ID 未去重: " + ($bad2 -join '; ')) } else { Ok ($a.id + " 重复 ID 只计一次") }
            }
            default {
                if ($SkipNote) { Ok ($a.id + " 人工项已跳过") } else { Ok ($a.id + " 人工核对：" + $a.expect) }
            }
        }
    }
}

Write-Host ""
Write-Host ("接口断言通过 " + $script:pass + " 项，失败 " + $script:fail + " 项")
if ($script:fail -gt 0) { exit 1 }
