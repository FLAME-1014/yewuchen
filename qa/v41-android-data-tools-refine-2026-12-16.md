# V41-AND-05 Android 恢复预览与健康提示

状态：Android 源码、完整 APK 构建、24 项本机 JVM 断言及本报告列明的最终包隔离设备场景已完成限定范围验证。未确认本批新增 P0/P1；原 P2 健康计数/文件名问题按本批范围关闭。最终包设备验证覆盖配置重建恢复预览、健康/迁移预览、同一合并预览中的本机日志变化拦截、刷新和取消保护；尚有写入拒绝、v1/v2 最终包提交及真实服务/权限等设备缺口。

## 范围与实现

本批实现仅修改 `android/`；独立报告为本文件，本 owner 顺序卡同步更新。依据 D 批报告所记 HEAD `8569eccf0d44a10878c6592d4824ee987d573fb3`、D 批 APK SHA-256 `4f9ab1fb908bc66edc54139ad4d0dfba6ecbb9d96668a2d14e9320345b4ef0cb` 与 99 个 Android src 指纹开始，逐文件基线无差异。变更 10 个文件：新增 `BackupRestorePreview.kt`、`TransferSnapshot.kt`；修改 `HealthStorage.kt`、`ReminderEngine.kt`、`MealsViewModel.kt`、`SettingsScreen.kt`、`DeviceHealthReader.kt`、`DeviceHealthSettings.kt`、`TransferSettings.kt`、`BackupRestoreCheck.kt`。无 API 或迁移格式变更，未触碰其他端、正式设计及 shared。

完整恢复预览将候选、比较数据、文件名/时间、健康日志磁盘 SHA-256 revision、提醒规则/待处理实例及确认状态保存在同一 ViewModel 状态中，支持 Compose 配置重建后继续当前预览。提交仍核对实时内存资料、磁盘 revision 和提醒状态；真实变化使旧确认失效。v1–v3 不含提醒时保留本机规则与实例；v4 规则恢复为暂停并清空待处理/snooze。写入失败保留候选供重试，损坏日志仍可由完整备份恢复。健康提示按过滤、去重后的睡眠/运动实际计数，明确排除饮水；文件名和摘要可换行并滚动。

## 构建与 JVM 检查

环境：JDK 17、Gradle Wrapper 8.9、Kotlin 2.1.10、AGP 8.7.2、Android SDK 35。执行：

```powershell
android/gradlew.bat -p android :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon --offline
```

结果 `BUILD SUCCESSFUL`，37 项 Gradle actions 中 5 项执行、32 项 up-to-date。日志见 final-build.log（本机 `android/.gradle/v41-data-tools/final-build.log`），SHA-256 `68db7e2989f65047d234be1ba9f59074fdaa93f59c00c1f9fab9d0e1aa82580e`。APK 当批本机构建输出 `android/app/build/outputs/apk/debug/app-debug.apk` SHA-256 为 `c5263ec88ccc73c15a1287764bbeaa8c71019021c71fa0efc4bf0a7ff14b080b`；在 emulator-5586 安装后通过 `pm path` 拉回的 APK 与磁盘文件 hash 一致。

`android/.gradle/v41-data-tools/run-checks.ps1` 在当前构建字节码上实际执行 `BackupRestoreCheckKt`，输出 `24 backup restore and health preview assertions passed`。它不是 Gradle `test` 任务；Gradle 仅编译测试源码。断言覆盖旧版本范围、同 ID 内容修改、日志内存/磁盘 revision 冲突、提醒实例变化、刷新重置确认、旧备份提醒保留、健康计数/去水/去重。限定源码的 `git diff --check` 通过，仅有既有 LF/CRLF 提示。

## 最终包设备结果

设备为隔离 Android 35 x86_64 AVD `v41_p1_fix` / `emulator-5586`，资料和文件均为虚构。本节新 PNG/XML/JSON sidecar 均记录最终 APK hash `c5263e…f14b`，侧车内 PNG/XML SHA-256 与文件核对相符。

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| v4 恢复预览于 390 浅色、390 深色、360 字号 1.3 保留当前候选和比较 | 通过 | `E29`–`E31-current-preview-*` |
| 360 大字号勾选后切明暗主题并返回，确认仍可提交 | 通过 | `E32-current-consent-360-large`、`E33-current-consent-after-configuration` |
| v4 确认恢复并读回资料、暂停提醒 | 通过 | `E34-current-v4-restored`；payload 与夹具一致，规则 paused，token/snooze/待处理实例已清空 |
| 取消已确认的 v1 恢复、文件选择器系统返回 | 通过 | `E42-current-v1-ack-cancel`；操作前后 journal/reminder 文件内容未变 |
| 健康混合文件 | 通过 | `E47-current-health-preview-390-light`：睡眠 2 条、运动 2 条，提示不导入饮水 |
| 只有饮水的健康文件 | 通过 | `E48-current-health-water-only-empty`：无睡眠/运动可导入，且提示排除饮水 |
| 健康样例进入迁移预览并取消 | 通过 | `E49-current-health-merged-preview` 显示新增 4、重复 0、冲突 0；取消后没有写入导入条目 |
| 迁移合并预览后，本机日志同 ID 记录变化并提交 | 通过 | `E52-current-transfer-journal-change-blocked` 显示“本机资料在预览后发生变化”及“刷新预览”；变更后的金额保留 |
| 刷新后查看合并候选并取消 | 通过 | `E53-current-transfer-refreshed-requires-confirm` 显示刷新后提示重新核对；取消后日志 SHA 保持不变（记录金额 403） |
| 长文件名 360 大字号 | 通过 | `E50-current-long-filename-360-large`；文件名在窄宽度内换行，弹窗内容可滚动，取消前后数据 hash 不变 |

共 14 组三件套，42 个 PNG/XML/JSON，路径 `android/.gradle/v41-data-tools/final-evidence/`。更早 E01–E23 来自 APK `432537…`，E24–E28 来自 `4f9ab1…`，没有用它们证明最终包通过。

## 未覆盖与下一步

最终包上已在健康迁移合并预览保持打开时，直接改写隔离 journal 中同 ID 记录数值，再点“确认合并所选资料”。页面显示“本机资料在预览后发生变化。刷新预览后请重新核对；旧结果不会提交。”，按钮改为“刷新预览”；磁盘金额 403 未被旧候选覆盖。点击刷新后显示“本机资料已变化，预览已刷新；请重新核对后确认。”，合并数重新显示；随后取消导入，SHA-256 `d3f6063b9c030dc202551ae47a9ba5ad47907f6192253f7876a0a554d271f0f6` 与取消前相同。这项设备端主要冲突阻止/重建预览按本报告范围通过。页面在直接磁盘修改后、用户点提交前未主动切换提示状态；最终提交校验仍拦截了过期合并结果。

最终包下写入拒绝后保留同一候选/确认并重试、v1/v2 端到端恢复、提醒实例变化后的设备拦截/刷新/重确认仍未可靠复测；相关路径由源码检查与 JVM 断言部分支持。真实 Health Connect、通知送达、导出 provider 落盘读回、实体设备、TalkBack、横屏、旋转/进程终止恢复及全量 A–G 均未验证。真实服务和系统权限没有调用。

设备取消健康迁移后，隔离 journal 仍只有 v4 夹具的 1 条 `qa-final-water`，冲突夹具没有被导入。迁移并发测试期间将这条虚构记录从 400 mL 人为增加到 403 mL；记录仅存在于 QA AVD，未接触用户设备或真实资料。完成时已将 AVD 设回 390dp 默认尺寸、字号 1.0、浅色并停止操作；APK 安装 hash 仍一致。

源码 SHA-256：`BackupRestorePreview.kt` `1decac4302d5a0b13c92df53bdc92c7e56fcdac7f1a3e3e901e3dcdf98c9b03e`；`HealthStorage.kt` `466fc7dc58f0843a1e15b591ec54c72b142651f9be2e0d4bb8cc3e6d6f286d18`；`ReminderEngine.kt` `d1cd26533898f248914f41c79d572867c336d2c2add383e8b46b2cd5692e564c`；`MealsViewModel.kt` `57c87d4557177a675a1c6c698742eced4f4ba1460b09c15fe5b42c569695a48a`；`SettingsScreen.kt` `da52e39b12277d742e2541a0f6a88640a7c12c5630414b9547e8ba040b9b8aca`；`DeviceHealthReader.kt` `aed0b19e193369d7ac3e244675bfbd32dcff2b3dd38e82dc7e1820d0bc5423dd`；`DeviceHealthSettings.kt` `dd9b7c916a04bacc8af008151c6fa60e76ce86c02c40e8a2e78cc99c3d54cff5`；`TransferSnapshot.kt` `c6f388e5586d3dce2816ffbe37013ad4da33ee001adc2b26aa0ac4443989c6be`；`TransferSettings.kt` `0326467aff93f51874f40c4561c73ba4994d6d888b2dd1d7034b53ac5068f0b7`；`BackupRestoreCheck.kt` `a07a8bfc3f5125a362c064c0d44153028732ef8aad7b777d4b642f7e79829592`。
