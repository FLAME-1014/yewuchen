# V41-AND-02：Android A–G 逐页视觉核对任务卡

> 最新状态：核对已收口、缺陷待修。SOURCE/RUNTIME 均已交付；集成核验为 4 项 P1 发现、3 个修复批次。详见 [集成结论](v41-android-visual-integration-2026-12-16.md) 与 [修复任务卡](v41-android-p1-fix-task-2026-12-16.md)。以下冻结范围及过程记录保留历史口径。

日期：2026-12-14。用户已授权继续安排全量页面与评审稿逐页视觉核对。优先级 P1（补齐验收）；具体缺陷按 P0–P3 分级。本会话担任 Android owner 和本轮核对集成负责人，Android 产品源码保持单一写入者。

## 冻结依据与用户结果

V41-AND-01 已关闭的品牌、今日/采购及目录兼容结果保留。当前仍缺 A–G 全页面、同状态的原生截图对照，不能据打包成功判全量视觉对齐。本轮交付逐页覆盖矩阵、截图路径、差异与复现步骤，以及按影响排序的修复队列。

受检 APK 为 `android/app/build/outputs/apk/debug/app-debug.apk`，SHA-256 `c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`；HEAD `8569eccf0d44a10878c6592d4824ee987d573fb3`，同时存在已授权未提交源码与资源。核对前后记录 APK、设计依据和生产源码指纹；若发现不一致，准确限定结论，不覆盖构建产物或重新全量构建。

| 批次 | 必须登记的页面/状态 | 正式依据（相对 `design/v4/quiet/`） |
| --- | --- | --- |
| A | 今日、采购、四 Tab；空态、待买、已买折叠、买齐、长清单、待更新、续做 | `review.html`、`today.html`、`shopping.html`、`ui.css`、`prototype.js` |
| B | 食谱列表、搜索/筛选、收藏、手边食材、详情/份数、烹饪当前步骤与完成 | `recipe-review.html`、`recipes.html`、`cooking.html`、`meal-flow.*` |
| C | 周/月统计、日期明细、健康记录列表、饮水/睡眠/运动新增编辑及删除确认 | `records-review.html`、`stats.html`、`records.html`、`records-flow.*` |
| D | 状态/短记、周/月计划、单次/重复事项表单、改期及离开确认 | `life-review.html`、`life.html`、`plans.html`、`life-flow.*` |
| E | 设置首页、目标、提醒、健康导入/冲突预览、完整备份/恢复、分类迁移、隐私/规则等现有子页 | `settings-review.html`、`settings.html`、`data-tools.html`、`settings-flow.*`、`settings-data.js` |
| F | 欢迎、登录、注册、校验/错误、账号状态、来源返回与键盘 | `auth-review.html`、`welcome.html`、`account.html`、`auth-flow.*` |
| G | 个人菜谱列表/搜索分类、详情、手动编辑、导入预览→编辑、照片候选/移除、未保存/删除确认、失败状态 | `personal-recipes-review.html`、`personal-recipes.html`、`personal-recipes-flow.*`、`personal-recipes-data.js` |

## 两项并行工作与写入边界

1. **视觉依据与源码映射 QA**：只读产品、设计及既有证据；只写 `qa/v41-android-visual-source-2026-12-14.md` 和 `android/.gradle/v41-visual-source/`。不控制模拟器、不构建、不修改产品代码。逐页列出设计状态、Compose 入口、同类组件的差异证据及运行待核项目；静态发现不称为实测。
2. **原生运行与截图 QA**：只读产品/设计，独占本轮新建隔离 Android 35 AVD `v41_visual_audit`、serial `emulator-5584`；只写 `qa/v41-android-visual-runtime-2026-12-14.md` 和 `android/.gradle/v41-visual-runtime/`。不接触用户设备、真实账号或真实资料，不修改产品源码/APK。使用正常 UI 路径；可在隔离目录制作虚构资料、兼容文件和只绑定本机的契约夹具服务，明确区分隔离响应与真实联调。

产品源码冻结期间不安排修复写入者。两项交付回收后由本会话检查证据、合并差异并形成修复顺序；P0/P1 立即回报，P2/P3 单列。共享推进计划、`qa/README.md` 仍由原中控会话统一更新，其他 Agent 不写。

## 验收方法

- 所有页面/关键状态逐项标注“已实测 / 已静态核对、待运行 / 阻塞 / 不适用（原因）”。每个实测结论给 APK hash、页面入口、数据状态、主题、dp 宽度、字体倍率、截图与观察。缺失入口/能力明确记录，不伪造截图。
- 以批准稿的层级、留白、字体角色、纸色/墨蓝令牌、图形与照片、按钮/数量/表单/反馈为比较依据；Android 原生日期、系统文件选择、Material 控件及系统返回按平台能力适配，不要求机械复刻 HTML。保持批准的品牌方案，不新增动态配色或字库要求，不重新评分或改稿。
- 基准 390dp、1.0 字号，主要页面分别核对浅深色；360dp + 1.3 字号、420dp 对有风险的长标题、表单、统计日历、列表和确认层补核。记录每一组合真实覆盖，不能推定没截图的组合通过。
- 检查键盘是否挡住提交、系统返回是否恢复来源和草稿、触控区域与选中状态是否清楚、深色反馈是否可读。TalkBack 仅核对语义不称为读屏实测。
- A 批已有有效证据可引用；本轮新增状态截图复验，不重复运行无变化的目录升级/后端/跨端测试。Android 截图来自设备/模拟器；HTML 只作为评审依据。
- 不以视觉核对名义提交真实注册/上传/恢复、清除个人资料、重画 A–G、修改 API/迁移格式、升级依赖或发布。隔离 AVD 和夹具服务由运行 QA 结束时清理。

## 跨端影响

| 端/目录 | 本轮范围 |
| --- | --- |
| Android | 全量页面只读核对与隔离运行；具体修复另按复现派给唯一 owner |
| HarmonyOS / Web | 不适用：不改产品源码，其通过结果不代替 Android |
| Backend / shared | 无需改动：沿现有契约，只允许虚构隔离响应用于页面状态 |
| Design | 正式依据冻结，只读；已批准方向不重评、不重画 |

状态：源码映射 QA 已交付 `qa/v41-android-visual-source-2026-12-14.md`，覆盖 21 个 AppPage（包含设置首页和 8 个设置子页）及内嵌状态，记录 8 项静态差异（P1 2 项、P2 6 项）。两项 P1 已由运行 QA 报告正常 UI 复现，原生截图与持久化证据待最终报告关联。2026-12-15 原运行 Dispatch `ctx_b93895873a0f` 因 `providerResponseFailed` 关闭为 failed；Orca 已证实旧 worker exited、terminal released，不能把失败尝试或剩余页面标记完成。磁盘已有 59 张原始 PNG 及状态元数据，尚无最终运行报告；这些数量不代表 59 项验收通过。APK SHA 不变，产品源码继续冻结。

恢复工作必须先读 `android/.gradle/v41-visual-runtime-recovery-2026-12-15.md`，按现存实物检查有效覆盖并先写阶段报告，再补缺失页面。Orca Run 为 `run_914e9535ac8e`；源码映射为 `task_d751400fd8c5` / `ctx_e43bff65b1ec`（succeeded）；原生运行已在同一 Task `task_580febf9780f` 下恢复，新 Dispatch `ctx_52f7c846adaf` 回执为 ready。失败尝试保留为历史，没有创建第二项并行运行任务；当前尚未交付最终运行结论。最终验收以两项报告及集成回执为准。

2026-12-16 最新状态（优先于上一段）：`ctx_52f7c846adaf` 曾因 `model_daily_limit` / HTTP 403 及 `providerResponseFailed` 关闭为 failed；没有以同一模型再次盲目启动。之后检查实际会话确认其已被继续并正在工作，独立 AVD `emulator-5584` 已启动，D05–D08 新截图/元数据已保存，阶段报告存在。对该已失败 Dispatch 发送落盘指令时，Orca 自动建立同一运行会话的 follow-up `task_6b64433e1646` / `ctx_eb62a930022b`（ready / input_accepted，terminal active）。它沿用原未完成矩阵及相同写入边界，不是第二个并行执行者；旧失败记录保留，不作完成处理。运行 QA 已被要求先更新阶段报告，再继续其余 D/E/F/G，当前仍未交付全量运行结论，P1 保持待修复，产品源码/APK继续冻结。

## 运行新增阻断：AND-REM-01 / P1（2026-12-16 登记）

**已复现、待修复：** 在冻结 APK、隔离 AVD 的正常 UI 路径“设置 → 提醒”中，`com.yirenshi.meals` 进程退出回桌面，提醒管理页不可达。运行 QA 回报后，Android owner 读取真实 crash buffer 确认 `FATAL EXCEPTION: main`、PID 3085 和 `IllegalStateException: Vertically scrollable component was measured with an infinity maximum height constraints`。日志设备时间为 12-15 16:12:11；保留当时环境时间，不把登记日期当作崩溃时间。

- 证据：`android/.gradle/v41-visual-runtime/crash-E-reminders-2026-12-15.log`；`E04-reminders-empty-390-light` 在运行报告中标无效，不作为提醒页覆盖通过。
- 源码链：`SettingsScreen.kt:84` 使用 `SettingsSubpage` 包裹 `ReminderSettings`；`SettingsScreen.kt:516-537` 将子内容放进外层 `LazyColumn` 的 `item`；`ReminderScreens.kt:102-106` 子页面自身又是无独立有限高度的 `LazyColumn(Modifier.fillMaxSize())`。同向滚动嵌套造成无限测量约束，与崩溃栈吻合。
- 同类入口核查：该包装器还用于健康数据、数据与同步、隐私与规则。当前这些子内容是卡片/普通 Column，没有 ReminderSettings 这一条相同的内层 LazyColumn；这是源码核对，不替代它们的运行结论。
- 修复方向：由唯一 Android owner 在冻结版核对证据交付后调整滚动容器层级，保证提醒页只有一个负责纵向滚动的有界容器；保留现有提醒规则、权限、账号/生活资料和视觉依据，不用固定设备像素高度掩盖问题。无需改设计稿、Backend API 或迁移格式。
- 复测要求：完整 APK 构建、提醒页正常打开/返回、空态与多条规则滚动、添加/编辑对话框，390dp浅深及360dp/1.3字号；同时对受影响设置公共容器入口做针对性回归。新包需独立保存指纹/日志，不能覆盖或混用本轮冻结版截图。通知真实送达仍为设备/系统验收。

当前已复现待修 P1 为三项：未来生活状态保存、餐食日期安排缺失、提醒入口崩溃；它们不改变静态报告原有“2项P1”的历史计数。核对继续覆盖其他可达页面，AND-REM-01修复优先于后续P2视觉打磨；全量视觉验收仍未通过，V41-AND-01的既有目录兼容结论保持原范围。
