# V41-AND-03：Android 食谱与烹饪对齐交付

状态：本轮源码、完整 APK 构建、47 项 JVM 检查及隔离 Android 35 定向运行验证已交付。原运行报告的 B 批 P2 第 4–6 项（推荐层级、公共详情弹层、烹饪/完成反馈）在本报告列出的范围内修复；不据此认定 Android 全量 A–G、全部异常态或实体设备验收通过。04–06 仍排队，07 保留一次最终候选包集成门槛。

## 版本与真实改动范围

HEAD 为 8569eccf0d44a10878c6592d4824ee987d573fb3，加既有未提交工作树。开工前核对 P1 包 SHA-256 为 285339fa06eb0e446c41d9d51d7471da10c45c8a272bcd0c21a1d7a6a29d63d1，原验证清单 93 个 src 指纹均未漂移。本轮结束对 94 个 src 文件记录指纹，逐文件差异为 5 个修改与 1 个新增，不把 git 相对初始 HEAD 的整端历史差异算成本轮修改。

| 文件 | 本轮作用 |
| --- | --- |
| android/app/src/main/java/com/yirenshi/meals/AppScreens.kt | 推荐及列表去重、首屏筛选压缩、独立公共详情/烹饪/完成路由、列表搜索筛选和滚动的返回保存、采购只读核单及续做动作 |
| android/app/src/main/java/com/yirenshi/meals/MealFlowScreens.kt（新增） | 公共完整详情、1–12 份及确定用量显示、全部步骤、原方补充说明；专注当前步骤及双菜衔接；完成回顾 |
| android/app/src/main/java/com/yirenshi/meals/MealActions.kt | 移除已不用的公共详情对话框；采购中的烹饪摘要只提供回到专注页，不在核单页推进/回退步骤 |
| android/app/src/main/java/com/yirenshi/meals/MealsViewModel.kt | 开做/完成路由、完成餐 ID、绝对份数写入及串行保存上一步；保留原有买齐/日期/目录检查和同餐去重 |
| android/app/src/main/java/com/yirenshi/meals/LifeData.kt | Kitchen 增加默认空列表 groceries，保存本餐采购快照并验证字段；旧 Kitchen 不要求该字段 |
| android/app/src/test/java/com/yirenshi/meals/MealDateCompatibilityCheck.kt | 旧无 groceries 的快照读取，以及新采购快照序列化往返回归，原 6 断言增为 8 |

另更新本地任务卡；运行脚本、构建日志及证据仅在 android/.gradle/v41-next-b/。未改共享计划、QA 索引、正式设计稿、Backend、Web、HarmonyOS、shared 或依赖版本。保持 applicationId 和本机生活/健康资料边界。life-v1 仍只迁移原有类别，不携带 Kitchen；完整本机备份随 LifeData 保存新字段，新版本可读旧缺省快照，未承诺旧版本 App 能读新版本内部备份。

## 实现结果与依据

正式依据是 design/v4/quiet/recipe-review.html、recipes.html、cooking.html、meal-flow.js/css 及原运行报告 B01/B03/B04/B09/B10，沿用 V4.1 浅深令牌、系统字体和 Android 原生日期/返回行为，没有改视觉方向或重新评分。

- 默认显示随包在架目录中的手撕包菜真实主图，下面列表按 ID 去重；有搜索/食材/用时/难度/餐次/收藏条件时不固定插入推荐。15 分钟、新手、收藏在首层，手边食材和更多筛选继续可达。原历史菜及个人菜入口保留。
- 公共详情独立全屏，包含真实照片或缺图占位、原方份数、1–12 份调节、确定用量换算、补充说明、全部做法和来源。已选菜按目标份数写入，清单进入待更新；更新继续保留同名同单位已买量。步骤文字和范围/适量说明保持原文。返回保留列表状态，未增加 Backend 请求。
- 买齐且日期允许后进入独立专注烹饪页；当前步骤和进度优先，上一步、继续、跨菜衔接及暂停/核单可达。只读采购使用本餐已买快照，不用下一餐草稿替换。本餐结束按原 ID 去重并显示实际已存餐食回顾，可回到今日。旧 Kitchen 没有保存采购细节时明确提示缺少明细，保留旧步骤继续做。

## 构建与自动化

最终 APK：android/app/build/outputs/apk/debug/app-debug.apk，大小 13543375 bytes；SHA-256 为 **95215b8e78fac03637a1a6ace0c6644ce63b57c70645b204d0cc24e92bb3e230**。已从隔离模拟器的 pm path 安装路径读回 base.apk，hash 一致。

环境沿用 D:/jdk、Android SDK 35、Kotlin 2.1.10、AGP 8.7.2、Gradle 8.9；Gradle 缓存为 android/.gradle/v41-build-home。根目录执行：

    $env:JAVA_HOME='D:/jdk'
    $env:GRADLE_USER_HOME=(Resolve-Path android/.gradle/v41-build-home).Path
    & android/gradlew.bat -p android :app:assembleDebug :app:compileDebugUnitTestKotlin --no-daemon --offline

最终日志 final-build.log 为 BUILD SUCCESSFUL in 1m 12s，37 项任务，退出码 0。包含一处本轮进度条及既有进度条 API 的弃用提示，无编译错误；没有降级或改框架绕过编译。

执行现有 android/.gradle/v41-p1-fix/run-checks.ps1，结果另存本轮 final-jvm-checks.log，退出码 0：主动作 13 场景、日期边界 14 断言、餐日/快照兼容 8 断言、目录兼容 12 场景，共 47 项。这里分别记录测试源码编译与 JVM 实际执行，未声称运行 Gradle test 任务。

限定 android 和本轮 QA 文件的 git diff --check 通过；已有部分文件有 LF/CRLF 转换提示，无空白错误。收口时未变源码范围不重复构建或全量 A–G 检查。

## 隔离 Android 35 运行结果

使用本会话专有 v41_p1_fix / emulator-5586，虚构健康、收藏和生活计划夹具；通过 install -r 安装新包，没有操作真实安装或账号。Wi-Fi 与移动数据在隔离 AVD 禁用，公共食谱/采购均在离线包上运行。设备当地日为 2026-12-16，未来用餐日为 2026-12-17；截图中时间为设备时间，不换算成用户时区时间。

实际显示 Override size 为 1170x1920 / 480dpi（390dp 宽、640dp 高），窄屏为 1080x1920 / 480dpi（360dp）且字号 1.3，另测 1260x1920（420dp）；配置工具请求的较高高度被模拟器限制为 1920，按实际元数据记录，不标为 844dp 高设备。

共 **32 组 PNG / XML / JSON**，所有图像、树和 APK hash 均已核对；32 组全部来自最终候选包。路径为 android/.gradle/v41-next-b/final-evidence/；源文件指纹及证据清单为 verification-manifest.json。evidence/ 中首轮图片来自中间包，仅作历史过程，不计入这 32 组。

| 场景 | 实际结果 | 最终包证据 / 日志 |
| --- | --- | --- |
| 默认推荐与独立详情 | 推荐真实且默认列表去重；详情独立显示，退出详情回来源列表。390 浅深、360/1.3、420 均有实图 | B01-recommendation、B02-detail 四模式 |
| 份数 1–12、收藏、快速筛选 | 1 份减号与 12 份加号禁用；详情加入 2 份成功；收藏后命中 2 道；15 分钟命中与选择洋葱炒蛋成功 | B03、B04、B05、B06；browse-final-retry.log 已完成前段 |
| 全部做法和原方、份数重算 | 手撕包菜 4 步全部可通过滚动读完；原方来源可见；本餐 3→4 份更新后包菜原已买 1.5 颗保持、总需求 2 颗，新增差额仍待买；双菜共 15 项 | B07、B08；browse-continuation-02.log 已完成前段、recalc-final.log 与 b-baseline.json |
| 未来餐与开始保护 | 正常日期选择安排到次日，15 项全部买齐后开做禁用；改为今天才进入专注页 | B09；cooking-final.log |
| 专注烹饪、只读核单 | 两道菜共 7 步；390 浅深、360/1.3、420 的当前步骤/主动作可读。第 2 步核单展示本餐 15 项快照，尝试点击已买行不改持久化 | B10 四模式、B11；cooking-final.log |
| 续做、衔接、完成一次 | 强停重启仍为同餐第 2 步；继续下一道衔接；回顾显示手撕包菜和洋葱炒蛋。完成、返回和重启只保留该 ID 一条当天餐食，健康/收藏/计划/系列/实例/状态保持 | B12、B13、B14 四模式、B15；normal-flow-result.json |
| 搜索、返回、离线和缺图 | 离线无结果有可见反馈；历史菜缺图占位可查看；返回后保留 QA_no_match 查询；手边鸡蛋条件筛到 5 道并显示实际还缺食材，本机资料不变 | B16、B17、B18、B19；edge-result.json、edges-completion.log |
| 旧 Kitchen 与上一步 | 注入不含 groceries / scheduledDay 的隔离旧快照，第 2 步可续做、上一步写回第 1 步、继续后回第 2 步；无采购细节有明确提示。之后恢复最终资料并核对一致 | B20；legacy-kitchen-run.log |

final-crash.log 中没有 com.yirenshi.meals 崩溃记录。主流程保存的最终 JSON 同时核对旧健康/生活集合与收藏，不能只凭完成截图判断写入正确。

## 过程失败与覆盖限制

保留初次脚本日志：启动/配置重建时 UiAutomator 偶有 null root node，等待后可取得控件；早期脚本仍查“看做法”，但已选推荐按钮实际为“已选·详情”；详情保存滚动位置后，脚本向下寻找上方份数控件；滑动起点落在固定底部动作区。这些定位中断已按现场界面修正，继续使用同一持久化流程取得最终结果，不用重新写夹具掩盖业务失败。

补测脚本最初错误期待“只选鸡蛋就食材全齐”，后续核实当前目录正确显示还缺水/盐等；最终记录的是 5 道匹配及实际缺料文案，不把未具备其他食材的菜记为已齐。另一次补测误查未展开的收起筛选按钮，保留失败日志，以 edges-completion.log 和最终 B19 补证。未发现需要据这些脚本问题修改产品逻辑的 P0/P1。

仍未覆盖：所有公共筛选组合、目录刷新失败的独立网络错误注入、账户/混合采购、超长内容压力、写入异常注入与快速重复点击压力、旋转及完整 A–G 新包回归。旧 1.3→2.0 全套安装升级未重跑，12 项目录 JVM 兼容与旧 Kitchen 定向场景不能替代它。照片完成反馈使用现有目录照片或占位，不新增照片采集/上传。字体继续使用系统字体；细节排版仍由最终候选包集成观察，不声称逐像素等同 HTML。实体设备手势/性能、TalkBack、真实通知/健康授权及线上账号服务继续单列。

## 收口与跨端结论

本轮 B 批三项 P2 结构/流程差异已在以上源码和新包定向范围修复；没有重开已关闭的 P1，也未将 D/E/G 的 P2/P3 一并关闭。Android 本地资料及接口边界保持。HarmonyOS / Web 本轮不适用（没有该端源码修改或新复现）；Backend/shared 无需修改（沿现有契约，本机快照不加入生活迁移）；Design 无需改稿（实现已批准方案）。

本会话将运行结果回传原中控，由中控同步主计划与 QA 索引；本轮没有另派第二位 Android 写入者。自有模拟器收尾结果见 cleanup-result.json；无关 Python 服务及其他 Agent/终端保持原状。
