# V41-AND-06 Android 个人菜谱元数据与步骤分节对齐

状态：G 批 Android 源码、完整 APK 构建及六个相关 JVM 检查已交付限定范围。候选 APK SHA-256 为 290d631ebe91e635f0236458a1ef20bb28669d08a84b9c2e199f6883bb41b2a5。Android 35 隔离运行 UI 验收受 AVD 系统稳定性及 fixture 登录无法完成阻塞；没有采集有效 G 交互截图，不声称未运行的 UI 保存/重开路径通过。没有确认 G 批新增 P0/P1。V41-AND-07 尚未开始。

## 范围和实现

本批只修改 Android 实现及独立回归：AppScreens.kt、RecipeDomain.kt、PrivateRecipeRepository.kt、RecipeInputCheck.kt 与既有本机检查 runner run-checks.ps1。没有改变服务 API 或数据格式，没有修改其他端、backend、shared、正式设计稿或中控文件。

复用现有 V4.1 暖纸色 Android 主题和 Jetpack Compose / Material 组件。菜谱列表行、私有详情和导入核对显示已保存的餐次与难度；缺失值分别显示“餐次未填写”“难度未填写”，未知服务端枚举不臆造标签。详情与导入核对按步骤显示已有非空分节名。手动编辑和导入草稿编辑的每个步骤都有可选小节名输入；空小节会在保存时规范化为空，超过 60 字的分节由确认校验拒绝。

编辑表单顺序按批准稿调整为菜名、分类、原方份数与用时、难度、餐次、照片、食材、步骤、来源。难度标签改为“未填写、简单、适中、较难”。个人详情底部突出采购主动作，编辑和删除作为次级动作；删除仍需确认。保存复用现有 difficulty、mealSlots、steps.section 字段，不更改 JSON/API 契约。

## 构建与自动回归

环境：本机 JDK 17、Android SDK 35、Kotlin 2.1.10、AGP 8.7.2、Gradle Wrapper 8.9，复用隔离缓存。执行：

android/gradlew.bat -p android :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon --offline

结果 BUILD SUCCESSFUL，37 项 Gradle actions 中 5 项执行、32 项 up-to-date。日志 android/.gradle/v41-personal-build-final.log SHA-256：e471d0a2823f4de7a6c423ae6fdd8c68394c974fb7bef31976f9d0fec195fbb。APK 位于 android/app/build/outputs/apk/debug/app-debug.apk，SHA-256：290d631ebe91e635f0236458a1ef20bb28669d08a84b9c2e199f6883bb41b2a5，大小 13,579,210 bytes；这是 06 当前候选，不是 05 的验证包。

从当前 debugUnitTest 编译产物实际运行六个 JVM 入口，全部退出码 0：BackupRestoreCheckKt 24 项备份恢复/健康预览断言；RecipeInputCheckKt 难度与餐次映射、缺省/未知值、分节往返、空白规范化及长度/非法枚举拒绝；MealUiStateCheckKt 13 项；MealDateCompatibilityCheckKt 8 项；CatalogCompatibilityCheckKt 12 项；PlannerModelsCheckKt 14 项。结果日志 android/.gradle/v41-personal-jvm-checks.log SHA-256：fc4eeb78a2a593c5d7381bdce7f3a39821eab17479234d12c69fbc8d9de5f607。compileDebugUnitTestKotlin 仅编译测试源码，实际 JVM 结果来自 Java runner，不等同于 Gradle test。git diff --check 对本批文件通过。

## 隔离设备验收

目标为用户确认的隔离 Android 35 AVD emulator-5554、包名 com.yirenshi.meals。一次早期 G 开发候选的安装尝试返回 `PackageManagerInternal.freeStorage` 空引用 NPE；源码调整后重建了最终冻结 APK，但 AVD 已掉线，最终 APK 没有安装成功/回读 hash 的记录，故本报告不将早期异常归因于最终候选。AVD 冷启动先后出现 System UI、Bluetooth、Pixel Launcher 无响应；重启后仍出现系统层弹窗，随后 adb 设备连接掉线。没有发现 `com.yirenshi.meals` 的 FATAL EXCEPTION。loopback fixture 曾正常响应 catalogue 路由；fixture 进程重启会清空内存注册状态，虚构 QA 用户重新注册返回 201。地址设置 UI 显示 `http://10.0.2.2:3001`，但经过键盘切换/提交仍未建立稳定成功登录会话，也未成功导航到 G 页面。G 批 UI 流程没有完成。

因此列表、详情、导入核对、手动新增/编辑、小节往返保存后重开、删除/采购底部动作、浅深主题、360dp/1.3 和 420dp 均未通过设备验收，且本批没有任何有效 G PNG/XML/JSON 证据。源码和 JVM 检查不能替代设备 UI 证据。

## 05 保全与源码指纹

05 冻结 APK SHA-256 c5263ec88ccc73c15a1287764bbeaa8c71019021c71fa0efc4bf0a7ff14b080b；05 构建日志 SHA-256 68db7e2989f65047d234be1ba9f59074fdaa93f59c00c1f9fab9d0e1aa82580e；05 JVM 日志 SHA-256 fc6b11ce56a54bfb9b528194a498a5148abea50d8ba380b169d304f99f44d032。05 文件与旧证据未重写。G 候选安装回读未取得，因为 AVD 连接在测试过程掉线。

G 源码冻结 SHA-256：AppScreens.kt 64c7e9dad0e4c92c78f7b4489baaf565b7d111c2ead69180847fb5daee4886e94；RecipeDomain.kt 368dd7200a3f26789910f3aa5d05934daf7488fef5464d83eef7d0f2c27c6c52；PrivateRecipeRepository.kt 7d27412cdcc179c1756c5a11b984b3db16ffcd68447fb05ca69fceddb5e73f8f；RecipeInputCheck.kt c0e24ebeefd47809b589bfa2e308a776663f2e61c99e4341311d79d169d97e87；run-checks.ps1 6bde6054154b54ed06bad94091a3715da22bde0fe07c4047965f40ee127fde0d。

## 中控交接

V41-AND-06 的源码冻结、完整构建及 JVM 回归已交付，设备 G UI 验收阻塞见本报告。当前候选 APK SHA-256 为 290d631ebe91e635f0236458a1ef20bb28669d08a84b9c2e199f6883bb41b2a5。05 的 APK/hash/测试证据保持原样。V41-AND-07 尚未开始，本会话不会启动集成；请中控汇总 03–06 后再派发一次 07。本会话没有修改共享推进计划或 qa/README。
