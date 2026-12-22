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
| [android-v41-gap-2026-12-14.md](android-v41-gap-2026-12-14.md) | 2026-12-14 Android 与 V4.1 的品牌/页面差异只读核对；当时实施/构建暂停，后由 V41-AND-01 恢复接续 |
| [v41-android-visual-task-2026-12-14.md](v41-android-visual-task-2026-12-14.md) | V41-AND-02 任务卡：A–G 视觉核对的原始冻结对象及两项 QA 边界 |
| [v41-android-p1-fix-task-2026-12-16.md](v41-android-p1-fix-task-2026-12-16.md) | 4 项 P1 发现、3 个修复批次的新包定向复测与剩余限制 |
| [v41-android-visual-integration-2026-12-16.md](v41-android-visual-integration-2026-12-16.md) | 原 A–G 核对、owner 集成、新包 P1 关闭范围与 P2/P3 队列 |
| [v41-android-next-stage-2026-12-16.md](v41-android-next-stage-2026-12-16.md) | Android 顺序卡：03–06 已交付限定范围；07 当前候选已完成重建/JVM 与隔离 Android 35 AVD 匿名离线主流程；G 登录个人菜谱/照片、视觉矩阵、跨端冻结与试用准入仍未完成 |
| [v41-android-b-flow-2026-12-16.md](v41-android-b-flow-2026-12-16.md) | V41-AND-03 B 批食谱与烹饪限定范围交付：新包、47 项 JVM、32 组隔离运行证据及剩余限制 |
| [v41-android-life-refine-2026-12-16.md](v41-android-life-refine-2026-12-16.md) | V41-AND-04 D 批限定范围交付：草稿保护、删除确认/8 秒撤销、系列历史与状态入口，72 项 JVM 和 28 组隔离证据及剩余限制 |
| [v41-android-data-tools-refine-2026-12-16.md](v41-android-data-tools-refine-2026-12-16.md) | V41-AND-05 E 批限定范围交付：最终 APK `c5263ec…f14b`、24 项 JVM 断言、14 组三件套及备份/健康/迁移提示限制 |
| [v41-android-personal-refine-2026-12-16.md](v41-android-personal-refine-2026-12-16.md) | V41-AND-06 G 批交付：报告候选 APK `290d631e…b41b2a5`、构建与六个 JVM 入口；AVD ANR/ADB 掉线、fixture 登录与 G UI 验收阻塞；原报告部分源/日志指纹经集成复核发现不一致 |
| [v41-android-next-integration-2026-12-17.md](v41-android-next-integration-2026-12-17.md) | V41-AND-07 候选 `4d85516f…b76f97`；37/37 Gradle actions、8 个 JVM 入口通过；103 个 Android 输入指纹及 47 个 PNG/XML 证据见忽略目录清单；Android 35 隔离 AVD 安装回读 hash 一致，匿名主链路与统计回看完成；G 登录/照片、视觉无障碍矩阵、实体设备/服务和跨端冻结仍未验 |

## V4.1 本轮证据交付入口（2026-12-17 更新）

本轮任务卡和派发状态见 [当前推进计划](../design/v4/推进计划.md)。下表链接到实际交付报告；进行中的核对保持待验，不预记通过。

提交后的剩余验收基于 `ebdece6` 并行执行，见[本轮任务卡](v41-acceptance-followup-2026-12-17.md)与[候选来源索引](v41-candidate-index-2026-12-17.json)。Android G/适配/恢复正在原专用 AVD 续测；Web 已对本机隔离后端验证注册、菜谱新建与保存后重开读取，照片及完整公共流程仍测；HarmonyOS 候选已重建但 API≥24 设备门槛阻塞。下表历史通过结果仍只对应各自受检版本。

| 任务 | 证据路径 | 当前登记 |
|---|---|---|
| V41-AND-01 | [v41-android-build-2026-12-14.md](v41-android-build-2026-12-14.md) | 已完成原范围：APK `c0fe0a…f5fab` 的 AND-CATALOG-01 / P1 随 2.0.0 离线目录按报告范围关闭，12 项兼容回归和 1.3→2.0 隔离原地升级通过。后续批次各自候选按独立报告记录；不将其 app version 元数据或设备证据外推至本轮候选。 |
| V41-AND-02 | [任务卡](v41-android-visual-task-2026-12-14.md)、[静态 QA](v41-android-visual-source-2026-12-14.md)、[运行 QA](v41-android-visual-runtime-2026-12-14.md)、[集成报告](v41-android-visual-integration-2026-12-16.md)、[P1 修复报告](v41-android-p1-fix-task-2026-12-16.md)、验证清单（本机 `android/.gradle/v41-p1-fix/verification-manifest.json`） | 本轮核对、集成及 P1 定向修复已交付：AND-REM-01、AND-DATE-01/02、AND-MEAL-DATE-01 共 4 项发现、3 个批次在新包限定范围关闭。APK `285339fa…9d63d1`、安装回读同 hash；完整构建/增量核验、45 项 JVM 检查（含 12 项目录兼容）、29 组三件套及 93 个 src 指纹已记录。P2/P3、实体设备和真实权限/服务另列；新包未全量复验 A–G 或旧 1.3→2.0 升级，不标全量视觉通过 |
| V41-AND-03 | [B 批报告](v41-android-b-flow-2026-12-16.md)、[下一阶段任务卡](v41-android-next-stage-2026-12-16.md) | 已交付限定范围：B 批 P2 第 4–6 项在新 APK SHA 95215b8e78fac03637a1a6ace0c6644ce63b57c70645b204d0cc24e92bb3e230 上关闭；完整构建、47 项 JVM 检查、32 组三件套和 94 个 src 指纹已记录。异常态、全量 A–G、实体设备、真实权限/服务及旧 1.3→2.0 全套安装升级仍未完成；后续 D/E/G/07 各按独立候选报告记录；不标全量视觉通过 |
| V41-AND-04 | [D 批报告](v41-android-life-refine-2026-12-16.md)、验证清单（本机 `android/.gradle/v41-life/verification-manifest.json`） | 已交付限定范围：P2 第 1、2、3、10 项关闭；P3 第 1 项部分待验。APK SHA 4f9ab1fb908bc66edc54139ad4d0dfba6ecbb9d96668a2d14e9320345b4ef0cb，安装回读同 hash；完整构建/测试源码编译及 5 个 Kotlin main 实际执行 72 项 JVM 检查通过；28 组三件套、99 个 src 指纹。冲突主要由 JVM 覆盖，空篮子/kitchen=null 不能证明非空采购与续做 UI；日历弹层、全量 A–G、旧版本全套升级及实体设备/真实服务待验。自有 AVD 已关闭 |
| V41-AND-05 | [E 批任务卡](v41-android-next-stage-2026-12-16.md#v41-and-05e-批恢复预览与提示)、[交付报告](v41-android-data-tools-refine-2026-12-16.md) | 已交付限定范围：APK SHA-256 `c5263ec…f14b`，安装回读同 hash；离线完整构建及 24 项 JVM 断言通过，14 组三件套。最终包设备复测覆盖配置重建、恢复/健康预览、迁移过期拦截/刷新/取消和长文件名。写入拒绝重试、v1/v2 最终包提交、提醒实例竞争及真实权限/服务仍待验；04 P3 第 1 项另列；后续 06/07 结果见相应报告 |
| V41-AND-06 | [G 批交付报告](v41-android-personal-refine-2026-12-16.md)、[07 集成复核](v41-android-next-integration-2026-12-17.md) | 已交付限定范围：G 元数据/分节源码与当前候选一致；强制完整构建与八个 JVM 入口通过；匿名离线主流程设备冒烟完成。原报告部分测试/构建来源指纹不符，具体差异已说明；账号登录、个人菜谱编辑、照片/服务场景仍未验 |
| V41-AND-07 | [集成核验报告](v41-android-next-integration-2026-12-17.md)、来源清单（本机 `android/.gradle/v41-integration-source-manifest.json`）、设备证据索引（本机 `android/.gradle/v41-integration-evidence-index.json`） | 候选 APK SHA-256 `4d85516f…b76f97`，versionCode 1 / versionName 0.1.0，内置菜谱 contentVersion 2.0.0；完整重建 37/37 actions、8/8 JVM 入口退出码 0，103 个 `android/app/src` 输入绑定；在 `v41_g_refine` Android 35 隔离 AVD 安装回读同 hash，离线主链路到统计回看通过，0 FATAL/0 ANR，47 个 PNG/XML 证据。账号个人菜谱/照片、显示与无障碍矩阵、实体设备/服务及跨端候选冻结/试用准入仍待验 |
| V41-WEB-01 | [v41-web-2026-12-14.md](v41-web-2026-12-14.md) | 已完成：web/package-lock.json 固定依赖，npm test 30/30、TypeScript 5.9.3、Vite 7.3.8 生产构建通过；10 组隔离 Chromium 沿用既有证据；真实服务/设备未验 |
| V41-BE-01 | [v41-catalog-2026-12-14.md](v41-catalog-2026-12-14.md) | 历史报告记录 Backend 自测 209 项；2026-12-17 当前工作区 npm run test:qa 为 240 项全绿，内容校验/检查和 QA 预期回放通过；Android 随包离线目录 2.0.0 与目录升级验收仍按原报告范围引用；线上状态未验 |
| V41-HM-02 | [当前候选构建报告](v41-harmony-candidate-2026-12-17.md)、[历史设备复核](v41-harmony-recheck-2026-12-17.md) | 从已推送基线全量重建；signed HAP SHA `B6DCEC50…22E5EC80`，151 项输入稳定、33/33 构建任务执行、包内映射检查通过。HDC 为空；API≥24 设备缺失，安装和 A–G 仍阻塞 |
| V41-AND-08 | [提交后验收任务卡](v41-acceptance-followup-2026-12-17.md)、[部分设备报告](v41-android-acceptance-followup-2026-12-17.md)、[候选索引](v41-candidate-index-2026-12-17.json) | Android 35 专用 AVD 上部分核验 APK/source、旧菜详情与 G 表单；G03 主次动作与稿不符列 P2，保存/重开、导入、照片、恢复及 TalkBack 朗读未验。专用 AVD、应用资料、private fixture、reverse 和隔离服务均已核实清理 |
| V41-WEB-02 | [提交后验收任务卡](v41-acceptance-followup-2026-12-17.md)、[部分浏览器报告](v41-web-acceptance-followup-2026-12-17.md)、[P2 修复报告](v41-web-fallback-fix-2026-12-18.md)、[候选索引](v41-candidate-index-2026-12-17.json)、[修复证据目录](v41-web-fallback-evidence-2026-12-18/) | 离线回退提示 P2 已修复：公共面板可见、15 菜可用、筛选/详情/收藏和 1280/420/390/360 浅深色无横向溢出；npm test 35/35、build 19 modules、Chromium 159 定向复测通过。完整 private-flow、真实设备、读屏、认证来源返回仍未验 |
| V41-TRIAL-01 | [v41-trial-plan-2026-12-17.md](v41-trial-plan-2026-12-17.md) | 一周真实试用执行卡已交付，参与者试用未开始；本轮账号生命周期实现不代表设备试用准入，历史 Android/HarmonyOS 设备门槛仍按实际试用平台判定 |
| V41-ACCOUNT-01 | [v41-account-migration-decision-2026-12-17.md](v41-account-migration-decision-2026-12-17.md) | 数据责任与用户选择已冻结：受邀小范围、用户自行运行、一次性恢复码、在线账号即时删除、手动加密备份最长 30 天；本机生活记录与账号删除分离 |
| V41-ACCOUNT-02 | [契约](../backend/CONTRACT.md)、[账号决策](v41-account-migration-decision-2026-12-17.md#2026-12-19-用户决定与账号生命周期实现)、本轮各端定向回归 | 四端与 Backend 已实现恢复码、密码找回、账号删除；Backend 263 项、HarmonyOS 13 项、Android 生命周期 56 项与账号安全 45 项、Web 集成 `npm test` 54 项通过，Web 构建与 HarmonyOS HAP 构建通过。Android owner 报告 Kotlin 编译通过；本轮较早 debug APK 构建通过。中控另一次 Gradle 依赖解析曾失败。未验真实服务、设备、手动备份/恢复；没有提交或推送 |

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
