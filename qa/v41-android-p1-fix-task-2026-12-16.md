# Android P1 修复与定向复测

状态：源码、构建及 Android 35 隔离模拟器定向复测完成。AND-REM-01、AND-DATE-01/02、AND-MEAL-DATE-01 共 4 项 P1 发现、3 个修复批次已在本报告限定范围关闭。唯一 Android 写入者仍由当前会话承担；这不表示原 A–G 的 P2/P3 视觉差异或实体设备验收全部完成。

## 范围与依据

来源：[集成结论](v41-android-visual-integration-2026-12-16.md)。优先级 P1，共 4 项发现、3 个修复批次。目标是提醒入口可使用、未来记录受限制、可安排餐日并提前采购。

仅修改 `android/` 与本任务 QA 文档；共享推进计划和 QA 索引交原中控更新。保持 applicationId、Kotlin 2.1.10、AGP 8.7.2、Gradle 8.9、SDK 35。无需 Backend API、shared 迁移格式、其他端或设计源稿变更；生活/健康资料继续只存本机。不重画 A–G、不新增云同步、不用真实账号或设备资料。

## 验收

| 批次 | 本地回归 | Android 35 隔离设备路径 |
| --- | --- | --- |
| 提醒 | 完整 Kotlin 编译及 APK 打包 | 设置→提醒可达、长列表滚动、新增编辑保存、浅深、360dp/1.3、返回及共用设置入口 |
| 日期保护 | 今天/过去可保存、未来状态/手动 done/skipped 被拒；未来改期仍生成 skipped 与独立单次；旧未来资料可读取且不计复盘 | 次日状态保存不可用，计划/习惯无法提前完成；今天可记，未来仍可安排与改期 |
| 餐食日期 | 旧无日期 JSON 默认空值、新日期往返、清单重算保留餐日、未来主动作等待、烹饪快照保留日期 | 正常选菜→安排日期→生成/更新采购→买齐；未来禁止开做，改为今天后可做、重启续做、只记一餐 |

补跑受影响的主动作、Planner 与目录兼容 JVM 回归。记录新 APK hash、构建日志与实际截图；旧冻结版图仅支持修复前复现。新源码必须以新包复测后才能关闭 P1。

## 实施记录

第一轮构建日志 `android/.gradle/v41-p1-fix/build.log` 仅作过程记录。日期边界补充修改后的完整构建见 `final-build.log`，`BUILD SUCCESSFUL in 2m 46s`；收尾按同命令离线增量核验见 `verified-build.log`，`BUILD SUCCESSFUL in 38s`，37 项任务均为 up-to-date。冻结 APK 已另存 `android/.gradle/v41-p1-fix/frozen-audit.apk`，不会把旧包截图当成修复验证。

本轮沿用已有 Android 迁移改动，功能修复涉及 `SettingsScreen.kt` 的提醒页有限高度容器、`ReminderScreens.kt` 的窄屏星期布局，`PlannerModels.kt` / `PlannerUi.kt` 的日期写入和交互保护，以及 `LifeData.kt`、`MealsViewModel.kt`、`MealUiState.kt`、`MealActions.kt`、`AppScreens.kt`、`TodayShoppingScreens.kt` 的餐日安排与烹饪链路。新增/调整对应的日期和主动作回归入口。未改其他端、Backend API 或 life-v1。

餐日字段 `scheduledDay` 仅用于本机 Basket / Kitchen，默认 null；旧无日期 JSON 沿用即时用餐逻辑。清单重算保留餐日，开做前再次检查餐日、买齐及目录版本；快照保留餐日，完成按同一餐 ID 去重。未来状态及单次/系列手动完成、跳过在 UI 与模型写入边界同时受限；改期仍可原子记录原日 skipped 和新单次安排，旧未来资料保持可读并排除在复盘计数外。

## 最终版本与本机检查

- 工作区 HEAD：`8569eccf0d44a10878c6592d4824ee987d573fb3`，含本轮及其他端既有未提交改动；HEAD 不能独立代表交付。93 个 Android src 文件指纹和本轮证据清单位于 `android/.gradle/v41-p1-fix/verification-manifest.json`。
- APK：`android/app/build/outputs/apk/debug/app-debug.apk`；SHA-256：`285339fa06eb0e446c41d9d51d7471da10c45c8a272bcd0c21a1d7a6a29d63d1`。已从模拟器安装路径读回 base.apk 核验，与磁盘包逐字节 hash 一致。
- 构建环境：Windows / `D:/jdk`，Gradle 缓存 `android/.gradle/v41-build-home`，保持 Kotlin 2.1.10、AGP 8.7.2、Gradle 8.9、SDK 35。在 `android/` 执行 `./gradlew.bat :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon --offline`，退出码 0。仅两处既有 LinearProgressIndicator 弃用警告，无编译错误。
- JVM：`android/.gradle/v41-p1-fix/run-checks.ps1` 运行已编译的四个检查入口；`jvm-checks.log` 记录主动作 13 场景、日期边界 14 断言、餐日兼容 6 断言、目录兼容 12 场景，合计 45 项检查通过。这里区分测试源码编译和 JVM 实际执行，不声称运行了 Gradle test 任务。
- `git diff --check -- android qa/v41-android-p1-fix-task-2026-12-16.md qa/v41-android-visual-integration-2026-12-16.md` 通过；仅有已有文件换行转换提示。

## 隔离 Android 35 运行结果

设备为新建 `v41_p1_fix` / `emulator-5586`，只使用虚构夹具；设备日为 2026-12-16，未来场景选择 2026-12-17。共 29 组 PNG / XML / JSON 证据，全部核对图像、树及 APK 指纹；位于 `android/.gradle/v41-p1-fix/evidence/`。尺寸 390dp 浅深、360dp 字号 1.3 和餐日等待态 420dp 分别记录；没有把这些定向状态称作新包完整 A–G 复验。

| P1 | 新包实际路径和结果 | 证据 |
| --- | --- | --- |
| AND-REM-01 | 设置→提醒正常进入；新增、保存、编辑和返回通过。18 条禁用提醒夹具在 360dp/1.3 与 390dp 深色可滚动到底并打开表单，末条改成活动后保存成功；随后恢复原提醒文件。健康、数据与同步、隐私与数据、使用规则均能进入和返回 | `reminders-run.log`、`reminder-extended-run.log`、`reminder-extended-result.json`；E-reminders / E-reminder-form / E-long-list / E-related 图组 |
| AND-DATE-01/02 | 次日状态保存、单次及习惯完成/跳过禁用；尝试点击后持久化未改变。未来单次改期仍产生原日 skipped 与新待办；今天状态正常保存。健康与收藏保持 | `dates-final-run.log`、`date-result.json`；D-future-actions-disabled、D-future-state-blocked 各尺寸、D-today-state-saved |
| AND-MEAL-DATE-01 | 正常选菜→安排次日→生成采购→买齐，次日开做不可用；改为今天后开做、进入第 2/3 步，强停重启仍在第 2 步；续做到完成仅记一餐，ID/日期正确，再次重启没有重复，健康/收藏/计划/系列/实例/状态保持 | `meal-run.log`、`meal-finish-run.log` 的已完成前段，以及补充成功的 `meal-completion-run.log`、`meal-result.json`；B-recipe-meal-planned、B-future-ready-blocked、B-scheduled-kitchen-resumed、B-meal-completed-once |

`meal-run.log` 和 `meal-finish-run.log` 保留了两次自动化定位中断：重启后未切到采购页导致查找餐日失败，以及 UiAutomator 暂态空根节点导致按钮查找不一致。后续从实际持久化第 2 步继续，未重建夹具或覆盖前段结果；完成链路由 `meal-completion-run.log` 与最终持久化文件补证。树读取也偶见 `null root node`，重试后成功；这些日志不作为应用崩溃。

最终 crash buffer 已保存 `logcat-final.log`，没有本应用进程崩溃记录；存在模拟器 Bluetooth 系统进程启动崩溃，不能宣称整台模拟器 crash buffer 为空。

## 关闭范围和剩余事项

上述 P1 在修复包、四组 JVM 回归及隔离模拟器定向路径内关闭；AND-CATALOG-01 保持原范围关闭，12 项目录兼容已随本轮受影响源码复跑通过。新包未重新执行原 1.3→2.0 全套安装升级夹具，不将旧包的完整升级证据迁移声称为新包实测。

原 A–G 报告的 P2/P3 继续排队，含 B 推荐/详情/烹饪布局、D 表单返回、E 备份呈现和 G 分页/照片状态。360dp 大字号采购长提示仍需滚动查看，不能据等待按钮验证认定该页视觉已全对齐。真实通知送达、健康授权、线上账号/服务、实体机、TalkBack、系统文件与跨端迁移往返仍未完成。共享主计划和 QA 索引由原中控维护。
