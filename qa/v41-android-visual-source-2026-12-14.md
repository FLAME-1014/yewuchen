# V41-AND-02-SOURCE：Android A–G 页面与评审稿静态映射

日期：2026-12-14。检查角色：独立视觉/源码 QA。检查对象为当前未提交工作树（HEAD `8569eccf0d44a10878c6592d4824ee987d573fb3`）和已批准 V4.1 `design/v4/quiet/`。

## 结论

已逐项登记 21 个 `AppPage` 路由（含设置首页与 8 个设置子页），并检查今日中的健康/计划/提醒入口、食谱详情、烹饪卡片、生活日历/表单等内嵌状态。共记录 8 项值得处理的静态差异：P1 2 项、P2 6 项；未发现 P0 或 P3。源码推断均为“静态待运行”，不是设备通过结论。

本轮没有运行 Gradle、模拟器或服务；未操作运行 QA 独占的 `emulator-5584`。没有 HTML 浏览器渲染或原生截图，因此截图对照全部待运行 QA 完成。A 批仅引用已有 [Android 构建与今日/采购证据](v41-android-build-2026-12-14.md) 中其 APK 和场景范围，不能据此推定 B–G 已运行通过。`AND-CATALOG-01 / P1` 保持已关闭，本报告未重开该项。

## 冻结视觉依据与文件映射

| 批次 | 本次读取的已批准设计文件 | Compose 入口 |
|---|---|---|
| A 今日/采购 | `review.html`、`today.html`、`shopping.html`、`ui.css`、`prototype.js`、`today-shopping.svg` | `TodayScreen`、`ShoppingScreen`、`MealActionBar`、`NavigationGlyph` |
| B 食谱/烹饪 | `recipe-review.html`、`recipes.html`、`cooking.html`、`meal-flow.css`、`meal-flow.js`、`recipe-data.js`、`recipe-cooking.svg` | `RecipesScreen`、`IngredientFilters`、`PublicDetail`、`KitchenPanel` |
| C 统计/健康记录 | `records-review.html`、`stats.html`、`records.html`、`records-flow.css`、`records-flow.js`、`stats-records.svg` | `HealthStats`、`HealthHistory`、`HealthDayScreen`、`HealthEntryEditor`、`HealthToday` |
| D 生活状态/计划 | `life-review.html`、`life.html`、`plans.html`、`life-flow.css`、`life-flow.js`、`life-plans.svg` | `PlannerStateEditor`、`SettingsPlansScreen`、`AgendaCalendar`、`PlannerDayRows`、`PlannerSeriesEditor`、`PlanRows` |
| E 设置/资料工具 | `settings-review.html`、`settings.html`、`data-tools.html`、`settings-flow.css`、`settings-flow.js`、`settings-data.js`、`settings-data.svg` | `SettingsRoot`、`ReminderSettings`、`DeviceHealthSettings`、`BackupSettingsScreen`、`TransferSettings`、设置子页 |
| F 欢迎/账号 | `auth-review.html`、`welcome.html`、`account.html`、`auth-flow.css`、`auth-flow.js`、`auth-pages.svg` | `WelcomeScreen`、`AuthScreen`、`AuthDoneScreen`、`AccountSettingsScreen` |
| G 个人菜谱 | `personal-recipes-review.html`、`personal-recipes.html`、`personal-recipes-flow.css`、`personal-recipes-flow.js`、`personal-recipes-data.js`、`personal-recipes.svg` | `PrivateRecipeListScreen`、`PrivateRecipeDetailScreen`、`ImportReviewScreen`、`RecipeEditorScreen`、`RecipePhotoScreen` |

根目录正式依据明确指向 `design/v4/quiet/`（`design/v4/推进计划.md:85-96`）。完整 quiet 目录 65 个文件的逐文件 SHA-256 及树指纹见 `android/.gradle/v41-visual-source/design-quiet-manifest.txt`。逐项状态和可见源码入口如下；每项均只完成静态核对，运行尺寸/主题组合保持待验。

## 页面与状态映射矩阵

`AppPage` 的 21 个值逐一列于下表。表内 `内嵌` 表示没有独立 `AppPage`，而是归属该路由的局部 Compose 状态/弹层；不能把它们误报成设备截图页面。

今日/采购与计划页在 A/B、D/E 两批交界处重复列出，是为了分别映射各批状态；去重后仍是 21 个路由值。

| 批次 | Android 路由/页面 | 需覆盖状态及批准设计映射 | Compose 入口与本轮状态 |
|---|---|---|---|
| A | `TODAY` | 今日空态、已选菜/照片、本餐摘要、采购待更新、烹饪续做；同时含今日安排、提醒收件箱、身体目标与饮水快记。对应 `today.html`、`review.html`、`prototype.js`。 | `TodayScreen` (`TodayShoppingScreens.kt:43-121`)、`DayAgenda` (`Agenda.kt:15-24`)、`ReminderInbox` (`ReminderScreens.kt:207-249`)、`HealthToday` (`HealthScreens.kt:61-126`)；静态待运行。 |
| A | `SHOPPING` | 无菜空态、有菜未生成、待买、已买折叠/展开、买齐、长清单、清单待更新、加载/错误、烹饪中只读；对应 `shopping.html`、`review.html`、`prototype.js`。 | `ShoppingScreen` 与 `ShoppingItemRow` (`TodayShoppingScreens.kt:123-242`)，底部主动作 `MealActionBar` (`AppScreens.kt:763-814`)；静态待运行。 |
| B | `RECIPES` | 公共列表、搜索、难度/餐次、收藏、手边食材与缺料结果、空/失败；`PublicDetail` 是详情/份数的内嵌弹层。批准稿另有 `安排这餐`/日期状态及独立详情页。 | `RecipesScreen` (`AppScreens.kt:513-697`)、`IngredientFilters` 与 `PublicDetail` (`MealActions.kt:44-110`)；静态待运行。安排日期无 Compose 路由/状态映射，列为 P1。 |
| B | `SHOPPING`/`TODAY` 内嵌烹饪 | 当前步骤、返回续做、下一步、最后一步完成；设计独立 `cooking.html` 含步骤层级、进度、下一步提示和完成回顾。 | `KitchenPanel` (`MealActions.kt:131-161`) 与两个承载页；静态待运行。没有独立烹饪路由或完成页，列为 P2。 |
| C | `STATS` | 周/月、四指标、期间切换、日历选日、逐日汇总与生活复盘；对应 `stats.html`、`records-review.html`。 | `HealthStats` (`HealthScreens.kt:145-335`)，周/月分别为折线/日历式布局；静态待运行。 |
| C | `HEALTH_HISTORY` | 日期明细、餐食/计划/状态、饮水/睡眠/运动列表、新增/编辑、删除确认、睡眠冲突覆盖、撤销、空态/读取失败；对应 `records.html`、`records-review.html`。 | `HealthHistory`/`HealthDayScreen` (`HealthScreens.kt:128-623`)、`HealthEntryEditor` (`:662-743`)、`HealthEntryRow` (`:744-755`)；静态待运行。日期和时间采用 Android 系统选择器。 |
| D | `SETTINGS_PLANS` | 周/月日历、单次计划新增编辑、重复计划/习惯、完成/跳过、单次改期、周月复盘、心情/精力/短记、删除系列；对应 `life.html`、`plans.html`、`life-review.html`。`AgendaCalendar` 也从今日安排入口打开。 | `SettingsPlansScreen` (`SettingsScreen.kt:198-254`)、`AgendaCalendar`/`PlanRows` (`Agenda.kt:37-119`)、`PlannerDayRows`/`PlannerSeriesEditor`/`PlannerStateEditor` (`PlannerUi.kt:39-233`)；静态待运行。未来状态保存、离开确认、系列删除另列 P1/P2。 |
| E | `SETTINGS` | 账号、目标、记录/计划、提醒、资料和应用分组；对应 `settings.html`/`settings-review.html`。 | `SettingsRoot` (`SettingsScreen.kt:112-197`)；静态待运行。目标使用增减控件。 |
| E/F | `SETTINGS_ACCOUNT` | 未登录、已登录、会话有效/待确认、重登/退出、我的菜谱入口；对应设置稿及 `account.html`/`auth-review.html`。 | `AccountSettingsScreen` (`SettingsScreen.kt:257-302`)；静态待运行。 |
| E | `SETTINGS_REMINDERS` | 开关、权限已拒绝/通知关闭、今日页降级、新增/编辑/删除、时间和重复星期、排程反馈；对应 `data-tools.html`、设置流程稿。 | `ReminderSettings` (`ReminderScreens.kt:61-190`)，`ReminderInbox` 在 `TODAY`；静态待运行。 |
| D/E | `SETTINGS_PLANS` | 设置里的生活计划入口也是 Android 唯一完整的计划管理路由；状态与 D 批共用，不另计一页。 | 见 D 行；静态待运行。 |
| E | `SETTINGS_HEALTH` | 设备不可用/仅文件导入、授权/拒绝、读取/空/失败、睡眠/运动预览和交给迁移确认；对应 `settings-review.html` 与 `settings-flow.js`。 | `DeviceHealthSettings`/`DeviceHealthPreview` (`DeviceHealthSettings.kt:41-171`)，回传到备份页 (`SettingsScreen.kt:87-98`)；静态待运行。系统权限流程属原生适配。 |
| E | `SETTINGS_BACKUP` | 完整导出、选文件、内容/数量预览、不可逆确认、预览后数据变化、恢复成功/失败；内含分类迁移及健康导入后续确认。 | `BackupSettingsScreen` (`SettingsScreen.kt:304-470`) 与 `TransferSettings` (`TransferSettings.kt:16-148`)；静态待运行。文件使用系统 OpenDocument/CreateDocument。 |
| E | `SETTINGS_DATA` | 服务地址编辑/保存/无效地址反馈、资料留在本机说明、目标重置确认；对应设置独立页。 | `DataSyncSettings` (`SettingsScreen.kt:471-495`)；静态待运行。 |
| E | `SETTINGS_PRIVACY` | 本机与账号数据边界、设备健康授权说明；对应设置隐私说明。 | `PrivacySettings` (`SettingsScreen.kt:497-504`)；静态待运行。 |
| E | `SETTINGS_RULES` | 健康、重复计划、恢复规则说明；对应设置规则说明。 | `UsageRules` (`SettingsScreen.kt:506-513`)；静态待运行。 |
| F | `STARTING` | 检查已存会话的加载/取消态；批准的 F 稿没有独立启动页。 | `LoadingOrMessage` (`AppScreens.kt:149-176`)；静态核对。视为原生启动过渡，不计视觉差异。 |
| F | `WELCOME` | 欢迎文案、品牌图/菜图、“开始使用”和已有账号入口；对应 `welcome.html`、`auth-review.html`。 | `WelcomeScreen` (`WelcomeScreen.kt:30-84`)、`WelcomeArtwork` (`SharedComponents.kt:325-341`)；静态待运行。 |
| F | `AUTH` | 登录/注册切换、字段校验、邀请码、密码显示、服务未配置、401/409/429/断网/超时错误、键盘与返回；对应 `account.html`、`auth-flow.js`。 | `AuthScreen` (`AuthScreens.kt:42-195`)，窗口滚动/IME padding 与错误映射在组件内；静态待运行。 |
| F | `AUTH_DONE` | 已登录、会话待验证、重试、重登、来源继续/退出；对应 `auth-review.html` 的账号状态。 | `AuthDoneScreen` 与来源路由 (`AuthScreens.kt:211-254`、`AppScreens.kt:63-79,191-202`)；静态待运行。 |
| G | `PRIVATE_RECIPES` | 个人菜谱列表、搜索/分类、空/加载/错误/过期、详情、加入采购、来源与照片；对应 `personal-recipes.html`、个人菜谱评审稿。 | `PrivateRecipeListScreen`/`PrivateRecipeDetailScreen` (`AppScreens.kt:985-1182`)；静态待运行。 |
| G | `RECIPE_EDITOR` | 手动新增/编辑、导入草稿编辑、来源/模糊用量、照片暂存、字段增删、保存/失败、未保存/删除确认、会话失效；对应 G 批表单/确认层。 | `RecipeEditorScreen` (`AppScreens.kt:871-983`)、`ImportReviewScreen` (`:828-869`)、确认层 (`:359-371`)；静态待运行。 |
| G | `RECIPE_PHOTO` | 选择/预览/应用/取消、移除确认、失败和会话恢复；对应照片候选/移除状态。 | `RecipePhotoScreen` (`SharedComponents.kt:233-305`)、系统 PickVisualMedia launcher 和草稿回写；静态待运行。 |

**内嵌状态登记：** `HealthToday`、`DayAgenda`、`ReminderInbox`、`PublicDetail`、`KitchenPanel` 均没有独立 `AppPage`；健康表单和 planner 状态表单分别内嵌 `HEALTH_HISTORY`/`SETTINGS_PLANS`；导入预览内嵌 `RECIPE_EDITOR`；健康设备预览从 `SETTINGS_HEALTH` 接续到 `SETTINGS_BACKUP`。这些视图已在上表对应行登记，未伪造单独页面或截图。

## 静态差异与修复队列

### P1 — 未来生活状态可以保存

**复现路径（源码静态）：** 进入设置的生活计划，选中未来日期，在“心情、精力与短记”填写一项并保存。`SettingsScreen.kt:227-253` 对日历内任何日期都渲染 `PlannerStateEditor`；`PlannerUi.kt:215-217` 直接保存。`PlannerModels.kt:86-89` 和 `LifeData.kt:68-73` 只校验记录非空、日期格式及字段范围，不校验 `day <= today`。批准稿 `life-flow.js:233,237-242` 明确阻止未来日期编辑/保存，提示状态需等当天再记。

**影响：** 用户可把情绪和健康式日常状态写到尚未发生的日期，统计中的状态天数与均值会包含未来资料，违背设计的数据口径。

**建议：** UI 禁止未来日打开状态编辑/禁用保存并显示设计文案，同时在 `plannerSaveState` 或持久化边界加入日期校验，避免其他入口绕过。**运行待验：** 用隔离资料选择明天保存，确认被阻止且计划仍可安排；本轮没有操作模拟器。

### P1 — 食谱流程没有“安排日期”状态

批准的 B 批列有“详情、份数与日期选择”（`design/v4/推进计划.md:105`）；`meal-flow.js:184-194` 的“安排这餐”包含每菜份数、日期输入和生成清单。当前 Android `AppPage`（`MealsViewModel.kt:16`）没有安排/计划页，`RecipesScreen` 只编辑选菜数量（`AppScreens.kt:539-643`），购物篮 `Basket` 只存菜谱份数和清单行（`LifeData.kt:27-38`），未见日期字段或日期选择控件。

**影响：** Android 用户不能从已批准的 B 流程指定未来餐日，日期相关状态也无法进入 A 的今日/采购反馈。只能立即生成当前清单，无法完成批准稿中的安排日期操作。

**建议：** 按批准稿补齐原生日期选择与安排状态，并让日期参与今日/采购的状态展示；先界定本机保存模型与当前日期相关的烹饪限制，不更改跨端迁移/API 契约。**运行待验：** 食谱→安排这餐→选择未来日→回到今日/采购显示安排日期；现有源码入口中尚无这条路径，本轮静态待补实现后验。

### P2 — 食谱列表缺少批准稿的主图焦点

批准稿默认食谱列表把推荐菜做成大幅菜图与醒目菜名（`meal-flow.js:147-166`、`meal-flow.css:38-42`）。当前 Compose 在筛选区后直接渲染统一列表项，图片固定为 `72.dp`（`AppScreens.kt:597-626`），没有对应的 featured 卡片。

**影响：** 食谱页首屏的照片和推荐层级消失，用户扫列表时所有菜目权重相同，偏离已批准的暖纸/真实菜图层级。

**建议：** 在原生列表保留一个清晰的推荐菜图/标题焦点，再接普通行；沿用系统字体和现有随包照片，不要求机械复制网页卡片。**运行待验：** 390dp 浅/深色首屏、360dp/1.3 字号长菜名与 420dp 截图。

### P2 — 公共菜谱详情被压进长内容对话框，份数控制不在详情内

批准稿详情为独立可滚动页面，显示整道菜步骤、菜图、份数步进器和“加入/查看本餐”（`meal-flow.js:168-182`、`meal-flow.css:61-85`）。当前 `PublicDetail` 是 Material `AlertDialog`，限定高度后在弹层内滚动；其做法区只显示当前一步与上/下一步，底部动作始终“加入本餐”（`MealActions.kt:73-109`）。份数加减在列表行而非详情（`AppScreens.kt:635-643`）。

**影响：** 用户从详情核对配料/做法时看不到完整步骤，也不能就地调整人数；需要关掉详情再回列表改份数。问题在内容结构和操作位置，不是 Material 对话框本身不合规。

**建议：** 使用原生详情页面/全屏目的地呈现照片、全部做法和份数步进器；让独立烹饪步骤模式留给烹饪流程。**运行待验：** 详情长步骤滚动、份数改变后数量更新、系统返回与 360dp 字号放大。

### P2 — 烹饪步骤没有独立专注页与完成回顾

批准稿 `cooking.html`/`meal-flow.css:97-124` 以显著字号展示步骤、进度、下一步提示及完成餐食照片/回顾。当前 `KitchenPanel` 只是采购或今日内容中的 `ContentCard`（`MealActions.kt:131-161`）；调用仍位于 `SHOPPING`/`TODAY`（`AppScreens.kt:483-507`），没有独立烹饪路由。完成最后一步后 `advanceCooking` 直接清空 `kitchen` 并写入一条餐食，再返回今日（`MealsViewModel.kt:128-143`），没有单独的完成确认/回顾状态。

**影响：** 烹饪时主页面采购内容和步骤争用视线；完成后缺少“已记一餐”的明确结束反馈和照片回顾。用户仍能完成操作，但步骤阅读和结束确认比批准稿弱。

**建议：** 给烹饪状态原生专注页面，突出当前步骤/进度并保留材料核对入口；完成后展示清楚的成功回顾，再回今日。**运行待验：** 开始、暂停/返回、续做、最后一步、重复完成幂等、浅深/窄屏/大字号。

### P2 — 日常状态入口埋在统计明细和计划管理中

批准稿 `life.html` 将心情、精力、短记作为独立日常状态首屏，并与当天安排并列（`life-flow.js:114-121`）。Android 今日页的内嵌内容是 `DayAgenda`、`ReminderInbox`、`HealthToday`（`AppScreens.kt:500-505`），没有状态编辑器；`PlannerStateEditor` 只在 `SETTINGS_PLANS` 和日期明细 `HEALTH_HISTORY` 中出现（`SettingsScreen.kt:251-253`、`HealthScreens.kt:511-518`）。

**影响：** 用户在今日页看不到日常状态入口，需先进入统计日期明细或设置里的生活计划才能记录，降低了设计主任务的发现性。

**建议：** 在今日页为当天状态提供明显入口或轻量录入区，同时保持四个主 Tab。**运行待验：** 今日→新建/编辑状态→统计明细同步及撤销/删除回路。

### P2 — 生活计划草稿离开时没有未保存确认

批准稿检测状态/计划表单脏稿并显示“继续填写/放弃并离开”（`life-flow.js:321-325`）。Android 系统返回在 `SETTINGS_PLANS` 直接退到设置（`AppScreens.kt:149-156`）；单次计划和重复事项 AlertDialog 的 `onDismissRequest` 直接清空编辑态（`Agenda.kt:110-118`、`PlannerUi.kt:149-194`），状态编辑器也只在点保存时写入（`PlannerUi.kt:199-220`）。源码没有比较基线或离开确认。

**影响：** 用户编辑计划或输入短记后按系统返回/点外关闭，会静默丢掉本次未保存内容；已保存记录不受影响，但恢复输入只能重填。

**建议：** 记录打开时的草稿基线，对脏草稿的顶栏、系统返回、弹层关闭统一弹出确认；取消关闭时保留输入。**运行待验：** 三种关闭路径分别选择继续/放弃，确认数据和草稿结果。

### P2 — 重复系列无法按批准流程删除，有历史时根本没有删除动作

批准稿在确认层列出系列及完成/跳过记录数量，并允许删除系列与其记录（`life-flow.js:151`、`297-300`）。当前 UI 只在历史数为零时显示立即执行的删除按钮；有历史时只显示“已有 N 条历史”提示（`PlannerUi.kt:132-143`），领域函数也以 `require(history.isEmpty())` 拒绝删除（`PlannerModels.kt:80-84`）。

**影响：** 用户无法清理已有打卡历史的系列；把结束日期设为过去只能停止未来生成，不能完成批准稿中的删除操作。无历史系列则缺少确认，误触后直接移除。

**建议：** 恢复显示包含影响数量的破坏性确认，并按批准的撤销期限处理系列与发生记录；无历史项也增加清楚确认。**运行待验：** 无历史删除取消/确认；有完成与跳过记录时数量、删除范围和撤销结果。

## 合理的 Android 原生适配

以下差异有 Android/Material 依据，不单独报为缺陷：

- 四个主目的地使用 Material 3 `NavigationBar`（`AppScreens.kt:450-468`），符合紧凑窗口导航；图标选中态改为 V4.1 成对资源，未保留默认胶囊指示。
- 按钮、筛选、通知开关、确认层使用 Material 3 `Button`、`FilterChip`、`Switch`、`AlertDialog`；日期/时间使用 Android picker；照片、备份和迁移文件使用 Photo Picker、OpenDocument/CreateDocument。这些系统交互本来就不要求照搬 HTML 控件。
- 页面颜色使用自定义 Material 角色并提供浅深两套暖纸/墨蓝令牌（`AppTheme.kt:10-82`），与 `ui.css:16-24` 的 `#FCFAF4/#192D42` 与 `#141C25/#F4EFE3` 对应。固定产品色是本项目批准的品牌基线，不要求跟随壁纸动态换色。
- 应用使用 `BackHandler`、状态栏窗口 inset 和表单 `imePadding`（`AppScreens.kt:149-173,432-472`；认证页 `AuthScreens.kt:77-80`），符合系统返回/键盘适配方向。真实键盘、返回手势、触控区域与屏幕裁切仍须运行验证。

## APK、生产源码与设计指纹

- APK 路径：`android/app/build/outputs/apk/debug/app-debug.apk`；本机实算 SHA-256 为 `c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`，大小 13,415,883 bytes，匹配任务卡和 Android 最终构建报告。
- 生产源码/资源范围为整个 `android/app/src/main`，纳入未跟踪文件：86 个文件，43 个未跟踪文件；树指纹 SHA-256 `e3e9c4f43bfa34e942d63d66c025b7e7aa83d526bd3ecce4b9790ace7e9292de`。`android/app/build.gradle.kts` SHA-256 `663a0554c0563d2d7b0ca4718b4035fee2b0380c0e10d9f9c5ce11dbff33fcaf`。完整逐文件清单见 `android/.gradle/v41-visual-source/production-source-manifest.txt`。
- 批准 `design/v4/quiet/` 设计及资源 65 个文件的树指纹 SHA-256 `e2510807843c3ef8cb9820280d42e99a1ecbf6fa4d7617bacdda4f1f218ea4e3`；逐文件清单见 `android/.gradle/v41-visual-source/design-quiet-manifest.txt`。
- 最终构建报告 `qa/v41-android-build-2026-12-14.md:45,74` 与 `fixed-final-build.log` 记录了相同 APK SHA 和构建成功。旧 `android/.gradle/v41-final-metadata.json`、`v41-coordinator-result.md` 仍保留初次 APK 的 `4c6cdc…` 指纹；最终报告已把它标为被后续修复包替代的历史 APK，本次以磁盘实算的 `c0fe…` 和最终报告为准。
- **对应性结论：** APK 身份与最终验收报告有充分一致证据；HEAD、构建报告、构建日志和文件时间与本机当前工作树相符，源码资源均早于 APK 时间。但 APK 不包含逐文件源码清单，也没有本轮可重现构建，因此不能证明当前 86 个生产源文件与 APK 存在可复算的一一对应。结论为“受检 APK 已确认；源码对应关系有构建记录支持，但缺少二进制内的源清单证明”。追溯摘要另见 `android/.gradle/v41-visual-source/apk-provenance.txt`。

## 验收限制与后续复现

- 本报告只证明当前源码/设计文本与结构的静态映射；未运行 Gradle、未读写真实资料、未操作服务或 `emulator-5584`。没有本轮原生截图，不能标任何 A–G 状态为设备通过。
- 运行 QA 后续应按同一矩阵检查 390dp/1.0 浅深色、风险页 360dp/1.3 字号和 420dp；覆盖 IME、返回来源、日期/时间选择器、健康/备份系统入口及错误反馈。A 的已有模拟器证据仅能证明其报告列出的 APK 与场景。
- P1 路径须优先复现；P2 按矩阵定向截图与交互确认。截图必须来自原生模拟器/设备，不能用批准 HTML 渲染图替代。
