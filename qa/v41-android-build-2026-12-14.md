# V4.1 Android 今日与采购页构建验收

> **最新结论：Android 本地离线目录 2.0.0 准入通过，AND-CATALOG-01 / P1 已修复并关闭。** 最终 APK SHA-256 为 `c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`，已完成隔离 1.3→2.0 原地安装升级，以及旧清单复核、已买量保留、14 道 legacy、旧餐第 2/4 步续做和生活/健康/收藏保持的模拟器回归。12 项 Kotlin 兼容回归通过。下文保留修复前 P1 复现作为历史证据；此结论不覆盖实体设备、线上目录联调或 A–G 全端验收。

日期：2026-12-14。对象是当前未提交工作树，HEAD `8569eccf0d44a10878c6592d4824ee987d573fb3`；工作树中其他端和既有未提交修改保留。

## 本轮结果

今日页和采购页已按已批准的 V4.1 视觉与交互完成 Android 迁移，最终修复版完整 APK 构建成功。页面验证使用一次性 Android 35 x86_64 Google APIs 模拟器 `emulator-5554`；目录升级和最终 APK 专项使用独立 `v41_catalog_compat` / `emulator-5582`，不使用真实账号或用户资料。

## 修改范围

- `android/app/src/main/java/com/yirenshi/meals/TodayShoppingScreens.kt`：新增今日与采购的固定标题、菜谱来源摘要、清单分组、进度、已买折叠、原方补充用量、空态与错误状态；采购整行使用 `toggleable(Role.Checkbox)`，数量和单位分层显示。
- `android/app/src/main/java/com/yirenshi/meals/AppScreens.kt`：底部动作根据选菜、清单、待买、买齐和烹饪状态切换；导航图形改为 V4.1 线性资源并去除默认胶囊指示；今日内容顺序调整为本餐、采购、自炊、安排和身体。
- `android/app/src/main/java/com/yirenshi/meals/MealsViewModel.kt`、`MealActions.kt`：统一开始/续做/完成烹饪入口，保存并校验 Kitchen 快照，完成操作按餐 ID 幂等记餐；照片缺失使用轻量占位；阻止烹饪或更新期间勾选清单。
- `android/app/src/main/java/com/yirenshi/meals/MealUiState.kt` 与 `app/src/test/java/com/yirenshi/meals/MealUiStateCheck.kt`：增加 11 个纯 JVM 主动作状态场景。
- `android/app/src/main/java/com/yirenshi/meals/RecipeCatalog.kt`、`app/src/main/assets/recipes.offline.json`：随包目录与 `backend/dist/recipes.offline.json` 对齐，保留全部旧 ID；15 张随包照片已存在且打入 APK。
- `RecipeCatalog.kt`、`MealsViewModel.kt`、`AppScreens.kt`、`TodayShoppingScreens.kt`：按当前目录重新核对已存公共采购的食材名、单位和数量；不一致时显示待更新、禁止勾选及开做，显式更新后沿用同名同单位的已买量。读取目录本身不写入 Journal，旧 Kitchen 快照继续独立续做。
- `android/app/src/test/java/com/yirenshi/meals/CatalogCompatibilityCheck.kt`：增加 12 项目录与采购兼容回归。
- `android/app/src/main/java/com/yirenshi/meals/MainActivity.kt`、`app/src/main/res/values*/window_theme.xml`：状态栏、导航栏和窗口背景跟随浅深主题，避免深色页出现白色系统栏。
- 之前已授权的品牌修复仍保留：应用名“贪狼化忌”、启动图标和迁移文件名、V4.1 颜色令牌与按钮形状。

## 直接相关的编译修复

完整 Kotlin 编译还发现并修正了已有迁移代码的跨文件问题：HealthScreens 缺失布局/Material 导入；PlannerUi 在点击回调里读取 LocalContext；SettingsScreen 调用的 plannerMonthDelta 被声明为文件私有；WelcomeScreen 导入了内部 weight 属性。修复只补充导入、调整上下文读取位置及函数可见性。

## 自动检查

- Kotlin 2.1.10 纯 JVM 主动作回归：`11 meal UI state scenarios passed`。
- Kotlin 2.1.10、实际生产类上的目录兼容回归：`12 catalog compatibility scenarios passed`，日志 `android/.gradle/v41-catalog-compat/unit-run.log`；覆盖同 ID 换食材、数量/单位变化、格式和顺序、失效 ID、legacy、份数、已买量保留及无读取副作用。最后的页面文案修正未改动这些被测逻辑。
- 本轮页面、ViewModel、状态测试和相关跨文件文件的 Kotlin PSI 语法检查：全部 `0 syntax errors`。
- Android 所有 `res/**/*.xml`：XML 解析成功。
- `git diff --check -- android qa/v41-android-build-2026-12-14.md`：通过。
- 离线目录与后端快照逐字节一致；15 张 JPEG 资源非空并随包目录 ID 对齐。

## 构建产物

命令：

```powershell
$env:JAVA_HOME='D:/jdk'
.\gradlew.bat :app:assembleDebug --no-daemon --gradle-user-home .gradle/v41-build-home --offline
```

最终结果：`BUILD SUCCESSFUL in 43s`，日志 `android/.gradle/v41-catalog-compat/fixed-final-build.log`。APK：当批本机构建输出 `android/app/build/outputs/apk/debug/app-debug.apk`，大小 **13415883 bytes**，SHA-256 **`c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`**。最终 APK 的目录资产与当前 Android JSON 逐字节一致，15 张照片均已打包。

`aapt dump badging` 实际核对 `applicationId=com.yirenshi.meals`、应用名“贪狼化忌”、`sdkVersion=23`、`targetSdkVersion=35`、`compileSdkVersion=35`；启动器资源包含 adaptive icon 和 round icon。最终构建有一条既有 `LinearProgressIndicator(progress: Float)` 弃用警告，无编译错误。

初次 UI 构建 APK SHA `4c6cdc9eca3e097c9d789662f633740f11f02b1cd35aa5cf8f4e21a38004e0cc` 与第一次修复 APK SHA `30ac1f3bdb1f5daa436bfeee678898f23380a1a80280fbf993207b71481e63f6` 只用于下面标明的历史证据，均不是最终交付包。

## 模拟器体验

设备：Android 35 x86_64 Google APIs，1080×2400，默认密度 440；另用 480 density（360dp 宽）、411 density（约 420dp 宽）与系统字体 1.3 做大字号截图。

已实际操作并截图：

- 空状态今日页：菜谱和采购摘要先出现，底部固定“去选菜”；健康内容位于后段。
- 选择 3 道菜、12 项食材：底部固定“更新采购清单”；生成后显示“待买 · 12”，数字与单位在右侧分层。
- 整行点击食材：已买计数从 0/2 到 1/2；“已买”折叠入口出现。
- 买齐后进入“食材已备齐，开始做”，烹饪第 1 步；下一步后切到第 2 步。
- 返回今日页，底部显示“继续烹饪 · 第 2 步”；完成最后一步后 `health-journal.json` 中 `meals` 增加 1 条、`kitchen` 清空。
- 系统返回键：采购页返回今日页；运行期间应用 crash 缓冲区未见本应用崩溃。
- 深色主题：页面背景、状态栏和导航栏均为 `#141C25`；浅色主题：系统栏和页面背景均为 `#FCFAF4`。
- 1.3 倍字号与 480 density：主按钮和四 Tab 仍可见；长清单上下滚动时标题位置不变，底部主动作保持可发现。

截图存放于 `android/.gradle/v41-avd/`，包括 `final-today-light.png`、`final-shopping-light.png`、`final-shopping-dark-360-font130.png`、`final-shopping-dark-360-scrolled.png`、`final-today-dark-360-font130.png`、`theme-fixed-light.png`、`theme-fixed-dark.png`。

## 环境与日志

构建保持 Kotlin 2.1.10、AGP 8.7.2、Gradle 8.9、compile/target SDK 35，JDK 使用原有 D:/jdk（17.0.12）。官方 Gradle ZIP SHA-256 校验通过；SDK 使用官方仓库下载，保留既有许可证。全局 Gradle 代理仍指向失效的 127.0.0.1:7890，本轮以工作区内 `.gradle/v41-build-home` 隔离缓存、下载时指定当前系统代理 7897，随后离线完成最终构建；未降低任何冻结版本。

- 初次 UI 完整构建日志：`android/.gradle/v41-assemble-debug-final.log`，结果 `BUILD SUCCESSFUL in 1m 17s`；这是修复前历史构建。
- P1 修复完整构建日志：`android/.gradle/v41-catalog-compat/fixed-build.log`，结果 `BUILD SUCCESSFUL in 1m 4s`。
- 最终文案修正后的完整构建日志：`android/.gradle/v41-catalog-compat/fixed-final-build.log`，结果 `BUILD SUCCESSFUL in 43s`；最终模拟器日志和 APK 指纹与此产物对应。
- Kotlin 2.1.10 JVM 场景日志：`android/.gradle/v41-meal-ui-check.log`。
- 原生启动器图标不同遮罩仍待对应启动器/实体设备核对；本轮已核对 APK label/icon 声明和应用内品牌，未将未观察到的启动器结果标为通过。

## 跨端影响

| 端 | 本轮结论 |
| --- | --- |
| Android | 今日/采购源码、完整 APK、页面模拟器场景和本地离线目录升级专项已完成 |
| HarmonyOS / Web | 无需本轮改动；不以 Android 结果替代它们的验收 |
| Backend / shared | 现有发布快照可复用，无需改 API、持久化和迁移协议 |
| Design | 沿用批准的 V4.1，未修改设计源稿 |

## 尚未关闭的限制

- 未在实体 Android 手机上验证手势、刷新率、省电策略、通知送达、Health Connect 授权、文件选择和真实服务联调；模拟器结果不能替代这些设备项目。
- 当前仍保留系统字体降级；未新增手写字体资源。
- 个人/混合菜谱沿用既有“查看我的菜谱”路径；当前 Kitchen 模型开始烹饪时会消耗 Basket，本轮未新增餐次/采购快照格式，因此未宣称完整复刻鸿蒙的烹饪中本餐清单回看。
- 保存失败、目录刷新异常、系统键盘及 TalkBack 实际朗读仍需对应场景补验；当前已提供勾选语义，未把静态语义视为读屏实测。
- Android 35 SDK 本机存在一次 Extension 15 与 base API 35 的目录整理警告，已将目录调整为标准 `platforms/android-35-ext15` 与 `platforms/android-35`；本次构建和 APK 的 compile/target SDK 均为 35。
- 未把 A–G 全端 UI 标记为完成；本报告只覆盖 Android 本轮今日、采购及其直接烹饪状态。

## 目录候选专项复核（V41-BE-01 接续）

最终结论：**2.0.0 可纳入本次 Android 本地离线交付，AND-CATALOG-01 / P1 已关闭。** 准入依据是修复后的采购语义校验及最终 APK 的隔离升级实测。最初直接替换目录的处理缺少该升级回归；发现问题后已补修复与复验，没有再次覆盖生产 JSON，也未修改 Backend API 或迁移格式。以下先记录初次失败，再记录最终修复结果。

### 当前文件与代码事实

- 当前 Android `app/src/main/assets/recipes.offline.json` 已为 **2.0.0 / 15 active + 14 legacy**，SHA-256 为 `30887d46496806ee7068d74a646cac768935085ef62d6880582efe02e35a63e7`。它是上一轮 Android owner 的改动；本轮专项开始和结束哈希相同。
- BE 报告中的 **1.3.0 / 15 active / 0 legacy** 对应它的观察时间点。基线工作树字节 SHA `cd83950d1c497043a0e6445416bc23110e7c299dcf430ca33e7310686ae7943d`；HEAD 的 LF 文本还原为 CRLF 后与该哈希完全一致。
- 当前 `RecipeCatalog.fromRelease()`、`CatalogRepository.readInstalled()`、缓存历史合并路径均支持 legacy；当前 `loadRecipeCatalog()` 也读取 `legacyRecipes`。不能把“当前 Android 解析不了 legacy”作为拒绝或通过候选的理由。
- 14 个迁入 legacy 的旧 ID，其名称、基准份数、数值食材与步骤保持一致。`tomato-noodle` 保留了 ID，但名称、食材/单位、步骤、原方补充用量和用时变更。

### 修复前证据：AND-CATALOG-01 / P1

修复前的 `MealsViewModel.startCooking()` 只校验 Basket 是否 dirty、行是否买齐，随后从当前目录按 ID 取新做法；`LifeData.kt` 的 Basket 没有绑定配方版本或配方快照。当前源码已增加目录与清单校验，下面复现指向修复前 APK。

同一 ID `tomato-noodle` 的旧配方是“番茄鸡蛋面”，采购为面条 100 克、番茄 1 个、鸡蛋 1 个；候选配方是“西红柿鸡蛋挂面”，数值采购为挂面 1 把、番茄 1 个、盐 5 克、蚝油 5 克、食用油 20 克，另有原方补充用量。

实际在独立 Android 35 模拟器执行：给 1.3 随包基线设置旧三项采购全部已买；升级到当前 2.0 候选后，界面仍显示“3 项已买齐”与“食材已备齐，开始做”。点击后实际写入的是新名称和新 5 步做法，未要求更新采购。这可能让用户在缺少新版食材时进入新版烹饪，判为 P1。

### 初次专项结果（历史）

| 场景 | 方式 | 结果 |
| --- | --- | --- |
| 当前 legacy 三条读取/缓存路径 | 当前源码逐路径核对 | 已支持，不采纳过时的“不能读取”结论 |
| 14 个旧 legacy ID | 候选 APK 读取这 14 个旧选择，使用旧配方合成已买齐清单，再实际开始烹饪 | 通过，实际 Kitchen 为 14 道旧菜、56 个旧步骤 |
| 已在做的旧 `tomato-noodle` | 1.3 包实际开做并到第 2/4 步，原地安装候选 APK，再从今日续做 | 通过，原菜名、4 步快照和第 2 步保持，不改为新 5 步 |
| 已买齐但未开做的旧 `tomato-noodle` | 同一旧三项清单载入候选 APK并实际点击开始 | **失败 / P1，旧单启动新方** |
| 既有生活与健康资料 | 两条单次计划（一条完成、一条待办）、一个重复习惯及打卡、健康目标、饮水、状态笔记、既往餐食和全部旧收藏 | 升级与上述开做后逐字段比较均保持；这些是隔离夹具，不是真实用户资料 |
| 1.3 随包隔离基线构建 | 只在 `android/.gradle/v41-catalog-compat/baseline-project` 替换为确认哈希的 1.3 资产 | `BUILD SUCCESSFUL in 1m 34s`，Kotlin/AGP/Gradle/SDK 与当前 Android 相同 |
| 修复前 2.0 候选 APK | SHA `4c6cdc9e…04e0cc` 的原完整构建产物 | 构建成功事实保留，不能替代当时的兼容失败 |

Android 当前模型中的生活 Plan/Series 并不保存菜谱 ID；本轮验证的是这些真实已有字段保持，而不是虚构 Android 已有多日餐次配方计划。

### 初次复现证据与范围

初次复核只写 Android 下的隔离项目、模拟器夹具和本报告；随后修复仅涉及上列 Android 源码及测试，没有再次修改 Android 生产 JSON、其他端、Backend 或 BE 报告。测试设备是新建 `v41_catalog_compat` / `emulator-5582`，无真实账号，服务地址为空，使用随包目录。

- `android/.gradle/v41-catalog-compat/baseline-build.log`
- `android/.gradle/v41-catalog-compat/upgrade-run.log`
- `android/.gradle/v41-catalog-compat/legacy14-run.log`
- `android/.gradle/v41-catalog-compat/upgrade-result.json`
- `android/.gradle/v41-catalog-compat/baseline-old-ready.png`
- `android/.gradle/v41-catalog-compat/candidate-old-kitchen-resumed.png`
- `android/.gradle/v41-catalog-compat/candidate-old-basket-ready.png`
- `android/.gradle/v41-catalog-compat/candidate-old-basket-new-steps.png`
- `android/.gradle/v41-catalog-compat/candidate-14-legacy-recipes-started.png`

初次复现的两个包：隔离 1.3 包 SHA `ad9d62cb0686da67cb8f1040c7fc2290757c11351f35575b716473a57f097f03`；修复前 2.0 候选包 SHA `4c6cdc9eca3e097c9d789662f633740f11f02b1cd35aa5cf8f4e21a38004e0cc`。两者使用相同的修复前 UI 和业务源码，仅随包 JSON 不同。隔离基线构建日志 `baseline-build.log` 为 `BUILD SUCCESSFUL in 1m 34s`。

### 修复与最终 APK 复验（当前结论）

`RecipeCatalog.requiresShoppingReview()` 按已选 ID 和份数计算当前数值采购，与已存清单的食材名、单位和数量逐项核对。界面根据校验结果展示待更新并禁用勾选，ViewModel 在勾选与开做时再次检查，避免仅靠按钮文案防护。用户显式更新清单时，沿用既有 `Basket.regenerate()` 保留同名同单位的已买量；新食材和新单位待买。已有 Kitchen 直接读取保存的菜名、步骤及步数，不按新目录重建。

最终 APK 的两组实际模拟器证据均记录 SHA `c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`：

| 场景 | 最终包实际结果 | 证据（均在 `android/.gradle/v41-catalog-compat/`） |
| --- | --- | --- |
| 1.3→2.0 原地安装升级 | 先安装隔离 1.3 包并实际看到旧单“食材已备齐，开始做”，再 `adb install -r` 安装最终包；升级后提示“更新采购清单”，不能直接开做，不显示买齐成功提示 | `final-upgrade-run.log`、`final-upgrade-result.json`、`final-upgrade-baseline-ready.png`、`final-upgrade-review-required.png` |
| 目录读取与既有资料 | 升级读取前后 Journal 原文一致；全程逐字段比较健康目标/记录、历史餐食、收藏、两条单次计划、重复系列与打卡、状态笔记均保持 | `final-upgrade-result.json`、`fixed-run.log`、`fixed-result.json` |
| 旧已买齐的同 ID 清单 | 提示用量变化并保留旧清单供核对；旧清单不能勾选或开做，不会因旧三项买齐而显示可开始 | `fixed-old-basket-review-required.png`、`fixed-result.json` |
| 用户显式更新 | 重算为新五项；番茄 1 个的已买量保留，挂面、盐、蚝油、食用油四项待买；底部动作禁用并显示还差 4 项，全部勾选后才实际进入新版 5 步 | `fixed-new-list-purchase-preserved.png`、`fixed-run.log` |
| 既有旧餐第 2/4 步 | 仍显示“番茄鸡蛋面”的旧 4 步，续做停在第 2 步，Journal 不被续做导航改写 | `fixed-old-kitchen-resumed.png`、`fixed-result.json` |
| 全部 14 个 legacy | 旧选择和旧采购保持可用；实际进入 Kitchen 为 14 道旧菜、全部 56 个原步骤，其他资料继续保持 | `fixed-14-legacy-started.png`、`fixed-run.log`、`fixed-result.json` |
| 12 项目录兼容回归 | Kotlin 2.1.10 回归通过；涉及生产逻辑在最终文案修改时未再变化 | `unit-run.log`、`app/src/test/java/com/yirenshi/meals/CatalogCompatibilityCheck.kt`（后者相对 `android/`） |

复验命令（在 `android/` 下，专用 AVD 为 `emulator-5582`）：

```powershell
python -u .gradle/v41-catalog-compat/run-fixed.py
python -u .gradle/v41-catalog-compat/run-final-upgrade.py
```

第一次修复验证的 `30ac…3f6` 结果保留于 `first-fixed-run.log` / `first-fixed-result.json`，不作为最终包的通过依据。最终包第一次重跑中出现过一次 `UiTestAutomationBridge` 空根节点，夹具在查找续做按钮时提前停止，记录在 `final-first-attempt-run.log`；实际持久化仍是旧餐第 2/4 步，crash 缓冲区为空。仅在隔离夹具中增加最多 8 次等待续做按钮的检查后，同一最终包全程重跑成功；没有绕过断言或修改产品源码。`fixed-run.log` / `fixed-result.json` 是这次完整成功重跑，`final-upgrade-*` 另外证明了真正的原地安装升级。

关闭范围：**AND-CATALOG-01 / P1 在 Android 随包 2.0.0、本地公共采购流程和上述旧版本夹具中关闭，允许本轮纳入该 bundle。** 随包 JSON SHA 保持 `30887d46496806ee7068d74a646cac768935085ef62d6880582efe02e35a63e7`。实体设备、真实账号/线上发布目录、私有/混合采购及 A–G 全端验收仍按各自任务继续，不由这次结果代替。
