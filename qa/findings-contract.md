# 契约观察（只读核对 backend/server.cjs，非实测结论）

准备验收资产时仓库里还没有原型；随后 `backend/server.cjs` 出现在工作树中（属原型任务）。这里记录只读核对到的接口形状，供接口断言对齐与后续定口径使用。文件可能变动，变动时只改 `expected-results.json` 的 `contract.variants.observed`，不动任何期望数值。

## 实际接口

- `GET /recipes` → `200 {"recipes":[{"id","name","ingredients":[{"name","quantity","unit"}]}]}`
- `POST /shopping-list`，body `{"recipeIds":[...]}` → `200 {"items":[{"name","quantity","unit"}]}`
- 空数组 → `200 {"items":[]}`（不报错）
- 未知 ID 或 `recipeIds` 非数组 → `400 {"error":"..."}`
- 请求体超过 16 KiB → `413`；方法不匹配 → `405`

## 缺口清单（影响验收覆盖，需决策）

| 编号 | 现象 | 影响 | 建议 |
| --- | --- | --- | --- |
| G1 | `items` 无 `purchased` 字段，也没有 `PATCH` 接口 | 勾选已买没有接口面，只能判界面 | 若已买要持久化则补字段与接口；不补则 `TC-05` 接口侧只判「勾选不影响清单内容」，已按此写好 |
| G2 | `items` 无稳定 `key` | 勾单选不中行时只能靠 `name`（+`unit`）定位 | 需要持久化时补 `key`，避免同名跨单位撞行 |
| G3 | 空选返回 `200` 而非 `400` | `D1` 实际落到 fallback 口径 | 界面层仍按主口径做按钮拦截，避免空清单页 |
| G4 | 同一请求内重复 `recipeIds` 用 `Set` 去重 | 与「重复生成不累加」方向一致，但属接口口径 | 已写成 `API-07-3` 固化该行为 |
| G5 | 前端尚未出现 | 全部界面断言无实现可依 | 界面侧待前端落地后按 `manual-steps.md` 执行 |
| G6 | 后端按配方在代码内硬编码 | 配方改一处要同步 `recipes.json` | 若后续外置配方，`recipes.json` 与之一并更新后重跑 `validate.ps1` |

## 已用接口自检复核

`qa/api-runner.ps1` 在 `127.0.0.1:39117` 起服务跑过一轮，31 条接口断言全通过：七个场景的物料集合、行数、数量、缺席物料与重复 ID 去重均与配方独立推导值一致。这只证明契约对齐，不等于界面已验。

## 顺带看到的实现细节

- `OPTIONS` 预检回 `204` 并带 CORS 头，跨域直连可用。
- 未知路径回 `404 {"error":"接口不存在"}`，未出现 500。
- 合并键用 `JSON.stringify([name, unit])`，与 `recipes.json` 的 `name+unit` 口径一致，无跨单位混算。
