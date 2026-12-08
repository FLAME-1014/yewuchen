#requires -Version 5.1
<#
  校验 qa/ 资产自洽：
  1) qa/ 下全部 JSON 可解析
  2) expected-results.json 的每个数值能由 recipes.json 独立重算出来
  3) 清单 / 手动步骤 与预期文件的用例号、断言号一一对应
  退出码 0 = 全绿，1 = 有失败。用法： pwsh -File qa/validate.ps1
#>
param([string]$QaRoot = $PSScriptRoot)

$ErrorActionPreference = 'Stop'
$script:pass = 0
$script:fail = 0
function Ok([string]$m) { $script:pass++; Write-Host ("PASS  " + $m) }
function Bad([string]$m) { Write-Host ("FAIL  " + $m); $script:fail++ }

$jsonFiles = @(Get-ChildItem -LiteralPath $QaRoot -Recurse -File -Filter *.json)
$docs = @{}
foreach ($f in $jsonFiles) {
    try {
        $docs[$f.Name] = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        Ok ("JSON 可解析: " + $f.Name)
    } catch {
        Bad ("JSON 解析失败: " + $f.Name + " — " + $_.Exception.Message)
    }
}

foreach ($need in @('recipes.json', 'expected-results.json')) {
    if (-not $docs.ContainsKey($need)) { Bad ("缺少资产文件: " + $need) }
}
if ($script:fail -gt 0) { Write-Host ""; Write-Host ("失败 " + $script:fail + " 项"); exit 1 }

$recipes = $docs['recipes.json']
$expected = $docs['expected-results.json']

$dishMap = @{}
foreach ($d in $recipes.dishes) {
    if ($dishMap.ContainsKey($d.id)) { Bad ("配方菜品 id 重复: " + $d.id) }
    $dishMap[$d.id] = @($d.ingredients)
}
Ok ("配方菜品数 = " + $dishMap.Count + "（期望 2）")
if ($dishMap.Count -ne 2) { Bad "配方菜品数不为 2" }

function Get-Aggregate([object[]]$dishIds) {
    $map = @{}
    foreach ($id in $dishIds) {
        if (-not $dishMap.ContainsKey($id)) { throw ("未知菜品 id: " + $id) }
        foreach ($ing in $dishMap[$id]) {
            $key = ([string]$ing.name) + '|' + ([string]$ing.unit)
            if ($map.ContainsKey($key)) { $map[$key] += [double]$ing.quantity }
            else { $map[$key] = [double]$ing.quantity }
        }
    }
    return $map
}

$scenarios = @($expected.scenarios)
Ok ("场景数 = " + $scenarios.Count)
if ($scenarios.Count -ne 7) { Bad "场景数不为 7" }

$caseIdsInExpected = @($expected.meta.caseIds | ForEach-Object { [string]$_ })
$scenarioIds = @($scenarios | ForEach-Object { [string]$_.id })
$diffCases = Compare-Object -ReferenceObject @($caseIdsInExpected | Sort-Object) -DifferenceObject @($scenarioIds | Sort-Object)
if ($diffCases) { Bad ("meta.caseIds 与 scenarios 不一致: " + (($diffCases | ForEach-Object { $_.InputObject }) -join ',')) }
else { Ok "meta.caseIds 与 scenarios 用例号一致" }

$allAssertionIds = @()
$seenAssertion = @{}

foreach ($sc in $scenarios) {
    $sid = [string]$sc.id
    Write-Host ""
    Write-Host ("--- " + $sid + " " + $sc.title) 

    # 选择集合法
    foreach ($sel in @($sc.selection)) {
        if (-not $dishMap.ContainsKey([string]$sel)) { Bad ($sid + " 引用了配方中不存在的菜品: " + $sel) }
    }

    # 服务份数固定 1（canonical 变体才有 servings）
    $bodyProps = @($sc.api.request.body.PSObject.Properties.Name)
    if ($bodyProps -contains 'servings' -and [int]$sc.api.request.body.servings -ne 1) {
        Bad ($sid + " servings 不是 1")
    }
    $selDishes = @($sc.selection | ForEach-Object { [string]$_ })
    $bodyKey = $null
    if ($bodyProps -contains 'recipeIds') { $bodyKey = 'recipeIds' }
    elseif ($bodyProps -contains 'dishes') { $bodyKey = 'dishes' }
    if ($bodyKey) {
        $bodyDishes = @($sc.api.request.body.$bodyKey | ForEach-Object { [string]$_ })
        $d = Compare-Object -ReferenceObject @($selDishes | Sort-Object) -DifferenceObject @($bodyDishes | Sort-Object)
        if ($d) { Bad ($sid + " 接口 body." + $bodyKey + " 与 selection 不一致") } else { Ok ($sid + " body." + $bodyKey + " 与 selection 一致") }
    }

    try { $computed = Get-Aggregate $selDishes } catch { Bad ($sid + " " + $_.Exception.Message); continue }

    $expItems = @($sc.expected.items)
    $expMap = @{}
    foreach ($it in $expItems) {
        $key = ([string]$it.name) + '|' + ([string]$it.unit)
        if ($expMap.ContainsKey($key)) { Bad ($sid + " 预期里物料重复: " + $key) }
        $expMap[$key] = $it
    }

    # 由配方重算 vs 预期
    $ck = @($computed.Keys | Sort-Object)
    $ek = @($expMap.Keys | Sort-Object)
    $dd = Compare-Object -ReferenceObject $ek -DifferenceObject $ck
    if ($dd) { Bad ($sid + " 物料集合与配方重算不一致: 差异=" + (($dd | ForEach-Object { $_.InputObject }) -join ',')) }
    else { Ok ($sid + " 物料集合与配方重算一致 [" + ($ck -join ', ') + "]") }

    foreach ($key in $ek) {
        if ($computed.ContainsKey($key)) {
            if ($computed[$key] -ne [double]$expMap[$key].quantity) {
                Bad ($sid + " " + $key + " 数量错: 预期 " + $expMap[$key].quantity + " 重算 " + $computed[$key])
            } else { Ok ($sid + " " + $key + " 数量 " + $computed[$key] + " 与重算一致") }
        }
    }

    if ([int]$sc.expected.itemCount -ne $expItems.Count) { Bad ($sid + " expected.itemCount 与 items 行数不符") }
    else { Ok ($sid + " itemCount = " + $expItems.Count) }

    $purchasedFlagged = @($expItems | Where-Object { $_.purchased -eq $true }).Count
    if ($null -ne $sc.expected.purchasedCount -and [int]$sc.expected.purchasedCount -ne $purchasedFlagged) {
        Bad ($sid + " expected.purchasedCount 与 items 中已买行数不符")
    }

    foreach ($it in $expItems) {
        $p = $it.purchased
        if ($null -eq $p) { $p = $false }
        if ($p -eq $true) { Ok ($sid + " 物料 " + $it.name + " 标记为已买") }
    }

    # 断言号唯一 + 断言值与重算值对齐
    foreach ($block in @('ui', 'api')) {
        foreach ($a in @($sc.$block.assertions)) {
            $aid = [string]$a.id
            if ($seenAssertion.ContainsKey($aid)) { Bad ("断言号重复: " + $aid) } else { $seenAssertion[$aid] = $true; $allAssertionIds += $aid }

            $kind = [string]$a.kind
            $selKey = $null
            if ($null -ne $a.selector) { $selKey = ([string]$a.selector.name) + '|' + ([string]$a.selector.unit) }

            switch ($kind) {
                'itemCountEquals' {
                    if ([int]$a.expect -ne $computed.Count) { Bad ($aid + " 期望 " + $a.expect + " 行，重算 " + $computed.Count + " 行") }
                    else { Ok ($aid + " 行数断言与重算一致") }
                }
                'itemQuantityEquals' {
                    if (-not $computed.ContainsKey($selKey)) { Bad ($aid + " 重算结果里没有 " + $selKey) }
                    elseif ($computed[$selKey] -ne [double]$a.expect) { Bad ($aid + " 期望 " + $a.expect + "，重算 " + $computed[$selKey]) }
                    else { Ok ($aid + " 数量断言与重算一致 (" + $selKey + "=" + $a.expect + ")") }
                }
                'itemAbsent' {
                    if ($computed.ContainsKey($selKey)) { Bad ($aid + " 应缺席的物料仍在: " + $selKey) } else { Ok ($aid + " 缺席物料正确: " + $selKey) }
                }
                'itemSetEquals' {
                    $aKeys = @($a.expect | ForEach-Object { ([string]$_.name) + '|' + ([string]$_.unit) } | Sort-Object)
                    $dd2 = Compare-Object -ReferenceObject $aKeys -DifferenceObject $ck
                    if ($dd2) { Bad ($aid + " 集合断言与重算不一致") } else { Ok ($aid + " 集合断言与重算一致") }
                }
                'itemPurchasedEquals' {
                    if (-not $expMap.ContainsKey($selKey)) { Bad ($aid + " 预期里没有 " + $selKey) }
                    else {
                        $p = $expMap[$selKey].purchased; if ($null -eq $p) { $p = $false }
                        if ([bool]$p -ne [bool]$a.expect) { Bad ($aid + " 已买状态与预期行不符") } else { Ok ($aid + " 已买状态断言自洽") }
                    }
                }
                'purchasedCountEquals' {
                    if ([int]$a.expect -ne $purchasedFlagged) { Bad ($aid + " 已买数断言 " + $a.expect + " 与预期行数 " + $purchasedFlagged + " 不符") }
                    else { Ok ($aid + " 已买数断言自洽") }
                }
                'duplicateIdsDeduped' {
                    $dupIds = @($a.request.recipeIds | ForEach-Object { [string]$_ } | Sort-Object -Unique)
                    $agg = Get-Aggregate $dupIds
                    $bad2 = @()
                    foreach ($prop in @($a.expect.PSObject.Properties)) {
                        $k2 = [string]$prop.Name
                        if (-not $agg.ContainsKey($k2)) { $bad2 += ($k2 + " 缺失") }
                        elseif ($agg[$k2] -ne [double]$prop.Value) { $bad2 += ($k2 + " 期望 " + $prop.Value + "，去重重算 " + $agg[$k2]) }
                    }
                    if ($bad2.Count) { Bad ($aid + " 重复 ID 去重口径核对失败: " + ($bad2 -join '; ')) }
                    else { Ok ($aid + " 重复 ID 去重口径与配方重算一致") }
                }
                'itemsFieldAbsent' {
                    $activeName = [string]$expected.contract.active
                    $variant = $expected.contract.variants.$activeName
                    $sample = @($variant.generate.response.items)
                    if ($sample.Count -eq 0) { Bad ($aid + " contract 变体 " + $activeName + " 缺少响应样例") }
                    else {
                        $sampleFields = @($sample[0].PSObject.Properties.Name)
                        $present = @($a.expect | Where-Object { $sampleFields -contains [string]$_ })
                        if ($present.Count) { Bad ($aid + " 契约样例里出现了应为缺席的字段: " + ($present -join ',')) }
                        else { Ok ($aid + " 契约样例确认无 " + (($a.expect) -join '/') + " 字段（已买只在前端）") }
                    }
                }
                default { Ok ($aid + " 结构断言（" + $(if ($kind) { $kind } else { 'ui' }) + "），人工核对") }
            }
        }
    }
}

# 清单与手动步骤覆盖
$checklistPath = Join-Path $QaRoot 'acceptance-checklist.md'
$stepsPath = Join-Path $QaRoot 'manual-steps.md'
$clText = Get-Content -LiteralPath $checklistPath -Raw -Encoding UTF8
$stText = Get-Content -LiteralPath $stepsPath -Raw -Encoding UTF8

foreach ($id in $scenarioIds) {
    if ($clText -notmatch [regex]::Escape($id)) { Bad ("验收清单缺用例: " + $id) }
    if ($stText -notmatch [regex]::Escape($id)) { Bad ("手动步骤缺用例: " + $id) }
}
Ok "清单与手动步骤覆盖全部用例"

$clAssertionIds = @([regex]::Matches($clText, '(UI|API)-\d{2}-\d+') | ForEach-Object { $_.Value } | Sort-Object -Unique)
$missInChecklist = @($allAssertionIds | Where-Object { $clAssertionIds -notcontains $_ })
$missInExpected = @($clAssertionIds | Where-Object { $allAssertionIds -notcontains $_ })
if ($missInChecklist.Count) { Bad ("清单缺断言: " + ($missInChecklist -join ',')) } else { Ok "清单覆盖全部断言条目" }
if ($missInExpected.Count) { Bad ("清单出现预期文件没有的断言: " + ($missInExpected -join ',')) } else { Ok "清单断言号无孤儿" }

# 界面与接口断言分开存在
foreach ($sc in $scenarios) {
    if (@($sc.ui.assertions).Count -lt 1) { Bad ($sc.id + " 缺界面断言") }
    if (@($sc.api.assertions).Count -lt 1) { Bad ($sc.id + " 缺接口断言") }
}
Ok "每个场景均含界面断言与接口断言"

Write-Host ""
Write-Host ("通过 " + $script:pass + " 项，失败 " + $script:fail + " 项")
if ($script:fail -gt 0) { exit 1 }
