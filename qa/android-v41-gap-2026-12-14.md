# Android 与 V4.1 基线差异核对

2026-12-14。对象为当前未提交工作树，HEAD 为 `8569ecc`，不是该提交本身的验收结果。本轮只检查源码、资源和既有日志，不修改 Android 实现，不安装或重新构建。Android 按用户决定暂缓处理；以下作为恢复工作的依据。

## 当前结论

Android 已接入 V4.1 浅深色板及部分页面、业务流程，但品牌配置和页面结构仍有确定差异，不能标为“A–G UI 全部对齐”。纯 JVM 回归不覆盖 Compose 渲染；没有当前工作树的 APK 与设备截图对照结果。鸿蒙及 Web 的结果不能替代 Android 验收。

## 已确认差异

| 编号 / 优先级 | 现状与源码证据 | 影响与恢复后的验收方式 |
| --- | --- | --- |
| AND-V41-01 / P2 | [strings.xml](../android/app/src/main/res/values/strings.xml) 第 3 行 app_name 仍是“一人食”；[AndroidManifest.xml](../android/app/src/main/AndroidManifest.xml) 第 8–11 行 application 未配置 icon/roundIcon；当前 res 无 mipmap 或 adaptive icon 资源。鸿蒙 [名称资源](../app/AppScope/resources/base/element/string.json) 为“贪狼化忌”，[app.json5](../app/AppScope/app.json5) 已引用 layered_image。 | 当前源码没有统一桌面名称和正式应用图标。恢复后适配 Android 启动图标资源和安全区域，在启动器核对名称、图形及不同遮罩；保持 applicationId 和本机数据归属。 |
| AND-V41-02 / P2 | [AppScreens.kt](../android/app/src/main/java/com/yirenshi/meals/AppScreens.kt) 的 TodayScreen 第 497 行先插入 health，再显示菜谱；第 505 行在菜谱下使用“生成采购清单”。批准稿 [prototype.js](../design/v4/quiet/prototype.js) 第 75–95 行前部为菜谱/采购摘要，第 110–117 行按状态在滚动区外显示主动作；鸿蒙 [Main.ets](../app/entry/src/main/ets/pages/Main.ets) 第 1181–1192、1331–1334 行已有独立底部动作区。 | 内容顺序和主动作位置尚未对齐。恢复后按真实餐次核对“去选菜 → 去采购 → 开始做/继续烹饪 → 完成后查看”，验证长内容滚动时的动作可发现性；保留 Android 返回、窗口和键盘安全区域。 |
| AND-V41-03 / P2 | [AppScreens.kt](../android/app/src/main/java/com/yirenshi/meals/AppScreens.kt) 第 812 行采购左右边距为 16dp，第 863–872 行数量和单位为同一 Text；第 422–430 行使用 NavigationBar 默认选中样式，图形由第 876–915 行 Canvas 绘制。[SharedComponents.kt](../android/app/src/main/java/com/yirenshi/meals/SharedComponents.kt) 的 PrimaryAction 和 ContentCard 沿用默认按钮形状与通用卡片。 | 改色板不足以证明页面对齐。恢复后核对数字/单位层级、边距、主按钮形状及四 Tab 图形和状态。使用原生 Compose/Material 行为实现批准的视觉层级；Material 组件本身不是缺陷。 |
| AND-V41-04 / P2 | [TransferSettings.kt](../android/app/src/main/java/com/yirenshi/meals/TransferSettings.kt) 第 99 行仍导出“一人食生活迁移-v1.json”，设置内完整备份已使用“贪狼化忌备份.json”。 | 同类品牌文案遗漏。恢复后统一可见文件名，保持 life-v1 内容、版本和三端兼容性。 |

## 需要保留的准确判断

- [AppTheme.kt](../android/app/src/main/java/com/yirenshi/meals/AppTheme.kt) 已分别定义 V4.1 暖纸与深色方案；V3Theme/V3Colors 是遗留命名，不能据此判定整个 Android 仍是 V3。
- Android [welcome_app_icon.png](../android/app/src/main/res/drawable-nodpi/welcome_app_icon.png) 与鸿蒙 [startIcon.png](../app/entry/src/main/resources/base/media/startIcon.png) 逐字节相同，均为 24,274 字节，SHA-256 均为 `407A7CDDC77B99BC842A1C0CA29CC4105F3DC7CCBB8498C65918877B65DB7046`。本轮已查看图片，不能称为“旧欢迎图”。页面图片与桌面启动图标是两个配置入口。
- 既有 `android/.gradle/fg-final-build.log` 记录 Gradle 8.9 下载连接被拒；本轮未找到 `android/app/build/outputs` 下的 APK/AAB。此前 Gradle 8.13 离线缺插件及 SDK 35 缺失沿用历史记录，未在本轮重试。
- 缺少本机新 APK 不能证明设备安装的是旧版。安装包来源和与工作树的对应关系尚未核实，不把“旧安装包”写成确定根因。
- F/G 的草稿归属、照片暂存及保存重试回归仍保留原覆盖范围，不扩展为 A–G 视觉通过。

## 跨端影响与恢复顺序

| 端 / 目录 | 本轮结论 |
| --- | --- |
| Android | 品牌和页面差异已确认；实现与构建按用户决定暂停。 |
| HarmonyOS | 当前资源及 Main 页面作为对照；无需改动。 |
| Web | 本轮未审计其视觉，无需为 Android 差异改动。 |
| Backend / shared | 已确认问题无需改 API、账号隔离、本机存储或迁移协议。 |
| Design | 已批准 V4.1 源稿有效，无需重画或重复评分。 |

恢复后先统一品牌入口与文案，再按批准源稿逐页核对层级、组件和主动作，随后恢复环境并生成可追溯 APK。最终以同数据状态的原生设备/模拟器截图比较浅深色、窄屏、大字号、键盘和返回，完成后再标为视觉对齐；不能只修构建或换色板就关闭差异。

## 本轮验证

核对 XML 名称/图标声明、资源目录、上述源码与批准稿位置、图片 SHA-256 和既有失败日志；对本报告和计划/索引做文档检查。未重跑已通过且未改动的 JVM、鸿蒙或 Web 测试，未执行 Gradle、SDK 安装、后端服务、设备或真实账号操作。
