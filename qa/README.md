# qa/ — 购物清单验收资产

给「选菜 → 生成购物清单 → 勾选已买 → 返回改选 → 重新生成」这条流程准备的可复用验收包。数值全部由原始配方独立推导，不依赖原型实现，也不从实现结果回填。

仓库起初只有初始提交；准备过程中 `backend/server.cjs` 出现（属原型任务），于是只读核对了接口形状并把 `api.assertions` 对齐到真实路径与字段，期望数值一条未改。接口只覆盖到清单内容，已买状态只存在于前端，因此已买只在界面层判。契约差异记录在 `findings-contract.md`。

## 文件

| 文件 | 作用 |
| --- | --- |
| `recipes.json` | 唯一配方来源：番茄炒蛋 = 番茄 2 个 + 鸡蛋 2 个；番茄豆腐汤 = 番茄 1 个 + 豆腐 1 块（均 1 人份） |
| `expected-results.json` | 7 个场景的预期：合并后的物料、行数、已买状态；每个场景同时含 `ui.assertions` 与 `api.assertions`；`contract.variants` 记录实际接口形状与替换用 canonical 形状 |
| `acceptance-checklist.md` | 验收清单，勾选式，界面断言与接口断言分列；含 D1–D4 口径确认区与执行记录表 |
| `manual-steps.md` | 7 步手动操作，约 5 分钟走完全流程 |
| `validate.ps1` | 静态自检：解析全部 JSON、用配方重算并比对预期、核对清单/步骤的用例号与断言号覆盖 |
| `api-runner.ps1` | 打接口跑全部接口断言（只判接口，不碰界面），人工项默认打印待核 |
| `findings-contract.md` | 只读核对到的接口缺口与口径差异 |
| `evidence/` | 界面实测截图 17 张（420×900，桌面 Chrome headless），与报告附表、清单 4.2 的用例逐条对应 |
| `design-directions-acceptance.md` | 两套视觉方向稿的到件核对与五项验收要点 |
| `design-directions-recheck.md` | 修订稿复验：受检文件哈希、状态/对比度/已买符号/源稿链接逐项结论与待修位置 |

## 预期口径

- 同名同单位相加并合并成一行：双选时番茄 = 2 + 1 = 3 个。
- 跨单位不合计：鸡蛋按 个、豆腐按 块，各自一行。
- 顺序不作断言，按 `name|unit` 无序集合比对。
- 新生成清单 `purchased` 全为 false；勾选已买只改状态，不改行数与数量。
- 取消汤重新生成后，豆腐行必须消失，番茄回落为 2，不得残留 3。

## 关键场景预期值

| 用例 | 选择 | 预期 |
| --- | --- | --- |
| TC-01 | 空选 | 0 行 |
| TC-02 | 番茄炒蛋 | 番茄 2 个、鸡蛋 2 个 |
| TC-03 | 番茄豆腐汤 | 番茄 1 个、豆腐 1 块 |
| TC-04 | 双选 | 番茄 3 个、鸡蛋 2 个、豆腐 1 块 |
| TC-05 | 双选 + 勾选鸡蛋已买 | 3 行不变，已买 1 行 |
| TC-06 | 双选 → 返回取消汤 → 重新生成 | 番茄 2 个、鸡蛋 2 个，无豆腐 |
| TC-07 | 双选重复生成（附加） | 仍 3 行，番茄仍 3 |

## 用法

```powershell
# 静态自检：JSON 可解析、数值可由配方重算、清单与步骤无孤儿编号
powershell -NoProfile -ExecutionPolicy Bypass -File qa\validate.ps1

# 接口断言：服务已启动时执行（默认 127.0.0.1:3001）
powershell -NoProfile -ExecutionPolicy Bypass -File qa\api-runner.ps1 -BaseUrl http://127.0.0.1:3001
```

两者全绿退出码 0。改动配方或预期后先跑静态自检，再走 `manual-steps.md` 的界面一轮、`api-runner.ps1` 的接口一轮；两轮分开记，不许用一方的通过掩盖另一方的失败。

## 待定口径

`expected-results.json` 的 `decisions` 列出 D1–D4：空选能否提交、重新生成是否保留已买、数量展示形式、返回是否回显已选。D1 与 D2 影响 TC-01 / TC-06 的判法，需先定；D4 缺失则 TC-06 直接阻断。

## 边界

本包只做验收资产，不改原型代码，也不把接口自检当成界面已验。界面实测已在 2026-12-07 按 `manual-steps.md` 跑过一轮桌面 Chrome，结果与逐条证据填在 `acceptance-checklist.md` 4.1–4.2；D1、D2 未定，TC-01 只按或条件条件通过、TC-06 的 UI-06-6 挂起，接口轮与真机仍未跑，暂不放行。设计稿按 `design-directions-acceptance.md` 的五项要点验收，修订稿结论见 `design-directions-recheck.md`。复核后改动配方或预期，先跑 `validate.ps1` 再重走两组。
