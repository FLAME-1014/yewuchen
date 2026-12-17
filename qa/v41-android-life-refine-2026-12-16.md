# V41-AND-04 Android 生活与计划页改进

状态：D 批限定范围的源码、构建、回归和隔离 Android 35 UI 复测已交付。没有确认本批引入的 P0/P1；这不代表 A–G 全量集成或实体设备验收完成。

## 变更范围

本轮基于 HEAD `8569eccf0d44a10878c6592d4824ee987d573fb3` 的未提交工作树。起点为 B 批 APK `95215b8e78fac03637a1a6ace0c6644ce63b57c70645b204d0cc24e92bb3e230` 及 94 个 src 文件指纹。与该起点逐文件比较，本批修改 Agenda.kt、AppScreens.kt、MealsViewModel.kt、PlannerModels.kt、PlannerUi.kt、SettingsScreen.kt、TodayShoppingScreens.kt 共 7 文件，新增 PlannerCalendar.kt、PlannerForms.kt、PlannerTransactions.kt、PlannerUndoBar.kt 与 PlannerTransactionsCheck.kt 共 5 文件，无删除。最终 99 个 src 文件指纹、构建配置、设计依据、日志与 28 组证据指纹记录于 验证清单（本机 `android/.gradle/v41-life/verification-manifest.json`），可运行 `python android/.gradle/v41-life/verify_delivery.py` 重算。本轮产品源码仅改 Android；另生成本机忽略的 QA 证据和本报告，工作区此前批次的其他未提交内容未重置。

- 今日页增加当天状态入口；状态、单次计划和系列表单对未保存草稿提供继续填写或放弃离开的保护。写入成功后才关闭表单，写入失败保留输入。
- 单次删除先确认，并在 8 秒内提供跨页撤销。系列删除确认显示实际完成/跳过数量；撤销仅恢复触及的系列、记录和计划，并核对目标及系列历史版本，避免覆盖其他记录。删除系列不删除独立改期单次计划。
- 撤销条展示剩余秒数，期限跨页面切换持续计算。未来日期状态入口及未来手动完成/跳过保持禁用；未来计划仍可安排。周日期条使用横向滚动适配小屏。
- 没有改动 Backend、Web、HarmonyOS、迁移格式或正式设计稿。

## 构建与 JVM 回归

在 Android 目录使用本机 JDK 17、Gradle Wrapper 8.9、Android SDK 35 执行：

```powershell
.\gradlew.bat :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon
```

结果为 BUILD SUCCESSFUL，37 项 Gradle actions 中 6 项执行、31 项为 UP-TO-DATE。最终 APK 位于 android/app/build/outputs/apk/debug/app-debug.apk，SHA-256 为 4f9ab1fb908bc66edc54139ad4d0dfba6ecbb9d96668a2d14e9320345b4ef0cb。从隔离设备拉回的安装 APK 与磁盘 APK 同为该 hash。

JVM 回归通过 `android/.gradle/v41-life/run-checks.ps1` 实际运行 5 个 Kotlin main 检查入口：13 项餐食 UI 状态、14 项计划日期边界、25 项计划事务/撤销、8 项餐食日期兼容和 12 项目录兼容，共 72 项。`compileDebugUnitTestKotlin` 只证明测试源码编译，实际执行结果来自该 JVM 脚本，不等同于运行了 Gradle `test` 任务。计划事务用例覆盖期限边界、目标与系列历史冲突、仅恢复触及 ID、无关数据保留和改期并存。证据见 构建日志（本机 `android/.gradle/v41-life/final-build.log`）、JVM 日志（本机 `android/.gradle/v41-life/final-jvm-checks.log`）及检查脚本（本机 `android/.gradle/v41-life/run-checks.ps1`）。

## 隔离 UI 复测

设备为 Android 35 x86_64 AVD v41_p1_fix（emulator-5586），只使用虚构资料。表格中的最终日志均对应上述最终 APK。

| 场景 | 结果 | 最终证据 |
| --- | --- | --- |
| 当天状态入口、空表单、分数选填、顶栏/系统返回、继续填写、放弃、重新打开、保存及撤销到期 | 通过 | state-final.log；D01–D04 |
| 单次计划草稿保护、删除取消、确认删除、跨页撤销 | 通过 | singles-retry-final.log；D05–D07 |
| 系列草稿保护、按完成/跳过数量确认、取消/删除/撤销、保留独立改期计划、8 秒到期 | 通过 | series-final.log；D08–D11 |
| 本机写入拒绝时保留输入与数据、恢复权限后原表单重试保存 | 通过 | failure-final.log；D12–D13 |
| 未来状态入口与手动完成/跳过禁用、未来重复计划仍可新建 | 通过 | future-final.log、future-habit-controls-final.log；D14–D16 |

android/.gradle/v41-life/final-evidence/ 共 28 组三件套（PNG、XML、JSON 共 84 个文件），涵盖 390dp 浅色/深色、360dp 字号 1.3 和 420dp。独立核对确认每个 JSON 记录的 APK SHA、设备序列号及 PNG/XML SHA-256 与磁盘一致。代表截图显示 360dp 大字号下日期条保留横向滚动，状态表单与系列删除确认内容和主动作可见。

最终数据断言确认夹具中的 1 条饮水记录、目标、2 个收藏和 1 条餐食记录保留；该夹具的采购篮为空、烹饪快照为 null，断言仅证明这些值未变化，未实际复测非空采购或正在烹饪的快照。JVM 另验证了撤销不覆盖无关采购篮和状态，但不能替代完整续做 UI 回归。失败重试用例将测试目录权限恢复为 `700`；结束时已清除隔离 AVD 内应用测试数据并关闭该 AVD，收尾 `adb devices -l` 无连接设备。

## 对原缺陷的限定结论

| 原运行报告条目 | 本批结论 |
| --- | --- |
| P2 第 1 项：未保存草稿静默丢失 | 状态、单次、系列表单的继续/放弃及重新打开路径已验证，限定范围关闭 |
| P2 第 2 项：单次删除无确认和撤销 | 确认、取消、删除、跨页撤销已验证，限定范围关闭 |
| P2 第 3 项：有历史系列不能删除 | 实际历史计数、确认删除、恢复历史、保留独立改期及到期已验证，限定范围关闭 |
| P2 第 10 项：当天状态入口难找 | 今日页前部直接进入状态表单已验证，限定范围关闭 |
| P3 第 1 项：D 小屏日期/清空/周月复盘断行 | 日期和评分控件已调整并检查 360dp/1.3 图；原日历弹层的周月复盘按钮未单独复测，整项保留部分待验 |

撤销冲突、同日改期与原系列并存主要由 JVM 验证，本轮没有设备端并发冲突注入或同日改期全过程截图。状态删除保护已有源码，未单独走设备 UI；月历弹层、旋转/进程重建草稿恢复、系统 IME 长文本滚动亦未逐一复测。新 APK 没有重跑 A–G 全量和旧 1.3→2.0 安装升级；此前 AND-CATALOG-01 与其他批次结论保留各自原版本和范围。

## 工具瞬态与剩余验收

复测期间 UiAutomator 曾返回空 root node，早期还观察到自动化服务重复注册；`singles-final.log` 保留一次最终重试前的入口查找失败，不代表完整保存了所有失败尝试。脚本补充页面状态判断和切换等待，补齐失败重试所需的先行状态夹具后，在同一 APK 上取得表内通过结果；最终单次证据以 `singles-retry-final.log` 为准。最终 crash buffer（本机 `android/.gradle/v41-life/crash-final.log`） 含 AVD 自带 `com.google.android.bluetooth` 的 HCI 启动 SIGABRT，未含 `com.yirenshi.meals` 崩溃记录；不能把系统蓝牙崩溃或空无障碍树当成 App 崩溃。

本次未在实体设备运行，也未覆盖 TalkBack、性能或真实健康服务/通知送达。HarmonyOS、Web、Backend/shared 本批无需改动；原因是此次只修 Android 已确认实现差异，沿用既有数据口径和接口。Design 沿用已批准 V4.1 源稿，未修改。下一张顺序卡为 V41-AND-05（备份恢复预览与提示），共享队列由原中控按报告更新。
