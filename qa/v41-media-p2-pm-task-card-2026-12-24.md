# V4.1 媒体 P2 PM 任务卡：Android / Web / 微信小程序餐次照片与本端媒体备份

日期：2026-12-24（本地）
仓库：F:/AI/hmDevCode/yewuchen
范围：Android（android/）、Web（web/）、微信小程序（miniprogram/）。HarmonyOS 已在 Item 87 完成 v4 照片媒体备份，本轮不重复派工。

本卡由总控（产品经理组新会话）核对当前 worktree/status 后编写；本文件是本轮唯一新增文档，三端实现由并行 Worker 按本卡白名单完成。

## 1. 基线与前置核对（2026-12-24 22:20 本地，UTC+8）

### 1.1 四端 P1 已验收

- Item 91 已关闭；四端 P1（轻松记一餐 + 每日状态合并）自动化/构建验收通过：
  - Android：16 个 JVM 入口 318 项（QuickMeal 26 等），compileDebugUnitTestKotlin 与 assembleDebug 退出码 0（使用 android/.gradle/v41-build-home/sdk35-validation 隔离 SDK + init script）。
  - Web：npm test 67/67、npx tsc --noEmit -p tsconfig.json、npm run build 退出码 0。
  - 小程序：tests/run.js 32/32、scripts/check.js、tests/integration.test.js 8/8 退出码 0。
  - HarmonyOS：Node 21/21、Hypium 36/36、HAP 构建通过（不在本轮范围）。

### 1.2 上轮媒体 Worker 状态（本轮不接续旧 dispatch，重新并行派发）

- WEB-NEXT-02 尝试 ctx_0b5c64d5acd2：state=succeeded、liveness=exited，报告明确“未开始 WEB-NEXT-02”，未留下媒体改动。
- MP-NEXT-02 尝试 ctx_3c943d5e8038：state=stopped、liveness=exited，报告明确“没有新增照片或媒体备份改动”。
- Android AND-MEDIA 上轮未派出；无其他在跑或待续的 yewuchen Worker（orca orchestration worker-list 中近期 yewuchen dispatch 均 liveness=exited、terminalState=released），无待投递的媒体任务 mail。
- 后续如再出现同端 stop/error/queued mail：先核对当前状态与工作树半成品，只接续/重启该端一次；绝不并发两个 Worker 写同一端目录。

### 1.3 工作树现状（HEAD 195a22577acb60245676f0594fea71c7414a8956，branch main）

git status --short 共 53 条：全部是 P1 已完成改动、更早的既有 dirty，以及 P1 PM 卡 qa/v41-next-four-end-pm-task-card-2026-12-24.md；没有 Android/Web/小程序 的 P2 媒体文件。

| 端 | 必须保留的既有改动（不得清理、回退、覆盖） |
|---|---|
| Android | M：AppScreens.kt、HealthScreens.kt、LifeData.kt、MealReview.kt、MealsViewModel.kt、PlannerForms.kt、PlannerTransactions.kt、RecipeDiscovery.kt、TodayShoppingScreens.kt；既有恢复预览 dirty：BackupRestorePreview.kt、SettingsScreen.kt、test/BackupRestoreCheck.kt；??：QuickMeal.kt、QuickMealForms.kt、test/QuickMealCheck.kt |
| Web | P1：M index.html、src/local-data.ts、src/main.ts、src/v41.css；?? tests/quick-meal.test.ts。既有 dirty：M src/catalog-notice.ts、src/recipes.ts、tests/catalog-notice.test.ts；?? tests/catalog-live.test.ts |
| 小程序 | P1：M app.json、pages/history/index.js、pages/history/index.wxml、pages/stats/index.js、pages/today/index.js、pages/today/index.wxml、pages/today/index.wxss、tests/run.js、utils/catalog.js、utils/cooking.js、utils/journal.js、utils/today.js；?? pages/quick-meal/、tests/quick-meal.test.js |
| HarmonyOS（不派工） | app/ 下 Item 87 + HM-NEXT-01 的全部 dirty 与未跟踪文件保留 |

并发提示：orca worktree ps 显示 yewuchen main 上有一条非 Worker 的业主侧会话（bbb0c530…）在跑 Web 冒烟（npm run dev --host 127.0.0.1，5173 在听）。它不是本轮 Worker，不要停止或干预它；本轮 Worker 只按下方白名单写文件。

## 2. 已批准边界（不得扩张）

1. 照片可选。拒绝授权、取消选择、读取/写入失败、缺图、附件损坏，均不得阻止无照片记餐与 DailyState 保存；保留表单与旧照片，并给出重试/重新选择反馈。
2. 每端完整备份只承诺本端读取恢复；不承诺四端媒体备份互读，不做跨端完整备份。
3. 兼容旧版本端备份：Android v1–v4、Web v1–v4、小程序 v1–v3 继续可读；旧包无媒体字段时，餐次与 DailyState 照常恢复，补记标记按既有规则。
4. 普通 JSON-only 导出保持纯 JSON 且明确标注“不含照片”，UI 文案与实际一致。
5. 恢复媒体缺失或校验失败：保留餐次与 DailyState，附件标记不可用（photoUnavailable），给出重试/重新导出含照片备份的反馈；不得整包失败、不得清空资料。
6. 不改 Backend、shared/life-v1、账号云同步/上传、账号个人菜谱照片语义（PhotoTransfer / MediaActions / photos.ts / personal-recipes / recipe-edit 等）。
7. 不新增未批准的产品规则（如压缩质量、照片数量上限、保留期限、自动清理策略、统一短记上限）。若实现中确实出现必须由业主决定的产品取舍：停下并在 worker_done 中列为待提审，不擅自决定。
8. 不提交、不推送、不 reset、不清理工作区；不改 qa/README.md、design/、shared/、Backend、其他端目录、主计划。

## 3. 冻结的数据与格式口径（沿用 P1 卡，四端一致）

- 餐食字段沿用 P1 冻结：id/day/slot/recipeIds/manualMealName/selfCooked/photoId/photoMime/photoUnavailable（后三项为 P2 新增的可选字段）。
- 旧记录缺 selfCooked 按历史自炊读取；缺照片字段即无照片。
- photoId 为端内稳定 ID（端内规则可自定，但不得是 Blob URL、临时路径或含路径分隔符）；photoMime 与 photoId 成对出现；允许 MIME：image/jpeg、image/png、image/webp。
- photoUnavailable 仅在恢复校验失败/缺图时置 true；之后重新选图或重试成功时清除。
- 媒体字节存本端私有持久存储：Android filesDir、Web 本机持久化存储（如 IndexedDB，不可用 Blob URL 持久化）、小程序 USER_DATA_PATH。
- 含照片完整备份的 manifest 记录每个 photoId 的 mime、字节数、SHA-256、关联 recordIds，并携带可校验的字节（base64 或本端等价载体）；恢复时逐个校验，同一 photoId 被多餐引用只存一份。
- 版本约定（按本端现有递增规则）：Android 完整备份 v5（含 media manifest），Web 完整备份 v5，小程序完整备份 v4；旧版本保持可读；普通 JSON-only 导出保持现格式（Android v3/v4、Web v4、小程序 v3）且不含照片。
- 恢复预览显示媒体清单/可用性；缺失或损坏的附件在预览与恢复完成结果中都提示“附件不可用”，并引导重试或重新导出含照片备份。
- 餐次删除的 8 秒撤销语义（P1）保持：照片仅在无其他引用且撤销期结束/离开后清理；撤销恢复同一 photoId 引用。

## 4. 三端并行切片

### AND-MEDIA-01 — Android 餐次照片与本端媒体备份（P2，仅 android/）

用户结果：今日/历史快捷补记与自炊完成表单可选一张本机照片（选择/替换/移除/预览），保存后可见；设置页提供“完整备份（含照片）”与“仅数据备份（不含照片）”，恢复预览展示附件可用性，缺图/校验失败仅标不可用并保留餐次与 DailyState。

触发 → 操作 → 反馈 → 失败恢复：餐次表单选图 → 写入应用私有目录并更新引用 → 表单与记录显示附件可用 → 取消/权限/空间/哈希失败时保留表单与旧图，可无照片保存或重试。

写入白名单（只允许这些路径）：
- 修改：
  - android/app/src/main/java/com/yirenshi/meals/LifeData.kt（CookedMeal 增加可选 photoId/photoMime/photoUnavailable，旧数据默认无照片）
  - android/app/src/main/java/com/yirenshi/meals/HealthStorage.kt（v5 含 media manifest 编解码；v1–v4 原逻辑保持）
  - android/app/src/main/java/com/yirenshi/meals/HealthJournal.kt（仅在需要扩展序列化/模型时最小改动）
  - android/app/src/main/java/com/yirenshi/meals/QuickMeal.kt、QuickMealForms.kt（快捷补记选图/替换/移除/预览/失败保留）
  - android/app/src/main/java/com/yirenshi/meals/MealFlowScreens.kt、MealReview.kt（自炊完成表单照片）
  - android/app/src/main/java/com/yirenshi/meals/MealsViewModel.kt（事务、导出/恢复流）
  - android/app/src/main/java/com/yirenshi/meals/AppScreens.kt、HealthScreens.kt、TodayShoppingScreens.kt（今日/历史附件展示与入口接线，仅在需要时）
  - android/app/src/main/java/com/yirenshi/meals/BackupRestorePreview.kt、SettingsScreen.kt（只做最小接线；这两处及 BackupRestoreCheck.kt 的既有恢复预览修复 diff 必须原样保留，不得回退）
  - android/app/src/test/java/com/yirenshi/meals/QuickMealCheck.kt、BackupRestoreCheck.kt（只追加断言，不改已有断言）
- 新增：
  - android/app/src/main/java/com/yirenshi/meals/MealPhoto.kt（私有目录存储、MIME/大小/SHA-256、引用清理）
  - android/app/src/main/java/com/yirenshi/meals/MealMediaBackup.kt（v5 envelope+manifest、恢复 staging、缺图标记）
  - android/app/src/test/java/com/yirenshi/meals/MealPhotoCheck.kt、MealMediaBackupCheck.kt（JVM check 入口）

只读/禁止：LifeTransfer.kt、TransferSnapshot.kt、TransferSettings.kt、PhotoTransfer.kt、MediaActions.kt、PrivateRecipeRepository.kt、RecipeDiscovery.kt、PlannerForms.kt、PlannerTransactions.kt、PlannerModels.kt、RecipeDomain.kt、账号/网络/提醒相关文件；不改 gradle 构建文件与依赖；android/local.properties 若临时改过必须恢复原值。

验收（全部实跑并回报）：
- ANDROID_HOME/SDK35 下：
  - android/gradlew.bat -p android -I android/.gradle/v41-build-home/sdk35-validation.init.gradle :app:compileDebugUnitTestKotlin --no-daemon --offline → 退出码 0
  - 同参数 :app:assembleDebug --no-daemon --offline → 退出码 0（改了产品源码必须重跑；给 APK 路径与 SHA-256）
  - 既有全部 JVM main check 入口 + 新增入口 → 退出码 0（沿用 P1 的隔离 SDK classpath 跑法，可参考 android/.gradle/v41-build-home/sdk35-validation/jvm-final 最近输出；必须包含 QuickMeal 原断言与 BackupRestore 原断言）
- 新增自动化覆盖（JVM，使用真实 JPEG/PNG 字节而非空 mock）：
  a) 真图选取 → 存私有目录 → 引用写入餐次 → 重新读取字节与 SHA-256 一致；
  b) 取消/权限拒绝/读取失败/写入失败 → 表单与旧照片保留，可无照片保存，餐次与 DailyState 不变；
  c) 替换/移除照片；删除餐次后在无引用且撤销期结束后清理文件；
  d) v5 导出 → 恢复往返：照片字节、mime、sha256、photoId、餐次、DailyState 全部恢复；
  e) v1–v4 旧备份解析/恢复行为不变（旧包无 media 正常恢复）；
  f) 媒体缺失/哈希不匹配/损坏 → 恢复仍成功，餐次与 DailyState 保留，photoUnavailable=true，并包含重试/重新导出提示；
  g) JSON-only 导出不含照片字节且 UI 明示；
  h) 补记排除自炊统计的既有口径不变。
- 保持未测标注：真实相册/Photo Picker 权限、真机存储空间、窄屏、TalkBack、七日体验未测。

### WEB-MEDIA-01 — Web 餐次照片与本端媒体备份（P2，仅 web/）

用户结果：Web 快捷补记与烹饪完成表单可选一张本机照片（选择/替换/移除/预览），照片持久化在本机；备份区提供“完整备份（含照片）”与“仅数据备份（不含照片）”，恢复预览显示附件可用性，缺图/校验失败仅标不可用并保留餐次、DailyState。

触发 → 操作 → 反馈 → 失败恢复：表单选图 → 生成稳定 photoId 并写入本机持久存储 → 预览可用 → 取消/读取失败/容量失败时保留草稿与旧图，可无照片保存或重试。

写入白名单（只允许这些路径）：
- 修改：
  - web/src/local-data.ts（CookedMeal 照片字段；完整备份 v5 含 media manifest；v1–v4 兼容；JSON-only 不含照片）
  - web/src/main.ts（表单选图/预览/移除、失败提示、备份/恢复 UI 接线、缺图反馈）
  - web/index.html（照片输入/预览/移除控件、备份说明与“JSON-only 不含照片”标注）
  - web/src/v41.css（附件预览/不可用状态样式）
  - web/tests/local-data.test.ts、web/tests/quick-meal.test.ts（只追加断言）
- 新增：
  - web/src/meal-media.ts（photoId、MIME、SHA-256、本机持久化存储适配、manifest 编解码/校验）
  - web/tests/meal-media.test.ts；可选 web/tests/meal-media.browser.mjs

只读/禁止：web/src/catalog-notice.ts、web/src/recipes.ts、web/tests/catalog-notice.test.ts、web/tests/catalog-live.test.ts（既有 dirty 原样保留）；web/src/photos.ts（账号个人菜谱照片）；web/src/life-data.ts、life-ui.ts（DailyState 规则不改）；package.json / package-lock.json（不新增依赖）；API/账号文件。

验收（全部实跑并回报）：
- web/ 下：npm test → 退出码 0（含新增 node:test）；npx tsc --noEmit -p tsconfig.json → 退出码 0；npm run build → 退出码 0；git diff --check -- web 通过。
- 新增自动化覆盖（node:test；存储适配可注入，但必须用真实 JPEG/PNG 字节）：
  a) 真图选取 → 生成 photoId 并持久化 → 重新读取可用；持久化值不得是 blob: URL；
  b) 取消/读取失败（模拟 FileReader 错误或坏 File）/存储写入失败 → 表单与旧图保留，可无照片保存，DailyState 不变；
  c) 替换/移除照片；删除餐次后在无引用且撤销期结束后清理；
  d) v5 完整备份导出 → 恢复往返：照片字节、mime、sha256、餐次、DailyState 全量恢复；
  e) v1–v4 旧备份（无 media）解析/恢复行为不变；
  f) 媒体缺失/哈希不匹配/损坏 → 恢复成功但 photoUnavailable=true，餐次与 DailyState 保留，并提示重试/重新导出；
  g) JSON-only 备份文本不含照片字节且 UI 明示不含照片；
  h) 补记排除自炊统计口径不变。
- 保持未测标注：真实浏览器 File API/IndexedDB、真实文件权限、大图、360/390/420 视口、清理与七日体验未测；环境缺 playwright 时不得伪造浏览器结果。
- 若采用 IndexedDB 等异步存储：写入失败必须回滚旧状态并保留表单，不得出现引用已写而照片未落盘的半成功状态。

### MP-MEDIA-01 — 小程序餐次照片与本端媒体备份（P2，仅 miniprogram/）

用户结果：快捷补记页与自炊完成页可选一张照片（选择/替换/移除/预览），文件写入 USER_DATA_PATH；数据工具页提供“完整备份（含照片）”与“仅数据备份（不含照片）”，恢复预览显示附件可用性；缺图/校验失败仅标不可用并保留 Journal 餐次与 DailyState。

触发 → 操作 → 反馈 → 失败恢复：补记/完成页选图 → 写 USER_DATA_PATH 并写 photoId 引用 → 预览可用 → 取消/隐私拒绝/沙盒失败时保留表单与旧图，可无照片保存或重试。

写入白名单（只允许这些路径）：
- 修改：
  - miniprogram/utils/journal.js（餐次可选 photoId/photoMime/photoUnavailable 校验；本地 Journal v3 兼容）
  - miniprogram/utils/storage.js（如本地存储需要媒体索引/清理）
  - miniprogram/utils/transfer.js（完整备份 v4 含媒体 manifest；兼容 v1–v3；仅数据备份不含照片）
  - miniprogram/utils/cooking.js（保存餐次/完成烹饪带照片引用与引用清理）
  - miniprogram/utils/today.js（如需附件展示或状态派生）
  - miniprogram/pages/quick-meal/index.js、index.wxml、index.wxss、index.json（选图/预览/移除/失败保留）
  - miniprogram/pages/done/index.js、index.wxml、index.wxss（自炊完成表单选图/预览/移除/失败保留）
  - miniprogram/pages/data-tools/index.js、index.wxml、index.wxss（完整备份含照片、仅数据备份、恢复预览与缺图反馈）
  - miniprogram/pages/today/index.*、miniprogram/pages/history/index.*（附件缩略/不可用提示，按需）
  - miniprogram/tests/run.js、tests/quick-meal.test.js、tests/transfer.test.js（注册/追加断言，不改已有断言）
  - miniprogram/app.json（仅当确需注册新页面时）
- 新增：
  - miniprogram/utils/meal-media.js（USER_DATA_PATH 文件存储、MIME/大小/SHA-256、引用清理、manifest）
  - miniprogram/tests/meal-media.test.js
  - 可选 miniprogram/pages/meal-photo/*（仅当需要独立预览页）

只读/禁止：miniprogram/utils/personal-recipes.js、pages/recipe-edit/*（个人菜谱照片语义）；miniprogram/utils/life.js（DailyState 规则）；utils/account.js 与账号/网络相关；utils/catalog.js（P1 文案保持）；不改工程/项目配置文件（除非无行为影响，优先不改）。

验收（全部实跑并回报）：
- 仓库根或 miniprogram/ 下：node miniprogram/tests/run.js → 退出码 0（含新增）；node miniprogram/scripts/check.js → 退出码 0；node miniprogram/tests/integration.test.js → 退出码 0；git diff --check -- miniprogram 通过。
- 新增自动化覆盖（Node + wx 文件系统/chooseMedia 模拟，真实 JPEG/PNG 字节）：
  a) 选图成功 → 写 USER_DATA_PATH → 保存餐次 → 重新读取字节一致；
  b) 取消/隐私拒绝/chooseMedia 不可用/沙盒写失败 → 表单与旧图保留，可无照片保存，Journal 与 DailyState 不变；
  c) 替换/移除照片；删除餐次后在无引用且撤销期结束后清理；
  d) 完整备份 v4 导出 → 恢复往返：照片字节、mime、sha256、餐次、DailyState 全量恢复；
  e) v1–v3 旧备份（无照片）解析/恢复行为不变；
  f) 媒体缺失/哈希不匹配/损坏 → 恢复成功但 photoUnavailable=true，餐次与 DailyState 保留，并提示重试/重新导出；
  g) 仅数据备份不含照片字节且 UI 明示；
  h) 补记排除自炊统计口径不变。
- 保持未测标注：微信 DevTools 编译、真机、相册/隐私授权、沙盒空间、小屏、读屏、七日体验未测。

## 5. 并行、集成与回报

- 三端并行，各自只写自己的端目录与白名单；共享目录（qa/、shared/、Backend/、design/ 等）只读。
- Worker 回报必须包含：改动文件清单、实际执行的命令与退出码/计数、逐项验收（真图选取/取消/失败、媒体备份恢复、旧格式往返、缺损附件降级、状态保留）、明确未测项、是否有待提审的产品取舍。
- 三端完成后由总控核对 git status、diff 边界、P1 dirty 是否原样保留、报告证据与命令结果一致，再向中控回报。
- 任一端出现 stop/error/503：先核对当前状态与是否有半成品，只接续/重启该端一次；不得并发两个 Worker 写同一端。

## 6. 不在本轮

- HarmonyOS（已完成 v4）、Backend、shared/life-v1、账号云同步/上传、四端完整备份互读、统一短记上限。
- P2 里非媒体的其他项（Web/小程序状态删除 undo、“家中已有直接开始”等）不属本轮，不顺手改。

## 7. 交付状态补记（2026-12-25）

- Android、Web、微信小程序媒体 P2 与 Item 91 四端源码已提交并推送到 `main`，提交 `f597b19`。经业主批准，小程序内容另单独提交并推送至 `FLAME-1014/yewuchen-miniprogram`，提交 `d4400f2`。
- 微信小程序：`node tests/run.js` 54 项通过；`node scripts/check.js` 结构与 JS/WXML 扫描通过；`node tests/integration.test.js` 8 项通过。未做微信开发者工具编译、隐私授权、真机、小屏读屏或连续使用。
- Web：`npm test` 81 项通过，`npm run build` 中 TypeScript 检查和 Vite 生产构建通过。未做本机浏览器照片选择/恢复的新增浏览器专项，也未做移动设备体验。
- HarmonyOS：`node --test app/scripts/*.test.cjs` 53 项纯 ArkTS 回归通过；本轮未重跑 Hypium 或 HAP 构建，沿用既有 Item 87 对照，不声称本轮构建通过。
- Android：尝试运行 `android\gradlew.bat testDebugUnitTest`。Gradle 8.9 已可运行，但项目 `android/local.properties` 中的 SDK 路径不存在，任务在 Android SDK 定位阶段失败，未进入编译和单测。没有改动个人 SDK 配置。
- 所有设备媒体、权限与恢复场景仍未实测；媒体计划第 6 节继续封存，待 Android 构建环境可用并按候选版本对账后再开放。源码自动化结果不可替代设备验收。
