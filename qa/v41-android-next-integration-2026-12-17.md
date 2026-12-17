# V41-AND-07 Android 候选集成本机核验

状态：当前共享工作区 Android 候选完成强制完整构建、八个独立 JVM 回归入口及来源指纹采集；随后在登记的隔离 Android 35 AVD `v41_g_refine` 上安装回读 SHA 一致，并完成匿名离线主链路冒烟和统计回看。本报告范围仍有限：G 的账号个人菜谱/照片、暗色/大字号/窄屏/IME/TalkBack/旧版本迁移及真实设备未验；跨端冻结和 HarmonyOS 设备准入仍阻塞。

## 候选版本与来源

- 工作区：Git `HEAD=8569ecc` 加当前未提交工作树。当前全仓工作区有 243 项状态项；候选不是一个已提交的 Git commit。
- Android 输入：`android/.gradle/v41-integration-source-manifest.json` 记录 `android/app/src` 下 103 个 tracked/untracked 源码、资源、测试文件的路径、SHA-256 与大小，并记录 5 个 Gradle 项目输入。该清单位于本机 `.gradle/` 忽略目录，不随仓库提交；它不绑定 Web、Backend、HarmonyOS 或设计目录，也不宣称全仓工作区冻结。设备复核后清单增加安装回读和设备收尾字段，当前清单 SHA-256：`d4dab5672a8f7e79d9960fa9ee310c3f7f4ad5b327e9f42c83abef93763384c3`。
- 候选 APK：`android/app/build/outputs/apk/debug/app-debug.apk`，SHA-256 `4d85516f4c6bfb511aa74c610c05ab9ea64e9b77d361ee150da2463440b76f97`，12,635,542 bytes；包 `com.yirenshi.meals`，versionCode 1 / versionName 0.1.0，minSdk 23、targetSdk 35。它是本次强制重建产生的候选，与 06 报告中的 APK SHA `290d631e…b41b2a5` 不同。设备安装回读至 `android/.gradle/v41-integration-installed.apk`，SHA 与候选完全一致。

应用和内容版本是不同字段：当前 APK `versionCode=1` / `versionName=0.1.0` 来自 Gradle；其内置 `recipes.offline.json` 的 `contentVersion=2.0.0`，内容 SHA-256 `30887d46496806ee7068d74a646cac768935085ef62d6880582efe02e35a63e7`，与构建合并资源一致。旧 AND-CATALOG-01 的“2.0.0”指菜谱内容版本和该批本地离线准入范围，并非 APK `versionName`。本轮未修改应用版本字段。

## 本机验证

在 JDK 17、Android SDK 35、Kotlin 2.1.10、AGP 8.7.2、Gradle Wrapper 8.9 环境执行：

```powershell
cd android
$env:GRADLE_USER_HOME = (Resolve-Path '.gradle/v41-build-home').Path
$env:JAVA_HOME = 'D:/jdk'
./gradlew.bat :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon --offline --rerun-tasks
```

完整构建成功，37/37 Gradle actions 实际执行。日志 `android/.gradle/v41-integration-build.log` SHA-256 `e5c3f5a435bfd8d41bc3badc73fa65d192e88acb4b236299f2157f6962d11fb8`。编译输出有 `LinearProgressIndicator`、`SOFT_INPUT_ADJUST_RESIZE` API 弃用警告，无编译错误。APK SHA 在构建后复核稳定。

从当前完整构建产生的 `debug` / `debugUnitTest` JVM classes 实际执行八个 `main` 入口，均退出码 0；日志 `android/.gradle/v41-integration-jvm-checks.log` SHA-256 `ad7d775c2f9b3bdb0f07bd57ac460aecf9b801dfd97ce511f92fd8eca65e8045`：

| 检查入口 | 结果 |
|---|---|
| BackupRestoreCheckKt | 24 项通过 |
| RecipeInputCheckKt | 退出码 0；当前入口不打印数量 |
| MealUiStateCheckKt | 13 项通过 |
| MealDateCompatibilityCheckKt | 8 项通过 |
| CatalogCompatibilityCheckKt | 12 项通过 |
| PlannerModelsCheckKt | 14 项通过 |
| PlannerTransactionsCheckKt | 25 项通过 |
| TransferSnapshotCheckKt | 7 项通过 |

## 06 证据复核和差异

重建前 APK 与 [06 报告](v41-android-personal-refine-2026-12-16.md)登记的指纹相符。`RecipeDomain.kt`、`PrivateRecipeRepository.kt`、检查脚本和 JVM 日志指纹匹配。`AppScreens.kt` 在报告中多写了一个十六进制字符（65 位），`RecipeInputCheck.kt` 的指纹与当前文件不同。06 引用的 `v41-personal-build-final.log` 显示构建成功，6 项执行、31 项复用，与报告的 5/32 及日志指纹不符。插件解析失败属于更早的 `v41-personal-build.log`。07 采用上方重新构建和实际运行八个入口的结果。

因此，06 的交付范围可以结合当前代码、重建与独立 JVM 复跑确认；原报告中的所有源码/日志输入并未逐项绑定。此轮新来源清单绑定当前完整 Android `app/src` 与候选 APK，但不追认历史日志指纹为一致，也不能重建旧 APK 的来源链。

## 设备与功能集成边界

本轮在 ADB 列表确认 `emulator-5554` 属于专用 `v41_g_refine` Android 35 隔离 AVD 后，清理该 AVD 中 `com.yirenshi.meals` 应用数据，安装候选 APK，并将设备内 `/data/app/.../base.apk` 拉回 `android/.gradle/v41-integration-installed.apk` 核对 SHA-256 一致。未操作其他设备或用户资料。

冷启动展示欢迎页；选择“开始使用”进入今日。按 UI 层级定位完成：食谱离线目录及菜谱详情、手撕包菜加入本餐、采购页按提示刷新清单、核对目录中 12 种食材并逐项勾为已买、进入烹饪页、展开本餐食材核对区（共 12 项，首屏可见项显示已买）、步骤从 1/4 到 4/4、完成页记录 1 道菜/1 次，统计页显示“完成自炊 1 餐 · 1 个记录日”。本次 `shredded-cabbage` 的 12 项经随包 JSON 核实，均为配方中的不同真实食材。结束时抽查最近 3000 行 logcat，未见 `FATAL EXCEPTION` 或本应用 ANR。设备证据索引列出 18 张 PNG、29 份 XML 和 1 个回读 APK 的路径、大小和 SHA-256：`android/.gradle/v41-integration-evidence-index.json`，该索引 SHA-256 `3664c3b6e572b002b3836665a5ec0dac0e438df040bf6f8c3a26d88d2823661e`。结束时已清理该隔离 AVD 的 `com.yirenshi.meals` 数据并关机。

该流程是一次虚构离线验收记录；未输入真实账号、私人菜谱/照片、健康数据或连接 Backend。本机证据位于 Git 忽略目录，克隆仓库后仅能查看报告。

| 范围 | 当前结论 |
|---|---|
| 03 B 批、04 D 批、05 E 批既有报告所列源码/构建/JVM/隔离 UI 范围 | 引用对应批次与 APK 限定证据；本次候选只执行下列离线主链路冒烟，不外推为全量复测 |
| 06 G 批源码与 JVM | 当前源码、完整候选构建及相关 JVM 入口已复核；登录/账号个人菜谱/照片设备流程未验 |
| 今日→选菜→采购→连续烹饪→完成→统计（本包未测中断续做） | 当前候选已在 Android 35 隔离 AVD 冒烟；安装回读同 SHA，主流程截图/XML 已留存；0 FATAL / 0 App ANR |
| 设置、生活/计划、备份/恢复关键交叉入口 | JVM 有部分模型/事务覆盖；本候选 UI 未验 |
| 认证来源返回、个人菜谱编辑/步骤小节往返、照片失败恢复 | 当前候选 UI 未验；真实账号/服务也未验 |
| 暗色、360dp/大字号、420dp、系统返回、键盘/TalkBack | 本候选设备未验 |
| 旧版 1.3→2.0 完整安装升级、真实权限/通知/Health、服务部署 | 不在本次本机核验内，仍待相应验收 |

没有新确认 P0/P1；本次未覆盖的个人菜谱、显示适配、真实设备/权限等场景仍不能据此排除问题。06 会话先前遇到 AVD ANR/ADB 掉线，本次 `v41_g_refine` 冷启动成功并完成受限冒烟；这只证明本次目标下可运行，不否定历史环境阻塞记录。

## 跨端与试用门槛

本轮只对 Android 目录进行了重建和指纹清点，没有冻结 Web、Backend、HarmonyOS HAP、设计源稿与候选版本的共同来源清单。HarmonyOS 当前兼容设备阻塞仍按 [本机复核](v41-harmony-recheck-2026-12-17.md) 记录；Web 和 Backend 自动化结论按 [QA 索引](README.md) 原报告限定范围引用。故本报告不将“跨端候选冻结”或“一周真实试用准入”标为完成。

后续恢复顺序：为当前候选补测 06 账号个人菜谱/照片，以及深色、窄屏/大字号、返回、IME/TalkBack；必要时补实体设备、权限和真实服务验收 → 按结果处理 P0/P1 并定向复测 → 再讨论 Android 试用准入。HarmonyOS 仍需 API≥24 兼容设备和可追溯 HAP；跨端候选还需建立覆盖各端输入树与构建产物的共享冻结清单。
