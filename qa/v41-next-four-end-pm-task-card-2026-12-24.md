# V4.1 下一阶段四端 PM 任务卡：轻松记一餐和生活状态

日期：2026-12-24
仓库：F:/AI/hmDevCode/yewuchen
审计类型：只读源码、测试、契约和工作区审计；本文件是本轮唯一新增文件。

## 1. 事实与基线核对

### 1.1 工作区与交付边界

- 当前 Git HEAD 是 195a22577acb60245676f0594fea71c7414a8956，分支为 main。
- 工作区有未提交改动，必须保留：
  - HarmonyOS：app/entry/src/main/ets/data/JournalFile.ets、model/Cooking.ets、model/Journal.ets、pages/Settings.ets、pages/Today.ets 及已有测试；未跟踪 data/MealPhoto.ets、model/JournalBackup.ets、test/JournalBackup.test.ets、app/scripts/journal-backup-regression.test.cjs、app/scripts/today-quick-meal-regression.test.cjs。这些是 Item 87 的快捷补记、每日状态合并、餐次照片和 v4 媒体备份实现，禁止覆盖、清理、reset 或重复派工。
  - Android：android/app/src/main/java/com/yirenshi/meals/BackupRestorePreview.kt、SettingsScreen.kt、android/app/src/test/java/com/yirenshi/meals/BackupRestoreCheck.kt。这是“配置重建期间恢复预览不失效”修复；orca worktree ps --since 7d 显示最近 Android 会话已报告“第 7 项已修复，并补上覆盖配置变化的 JVM 回归”，当前没有进行中的 Android 写手。新任务 owner 必须保留三项改动，不能重派或覆盖。
  - Web：web/index.html、src/catalog-notice.ts、src/main.ts、src/recipes.ts、tests/catalog-notice.test.ts、未跟踪 tests/catalog-live.test.ts 属于其他任务；Web Worker 必须先对账后增量接续，不能丢弃。
  - 小程序本轮没有工作区差异。
- 本轮不提交、不推送、不清理工作区；不修改 design/v4/推进计划.md、qa/README.md 或其他产品源码、测试、设计、共享计划。

### 1.2 Item 87 和阶段决定

Item 87「HarmonyOS 快捷生活记录首版实现」已经验收关闭，不在本卡重新派工。已确认：今日一屏快捷记餐、早餐/午餐/晚餐选择、同日同餐次编辑不重记、每日状态按日保留并更新、可选本机餐次照片、带 manifest 的 v4 照片媒体备份、旧 v1–v3 JSON 读取、JSON-only 导出不含照片、缺图恢复保留餐次和状态并标记附件不可用。自动化为 Node 16/16、Hypium 35、HAP 构建退出码 0；真机、照片权限、小屏/读屏和七日试用未测，仍是设备验收缺口。

design/v4/推进计划.md 的 2026-12-22 决定批准 V0.1 个人自用阶段，范围包括快速补记一餐、每日生活状态、可选本机餐次照片及照片备份兼容、“家中已有食材直接开始”、公共菜谱内容 2.0.1。业主已批准下一阶段 yewuchen 四端推进：HarmonyOS(app/)、Android(android/)、Web(web/)、微信小程序(miniprogram/)。qinghe-house 单独出图，不纳入本卡。此前 Web/小程序暂停决定被新阶段决定覆盖；仍不增加账号云同步、生活记录上传、无真实价值的预防功能。

### 1.3 当前真实状态

| 端 | 快捷记餐 | 生活状态 | 照片/备份 | 本轮结论 |
|---|---|---|---|---|
| HarmonyOS | Today 快捷表单；Cooking.saveQuickMeal 写 selfCooked:false 和可选 manualMealName；冲突、编辑、失败保留已实现 | 快捷表单与 LifeWorkspace 共用每日状态；专页编辑/删除/8 秒撤销和周月回顾已有 | meal-photos 本机目录；JSON-only 去照片；v4 manifest+base64；v1–v3 兼容；缺图标记 | Item 87 已交付，只补快捷删除撤销等真实缺口 |
| Android | 只有选菜→采购→做菜→完成→记餐；CookedMeal 无 selfCooked/manualMealName，没快捷补记入口 | PlannerStateEditor 支持心情、精力、短记、按日编辑/删除；周月回顾已有 | HealthStorage 是 Android 自有 v1–v4 JSON，当前没有餐次照片媒体包 | P1 补快捷补记和统计口径；另做本端照片/备份媒体 |
| Web | 只有烹饪完成后 saveCookedMeal；没有 manual meal/selfCooked、快捷编辑/删除 | LifeUI.stateForm 有按日状态、删除确认、1–5、短记；无状态 undo | Web v1–v4 本机 JSON 不含照片，CookedMeal 无手工字段 | P1 补快捷补记和字段；P2 状态恢复、照片媒体 |
| 小程序 | 只有 newMeal→select→cook→finishMeal；今日入口是选菜，不是快捷补记 | pages/life 与 utils/life 已有状态/回顾；无状态 undo | Journal v3 + personal backup；照片不在数据工具导出 | P1 补快捷补记；P2 照片/媒体和状态恢复 |

## 2. 冻结的产品、数据和迁移口径

1. 日期用设备当地 YYYY-MM-DD。HarmonyOS dayKey 在 app/entry/src/main/ets/model/Journal.ets:103-108；Web 在 web/src/life-data.ts:31-37；小程序在 miniprogram/utils/journal.js:40-54；Android 由 HealthDates 生成本地日期。不得用 UTC 日期截断替代本地日。
2. selfCooked:true（或端内等价的自炊完成记录）才进入自炊统计、烹饪天数和连续自炊天数。快捷补记写 selfCooked:false，是用餐记录但不是自炊；显示在今日/历史，排除自炊统计和连续自炊。
3. 同日同餐次编辑复用稳定 ID，不追加第二条。已有自炊、历史餐次或已完成计划餐时，快捷记录拒绝覆盖、不自动换餐次。并发/过期表单拒绝写入，保留输入并要求重读。
4. 每个本地日最多一条状态；mood/energy 可为 null 或 1–5，note 可空但三者不可同时为空。状态只存在本机，不上传、不加入账号云同步。
5. 快捷表单与状态同屏时在一个本机事务中提交；失败时旧记录不变，表单保留可重试。快捷表单未填写的状态字段保留该日旧值；清空状态走状态专页明确清空或删除。
6. 今日、历史、统计使用同一口径：补记带“补记/非自炊”标签；自炊统计和连续天数仅读自炊记录；状态均值忽略 null，不按 0 分计算。

### 备份与迁移

| 端 | 当前完整备份 | 旧格式 | 餐次照片现状 |
|---|---|---|---|
| HarmonyOS | legacy Journal v3 JSON；v4 为 format=yewuchen-journal-backup、packageVersion=4、manifest+base64 | JournalFile.readJournal 接 v1–v3；parseJournalBackup 接 v1–v3/v4 | MealPhoto.ets 管理本机文件、mime、SHA-256、暂存恢复；缺图设置 photoUnavailable |
| Android | HealthStorage.kt:94-104 的 tanlang-hua-ji-goals-backup v1–v4；HealthBackup.life 可带本端生活/餐食 | HealthStorage.kt:129-164 读 v1–v4 | 当前没有餐次照片字段或 media manifest；账号菜谱照片不等于餐次照片 |
| Web | LocalBackup.kind=yirenshi-web-local-backup，v1–v4，见 local-data.ts:56-63,283-298 | parseLocalData/parseLocalBackup 读 v1–v4，缺 life 时初始化 | 明确不含照片；账号菜谱照片是另一路 |
| 小程序 | Journal v3 + personal recipes/drafts，transfer.js:363-403 只支持完整 v1–v3 | Journal v1–v3，缺字段按旧规则保留/初始化 | data-tools 页面明确照片不在任何数据工具导出 |

- life-v1 只迁移 goals、health、plans、series/occurrences、states；不迁移餐食照片、完整餐食日志、烹饪中间态、提醒排程、账号、token、服务地址或个人菜谱照片。
- 本阶段不修改 shared/transfer/life-v1.schema.json：状态已有 day/mood/energy/note，餐食和照片不属于 life-v1；改 schema 会扩大兼容风险且没有用户收益。
- 各端完整备份只承诺同端恢复；跨端只承诺 life-v1 生活资料迁移，不把“四端 v4”写成四端互读。
- JSON-only 降级去掉照片引用或标记不可用，但保留餐次和状态；v4 缺图恢复保留餐次、状态和补记标记，不丢整条 Journal。

## 3. 四端真实用户流程和差距

### 3.1 HarmonyOS

**轻松记一餐：**触发在 Today.ets:404-405，默认 slotAt 当前小时；Today.openQuickMealForm（125-150 行）打开日期/餐次表单，selectQuickMealSlot（152-165 行）处理早餐、午餐、晚餐和同餐次冲突；输入描述、状态、照片后，saveQuickMeal（175-195 行）在一个 updateJournal 中调用 Cooking.saveQuickMeal，成功提示“餐次已保存；当天生活状态按本次填写合并保留”。Cooking.cookedMeals（213-236 行）排除 selfCooked:false，所以补记不进自炊统计。过期编辑由 snapshot 拒绝，失败保留输入；照片权限/读取失败可无照片保存或重试。当前 Node 回归证明函数行为，不是设备通过。

**生活状态：**Today 快捷表单同屏写入；LifeWorkspace.openState（components/LifeWorkspace.ets:176-180）从今日/历史进入；saveLifeState（LifeService.ets:91-101）按日保存，LifeWorkspace.reviewSummary（281-286 行）算周/月均值，life-v1 支持 states。LifeService.commit 事务失败保留草稿，删除有确认和 LifeUndoBar 的 8 秒撤销。缺口是状态短记没有源码长度校验（Journal.ets:147-151）以及快捷餐删除只有确认没有同等 8 秒撤销，分别 P2/P1。

**照片/备份：**Today.ets:197-210、534-547 选择/更换/移除；MealPhoto.ets:105-120 存入 filesDir/meal-photos；JournalFile.exportJournalV4（325-356 行）写 manifest、recordIds、mime、长度、SHA-256、base64；Settings.ets:1006-1056、2104-2113 提供 JSON-only/v4/恢复。恢复先校验和暂存，缺图由 markRestoredPhotoReferences 标记 photoUnavailable，餐次和状态保留。设备相册权限、取消、清理、小屏、读屏和七日体验待完成。

### 3.2 Android

**轻松记一餐：**AppScreens.kt:460-473 的 MealActionBar 只有选菜、生成清单、采购、开始/继续烹饪，没有快捷入口。MealsViewModel.startCooking（136-162 行）要求清单有效、全部买齐、公共菜谱步骤存在；完成后 saveMealReview（186-193 行）写 CookedMeal。LifeData.kt:24-28 的 CookedMeal 没有 selfCooked/manualMealName/slot。今日和 HealthScreens.kt:159-184 只统计自炊餐。没有快捷描述、非自炊、冲突、编辑不重记、删除撤销和失败保留路径，P1。

**生活状态：**PlannerStateEditor（PlannerForms.kt:116-167）已有按日表单，PlannerModels.kt:101-108 保存/删除，133-150 按周/月回顾；LifeData.validate（88-93 行）保证 1–5 和同日唯一。PlannerFormDialog（54-69 行）保存失败保留输入，MealsViewModel.undoPlanner 有 8 秒 undo。缺口是与快捷补记合并到同一事务、补记来源/标签，以及短记长度，P1/P2。

**备份/照片：**HealthStorage.kt:94-104 是 Android 自有 v1–v4；SettingsScreen.kt:381-455 有恢复预览；当前无餐次照片字段/manifest。PrivateRecipeRepository.kt、PhotoTransfer.kt 只处理账号个人菜谱照片。新增必须保持旧 v1–v4，照片失败只标附件不可用，不需要后端。当前 Android 三项恢复预览 dirty 不是本轮新任务。

### 3.3 Web

**轻松记一餐：**index.html:231-240 只有今天的自炊列表；main.ts:2605-2615 从菜谱开始烹饪，2781-2850 步骤完成后选餐次、用时和评分并 saveCookedMeal；local-data.ts:248-262 按 day:mealSlot 防重复。没有一行描述、非自炊、快捷编辑/删除/undo、状态合并，P1。保存烹饪失败可恢复 localData 快照，但没有快捷表单可保留。

**生活状态：**LifeUI.renderToday（life-ui.ts:101-110）和 stateForm（129-153）提供心情/精力/短记、删除确认、maxLength 10000、按日状态；life-data.ts:74-78 校验 1–5；main.ts:977-1047 与 lifeUI.review 显示逐日回顾。LifeUI.change（77-83）保存失败显示错误，但状态无 undo；快捷事务和统一短记限制为 P1/P2。

**备份/照片：**local-data.ts:264-299 的 Web v1–v4 本机 JSON 明确不含照片；index.html:380-405 的照片是账号个人菜谱流程。需增加本机餐次媒体索引和 manifest，不能只持久化 Blob URL；JSON-only 不带照片，缺图保留 Journal，P2。

### 3.4 微信小程序

**轻松记一餐：**today/index.js:229-246 的早餐/午餐/晚餐按钮创建 cooking.newMeal 后跳 select；cooking.js:101-167 只处理买齐、烹饪完成、finishMeal；journal.js:115-120 validLog 无 selfCooked/manualMealName。当前是安排菜谱，不是快捷补记；没有手工描述、冲突、编辑、删除撤销、状态合并和失败保留表单，P1。

**生活状态：**life/index.js:188-195 进入状态表单，wxml:95-105 评分和短记，life.js:50-66 保存/删除，161-175 回顾周月均值；commit 失败保留原数据和表单，但无状态 undo。需要与快捷餐一事务合并，删除撤销和短记上限是 P1/P2。

**备份/照片：**transfer.js:363-403 仅 Journal v1–v3 + personal recipes/drafts；data-tools/index.wxml:13-21 明确照片不在导出。需新本机餐次照片索引和 v4 media manifest；缺图只标不可用。DevTools、隐私/相册权限、沙盒空间和真机待验。

## 4. V0.1 其他行为核对

| 行为 | HarmonyOS | Android | Web | 小程序 |
|---|---|---|---|---|
| 家中已有食材直接开始 | Main.ets:403-414、1347-1352 已有确认；Index.ets:316-346 保留未买状态 | startCooking 要求全部买齐，缺口 P2 | main.ts:3260-3279 仅买齐可开做，缺口 P2 | cooking.js:62-88 要求全买，缺口 P2 |
| 公共菜谱 2.0.1 | rawfile/recipes.offline.json:2 | assets/recipes.offline.json:2 | src/data/recipes.offline.json:2 | pages/recipes/catalog-data.js:2；catalog.js:179 错误文案仍写 2.0.0 |
| 离线公共菜谱 | rawfile+刷新 | assets+cache | offline JSON+fallback | bundled catalog+cache |
| 今日/历史/统计 | 补记已显示且排除 cookedMeals | 当前只有自炊 | 当前只有 cookedMeals | 当前只有完成烹饪日志 |

四端需统一“家中已有”：明确确认后开始，未买项目仍是未买，不伪造成已购；内容包已实际为 2.0.1，不重新派同步内容任务，只修小程序过时提示并做定向检查。

## 5. 差异与遗留（P0–P3）

### P0

本次未发现已被源码证明的数据丢失、安全或核心流程阻断 P0。此结论不等于设备异常空间/权限验证通过。

### P1

1. Android、Web、小程序没有快捷补记入口和非自炊餐食字段，影响非自炊/外食/补录主路径。依据：AppScreens.kt:460-473；web/index.html:231-240、main.ts:2781-2850；miniprogram/pages/today/index.js:229-246、utils/journal.js:115-120。
2. 三端没有 selfCooked/manualMealName 等口径，不能把补记排除出自炊统计和连续天数。
3. 三端没有快捷餐与每日状态的一事务合并、失败保留和同餐次编辑保护。
4. HarmonyOS 快捷餐删除没有 8 秒 undo；其他端尚无该入口。删除撤销应统一为 P1 要求。
5. 三端没有餐次照片 v4 媒体包；现有账号菜谱照片流程不等价。
6. 新字段必须兼容 Android v1–v4、Web v1–v4、小程序 v1–v3、HarmonyOS v1–v3，不能因缺字段拒绝旧包。

### P2

1. HarmonyOS 状态 note 无长度校验；Web 允许 10000 字；四端短记上限未冻结。
2. Android/Web/小程序缺“家中已有直接开始”，当前要求全买。
3. Web/小程序状态删除无 undo，四端设置页未统一完整备份与 life-v1 的边界文案。
4. 小程序 catalog.js:179 仍写 2.0.0 错误文案。
5. 照片权限、取消、清理、空间不足、损坏、缺图恢复尚未设备验收。

### P3

四端补记/自炊标签、短记提示、照片不可用状态和读屏文案需沿用批准的 V4.1 基线；小屏、大字号、读屏和离线文案做定向打磨。

## 6. 开发切片与任务规格

每片唯一 owner、只写对应目录；不得改 Backend、shared、其他端、设计稿、主计划。Item 87、Android 三项恢复预览 dirty、Web 既有 dirty 都必须保留。

### HM-NEXT-01 HarmonyOS 剩余体验

- 优先级/owner/目录：P1 快捷餐删除撤销；HM-LIFE-01；仅 app/。
- 用户结果：Item 87 主链路保持，快捷餐删除后 8 秒可撤销。
- 不做：不重做快捷补记、不改 v4 manifest、不改 life-v1、不重派 Item 87。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：今日/历史打开已有快捷记录 → 确认删除 → 显示删除条和撤销并恢复同一记录/照片引用 → snapshot 冲突或写入失败时保留当前表单和旧 Journal，可重试。
- 流程：今日/历史打开快捷记录→确认删除→删除条+撤销→恢复原 ID/照片引用；snapshot 冲突或写入失败→旧 Journal 不变并保留当前表单，可重试。
- 兼容：selfCooked:false/manualMealName、v1–v3、v4 缺图标记均保持。
- 文件：Today.ets、Cooking.ets、必要时 LifeService.ets/已有测试；先读 diff。
- 验收：node --test app/scripts/today-quick-meal-regression.test.cjs app/scripts/journal-backup-regression.test.cjs；hvigor Hypium/HAP；真机照片权限、小屏、读屏、七日待完成。
- 外部依赖：DevEco/SDK/签名/设备；不需账号服务。

### AND-NEXT-01 Android 快捷补记与状态合并

- P1；AND-LIFE-01；仅 android/。
- 结果：今日早餐/午餐/晚餐、一行描述、非自炊、冲突提示、稳定编辑、今日/历史标签、自炊统计排除、状态同屏合并、失败重试。
- 不做：不改账号/菜谱接口/Backend/life-v1；不重派恢复预览；不覆盖 BackupRestorePreview.kt、SettingsScreen.kt、BackupRestoreCheck.kt dirty。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：今日快捷入口 → 选择餐次并填写描述/状态 → 同事务写入并显示“补记/非自炊” → 同餐次冲突或写入失败时不写旧数据、保留输入并提供历史或重试。
- 流程：今日入口→餐次/描述/状态→同事务写入→标签/回顾；冲突→留表单查看历史；失败→原数据不变输入可重试。
- 兼容：LifeData.CookedMeal 或等价模型加 stable ID、slot、selfCooked、manualMealName、可选 photo reference；旧 JSON 缺字段按旧自炊读取；v1–v4 保留。
- 文件：LifeData.kt、PlannerModels.kt、PlannerForms.kt、MealsViewModel.kt、AppScreens.kt、HealthScreens.kt 及 Android JVM checks；与三项恢复预览只做最小接线。
- 验收：gradlew.bat assembleDebug、compileDebugUnitTestKotlin、JVM checks；同餐冲突/编辑 ID/统计排除/状态失败模拟；设备、照片权限、窄屏、TalkBack、七日待完成。
- 依赖：JDK17、SDK35、签名、设备；无需账号/后端。

### AND-NEXT-02 Android 餐次照片和本端媒体备份

- P2（若写入影响保留则 P1）；AND-MEDIA-01；仅 android/，在 AND-NEXT-01 后。
- 流程：餐次表单选图→私有目录和预览→保存；取消/权限/空间失败→表单和旧图保留；v4 恢复→校验 manifest→预览→确认，缺图只标不可用。
- 不做：不上传餐次照片，不复用账号个人菜谱照片，不改 life-v1。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：餐次表单选择/替换/移除照片 → 写入私有目录并更新引用 → 表单和恢复预览显示可用附件 → 取消、权限、空间或哈希失败时保留餐次/旧图，可无照片保存或重试。
- 数据/备份兼容：Android 自有 v1–v4 备份继续可读；旧包缺 media 时保留餐次和状态；JSON-only 不带媒体；v4 缺图写不可用标记；完整备份只承诺 Android 本端恢复。
- 文件：PhotoTransfer.kt 可复用但不得改账号语义；新增本机 MealPhoto/媒体 backup 和 Settings 接线；保留三项恢复 dirty。
- 验收：JVM 文件/manifest/哈希/缺图模拟和 Gradle；真实相册/权限/替换/清理/缺图/窄屏/TalkBack 待完成。

### WEB-NEXT-01 Web 快捷补记与状态合并

- P1；WEB-LIFE-01；仅 web/。
- 结果：今日快捷入口、三餐/描述/非自炊、编辑/删除/undo、状态合并、失败重试；补记有标签但排除自炊统计。
- 不做：不改账号云同步、不新增 API、不上传生活记录；不删除 index.html、main.ts 等 dirty。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：今日快捷按钮 → 填写餐次/描述/状态并提交 localStorage 事务 → 今日/历史显示补记标签、统计排除自炊 → 存储异常或冲突时恢复旧快照、保留表单并可重试。
- 流程：快捷按钮→localStorage 事务→标签/状态；冲突→历史；存储异常→旧快照恢复、表单保留。
- 兼容：CookedMeal 加 selfCooked/manual/slot/photo reference；parseLocalData 读 v1–v4 缺字段；Web v4 JSON-only 不含照片；life-v1 只 states。
- 文件：index.html、src/main.ts、src/local-data.ts、必要时 life-data.ts/life-ui.ts 和 tests；先保留 catalog-notice/recipes/catalog tests dirty。
- 验收：npm test、npx tsc --noEmit -p tsconfig.json、npm run build；node:test + 360/390/420 深浅浏览器待完成；不需账号/Backend。

### WEB-NEXT-02 Web 餐次照片和媒体备份

- P2；WEB-MEDIA-01；仅 web/，在 WEB-NEXT-01 后。
- 流程：文件选择→稳定 photoId 和本机媒体存储→预览；取消/读取/容量失败→草稿和旧图保留；恢复→manifest/哈希→缺图标记且 Journal 保留。
- 不做：不上传、不增加 Backend、不把 Blob URL 作为持久化格式。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：补记/自炊表单选择照片 → 生成稳定 photoId 并存本机媒体 → 预览和备份摘要显示可用附件 → 文件读取、容量、恢复校验失败时保留草稿/旧 Journal，缺图只标不可用。
- 数据/备份兼容：Web v1–v4 旧备份继续可读；JSON-only 不含媒体；新增 v4 manifest 只用于 Web 本端恢复；life-v1 不带照片。
- 文件：local-data.ts、新媒体模块、main.ts/index.html 接线和 tests；保留现有 dirty。
- 验收：node:test、tsc、Vite build、浏览器文件 API；真实文件权限/大图/清理/缺图待完成。

### MP-NEXT-01 小程序快捷补记与状态合并

- P1；MP-LIFE-01；仅 miniprogram/。
- 结果：今日轻量补记、三餐/描述/非自炊、编辑/删除/undo、状态同事务、历史/统计排除自炊。
- 不做：不改账号网络、不上传、不改 life-v1；不把选菜页改称补记。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：今日餐次按钮 → 进入独立补记页填写餐次/描述/状态 → Journal v3 可选字段写入并显示“补记” → 冲突或沙盒写失败时保留表单和旧 Journal，可从历史重试。
- 流程：今日入口→补记页→Journal v3 可选字段→“补记”标签；冲突→历史；失败→表单和旧 Journal 保留；删除→确认+8 秒 undo。
- 文件：utils/journal.js、cooking.js、today.js、新/接线补记页、trends.js、tests。
- 数据/备份兼容：Journal v3 新字段全部可选；旧 Journal v1–v3 缺字段按历史自炊读取；完整备份旧格式继续可读；life-v1 只迁移 states，不加入餐食字段或照片。
- 验收：node tests/run.js、node scripts/check.js；补充冲突/编辑/统计/状态/失败/undo；DevTools/真机、相册权限、小屏、读屏、七日待完成。

### MP-NEXT-02 小程序照片和 v4 媒体备份

- P2；MP-MEDIA-01；仅 miniprogram/，在 MP-NEXT-01 后。
- 流程：补记/自炊选图→USER_DATA_PATH→photo reference；取消/隐私/沙盒失败→保留表单旧图；v4 恢复→预览媒体可用性→缺图标记、餐次/状态保留。
- 不做：不把个人菜谱照片当餐次照片，不上传，不改 life-v1。
- 触发 → 操作/跳转 → 成功反馈 → 失败恢复：补记/自炊完成页选图 → 写 USER_DATA_PATH 并更新 photo reference → 预览、备份和恢复摘要显示附件状态 → 隐私拒绝、沙盒空间、损坏或缺图时保留餐次/状态并允许重新选择。
- 数据/备份兼容：小程序 Journal v1–v3 旧包继续读；新增 v4 media 只扩展本端完整备份；旧备份无照片时不拒绝恢复；life-v1 仍只迁移状态等生活类别。
- 文件：utils/transfer.js、journal.js、新媒体 helper、pages/data-tools 和餐次页面、tests。
- 验收：Node/check.js、wx 文件系统模拟、DevTools/真机/相册隐私/空间待完成。

## 7. 并行、顺序和派工

### 必须先冻结

1. 字段：id/day/slot/recipeIds/manualMealName/selfCooked/photoId/photoMime/photoUnavailable；缺 selfCooked 的旧记录按历史自炊，补记明确写 false。
2. 状态：快捷表单未填写字段保留旧值；状态专页负责清空/删除；每日一条。
3. 删除：建议统一“确认后 8 秒 undo”，撤销要求 snapshot 未被其他入口改；照片无其他引用才清理。
4. 媒体：每端自有完整备份版本和 manifest；JSON-only 不带照片；缺图不阻塞 Journal；四端完整备份不互读。
5. 家中已有：确认后只跳过全买限制，bought 不增加，未买继续未买。

### 可并行

Android、Web、小程序快捷补记可并行；HarmonyOS 只补已发现的缺口，也可并行。各端 Node/JVM/ArkTS 检查独立运行。内容包已实际为 2.0.1，不派同步内容任务，只修小程序过时文案。

### 必须顺序

先冻结字段/统计/undo/媒体边界；每端先完成 quick+state，再做该端 media；同端模型、存储、UI、备份、测试由一个 owner 连续交付；life-v1 不变。端内自动化通过后再做四端对账和必要设备矩阵；无源码变化不重跑历史全量矩阵。

建议顺序：AND-NEXT-01、WEB-NEXT-01、MP-NEXT-01 并行，HM-NEXT-01 同期执行；中控核对三餐/自炊+补记冲突/仅补记日/状态空值/旧备份；再并行 AND/WEB/MP media；最后做四端集成和设备/权限/DevTools/真机/七日体验。

Worker 规格：Android 只写 android/并保留三项恢复 dirty；Web 只写 web/并保留 index/main/catalog dirty；小程序只写 miniprogram/并跑 tests/run.js/check.js；HarmonyOS 只写 app/且不重做 Item 87；媒体 Worker 必须在同端 quick slice 后接续，禁止改 shared/life-v1。

## 8. 立即授权且独立可派工切片

本卡不启动 Worker，以下已可由总控直接派发：

| 端/owner | 切片 | 文件范围 | 验证 |
|---|---|---|---|
| Android AND-LIFE-01 | 快捷补记/状态合并 | 仅 android/；保留三项恢复预览 dirty | gradlew.bat assembleDebug、compileDebugUnitTestKotlin、JVM checks |
| Web WEB-LIFE-01 | 快捷补记/状态合并 | 仅 web/；保留既有 index/main/catalog dirty | npm test、tsc、npm run build |
| 小程序 MP-LIFE-01 | 快捷补记/状态合并 | 仅 miniprogram/ | node tests/run.js、node scripts/check.js |
| HarmonyOS HM-LIFE-01 | 快捷餐删除 undo | 仅 app/；不重做 Item 87 | Node quick/backup 回归、hvigor Hypium/HAP |
| Android AND-MEDIA-01 | 本机照片/v4 media | 仅 android/，quick 后 | Gradle/JVM + 模拟媒体测试 |
| Web WEB-MEDIA-01 | 本机照片/v4 media | 仅 web/，quick 后 | npm test/tsc/build + 浏览器文件 API |
| 小程序 MP-MEDIA-01 | 本机照片/v4 media | 仅 miniprogram/，quick 后 | tests/run.js/check.js + DevTools/真机 |

不覆盖：Item 87 主实现；Android BackupRestorePreview.kt、SettingsScreen.kt、BackupRestoreCheck.kt；Web index.html、src/catalog-notice.ts、src/main.ts、src/recipes.ts、catalog tests 的既有 dirty；design/v4/推进计划.md、qa/README.md、shared/life-v1 schema、Backend API 和账号云同步。

## 9. 需业主决定/外部阻塞

主范围已批准，以上切片可直接派发；本卡只保留有实际用户价值的切片。8 秒快捷删除撤销作为默认建议，可直接实现。统一 1000 字不属于已授权切片，本卡不派工，也不新增预防性校验；现有各端短记长度差异仅作为审计观察，后续如需统一再由业主单独决定。

若要求四端完整备份互读，必须另行批准共享媒体契约；当前只承诺同端完整恢复 + life-v1 跨端生活迁移。

外部阻塞：HarmonyOS DevEco/SDK/签名/设备/照片权限/小屏读屏/七日；Android JDK17/SDK35/设备/相册/TalkBack/旧备份；Web 真实浏览器文件 API、移动视口和存储容量；小程序 AppID、DevTools、隐私/相册授权、沙盒空间、真机和后台恢复。快捷本机闭环不需要账号服务或 Backend。

## 10. 明确不做

不增加账号云同步；不上传生活记录；不新增服务端接口或账号依赖；不增加无真实价值的预防功能；不重做批准设计方向；不重跑无变化的全量设备验收；不重派 Item 87 或 Android 恢复预览修复；不修改 life-v1、Backend CONTRACT、主计划或 QA 索引。发现必须改变共享契约时，停在阻塞并由业主决定。

## 11. 本轮审计证据与命令结果

实际执行的只读命令/检查：

- git status --short、git rev-parse HEAD、git rev-parse --show-toplevel：确认 main、HEAD 195a225... 和 dirty/untracked 文件。
- rg --files、rg -n、Get-Content：读取 README、产品计划、V4.1 推进计划、四端源码/测试、shared/transfer/life-v1.schema.json、Backend CONTRACT（存在时）和 build/package 配置；函数级依据已写入本卡。
- orca worktree ps --since 7d：yewuchen 只有 main 工作区；没有活动 Android 写手；最近完成会话报告第 7 项恢复预览修复和 JVM 回归。
- node --test app/scripts/today-quick-meal-regression.test.cjs app/scripts/journal-backup-regression.test.cjs：10/10 通过，覆盖 HarmonyOS 快捷字段/冲突/编辑/照片引用和 v4/缺图/旧格式函数；不是 HAP 或设备验证。
- cd web; npx tsx --test tests/life-data.test.ts tests/life-transfer.test.ts tests/local-data.test.ts：24/24 通过，覆盖状态/迁移/旧备份/本机健康和自炊餐记录函数；不是浏览器或真实服务验证。
- cd miniprogram; node tests/run.js：26/26 通过；node scripts/check.js：app.json、18 个页面资源、JavaScript 语法、WXML 绑定、无网络调用检查全部通过；不是 DevTools/真机验证。
- 未执行 Android Gradle、HarmonyOS HAP/Hypium、Web Vite build、浏览器矩阵、微信 DevTools 或真实设备操作；这些列为端 Worker/设备验收的“待完成”，没有把源码静态存在或历史报告写成当前设备通过。

本文件之外没有修改源码、测试、设计、共享契约、主计划或 QA 索引；没有提交、推送、reset、revert 或清理工作区。
