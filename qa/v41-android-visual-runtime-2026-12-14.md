# V41-AND-02-RUNTIME Android 原生逐页视觉核对报告

结论日期：2026-12-16。受检对象是冻结 APK `android/app/build/outputs/apk/debug/app-debug.apk`，运行在独占隔离 Android 35 AVD `v41_visual_audit` / `emulator-5584`。本轮完成 A–G 可达页面的正常 UI 采集、逐张实图查看和证据完整性审计：最终有 **236 张 PNG、235 组带元数据的 PNG/XML/JSON、221 张有效产品/流程证据，覆盖 114 个有效状态编号**。A、F、G 的核心页面与要求状态已运行核对；C、D、E 的主要页面和关键状态已补齐；E 的提醒页被 **App 致命崩溃 P1** 阻塞。共确认 **3 项未关闭 P1、没有确认 P0**，因此不能把 A–G 写为全量通过。产品源码、Gradle、APK、backend、设计稿和共享文档均未修改，也未构建或重跑已通过的目录测试。

## 冻结对象、真实边界与最终审计

- **APK 前后指纹一致。** 磁盘文件大小 13,415,883 bytes，SHA-256 `c0fe0a9abe22ca355672817b276b8a5290769d1b1db98d08f4fdfc4e092f5fab`。收尾时从运行中的隔离设备读取已安装 `base.apk` 全量字节，大小和 SHA-256 均相同；此前从设备拉回的 `installed-recovery.apk` 也相同。清理后再次实算磁盘 APK 指纹和大小仍相同。APK 与最终构建报告 `qa/v41-android-build-2026-12-14.md` 对应。读取的批准依据是任务卡 `qa/v41-android-visual-task-2026-12-14.md`、`design/v4/推进计划.md` 及 `design/v4/quiet/` 正式评审稿；只读静态映射引用 `qa/v41-android-visual-source-2026-12-14.md`。没有重复设计评分或重画。
- **任务关联与历史保留。** 原 Task `task_580febf9780f` 的失败 Dispatch `ctx_b93895873a0f`、`ctx_52f7c846adaf` 保留为历史，没有重建任务或并行运行者。本交付同时关联原 Run `run_914e9535ac8e` 及已实际续接并完成交付的 follow-up Task `task_6b64433e1646` / Dispatch `ctx_eb62a930022b`；唯一的 `worker_done` 回执为 `msg_fc5b33c4d0dc`（lifecycle=completed）。
- **所有矩阵行的 APK 指纹相同。** 清单逐项验证 235 组元数据的 `apkSha256` 都是上述冻结值、`serial=emulator-5584`、`api=35`，且 PNG 尺寸、override size/density、字体倍率与浅深主题相符，没有一行来自旧包或其他设备。
- **设备与数据边界。** 只使用本轮隔离目录中的 `ANDROID_AVD_HOME=android/.gradle/v41-visual-runtime/avd`。D/E 使用隔离 AVD 的虚构本机生活、健康、计划和提醒资料；备份/迁移文件均为 runtime 内生成或导出的虚构 v1/v3 文件。F/G 的 HTTP 响应全部来自仅绑定 `127.0.0.1:3001` 的契约夹具，通过 `adb reverse` 接入；账号、口令、菜谱、导入网址和照片都是本轮虚构值。没有真实账号凭据、生产请求、真实网页注册或真实照片上传，不能称为线上联调。
- **未覆盖的真实环境。** 不把模拟器结果外推到实体机触控/刷新率/省电、通知真实送达、Health Connect 授权与真实健康读取、真实线上目录/账号服务、真实相册内容、外部网站导入质量或 TalkBack 实际朗读。系统 CreateDocument 真实导出落盘也未实际完成。源码修复、Gradle 重建、其他端及生产联调不适用于本轮只读 QA 写入边界。

最终审计脚本为 `android/.gradle/v41-visual-runtime/final_audit.py`，完整清单为 `android/.gradle/v41-visual-runtime/screenshot-manifest-2026-12-16.json`，运行摘要为同目录 `final-audit-2026-12-16.stdout.json`。审计逐张完整解码 PNG、解析 XML、比较 JSON `visibleNodes` 与无障碍树节点、核对路径和配置，并记录每个原始文件的 SHA-256；`errors=[]`、`warnings=[]`。

| 盘点类别 | 数量 | 口径 |
| --- | ---: | --- |
| PNG 文件 | 236 | 235 张配对截图 + `initial.png` |
| 带元数据三件套 | 235 | 235 张 PNG + 235 份 XML + 235 份元数据 JSON，逐组节点和配置通过 |
| 有效产品/流程证据 | 221 | `product_valid`；按状态编号去重为 114 个编号 |
| 原生系统适配证据 | 3 | `native-system-adaptation`：C12、D21、G26；单列，不算产品页通过 |
| 明确无效并保留 | 9 | C03 两张、C06 四张、E03、E04、E06；不纳入覆盖 |
| 环境证据 | 2 | ENV01、ENV02 System UI ANR；不归因 App |
| 未配对初始证据 | 1 张 PNG + 1 XML | `initial.png` / `initial-window.xml`，无元数据三件套，不计覆盖 |

目录内另有非元数据导出 `evidence/health-journal-after-future-state.json`，是 P1 未来状态已写入的本机历史证据，不是截图记录。C12、D21、G26、ENV01、ENV02 在元数据中明确标注了 `evidenceKind` 和 `validForCoverage=false` 以便统计；原 PNG、XML、节点内容未改。全部旧图经 `sheets/recovery15-*.png`、恢复轮联系表及本轮 `sheets/fg-01.png` 至 `fg-08.png`、`native-system-adapters.png` 实际打开，G29/G31 及部分关键图另看全尺寸；联系表来源路径在各同名 JSON。

模式缩写：`390-light` = 390dp/1.0/浅色，`390-dark` = 390dp/1.0/深色，`360-large` = 360dp/1.3/浅色，`420-light` = 420dp/1.0/浅色。早期 A/B/F 少数基线图实际为 390.1dp、density 443，审计按 ±0.2dp 容差归一；其余为 480dpi 的精确 3px/dp。以下组合是逐张真实覆盖，不用一个宽度或主题代表其他组合。

| 批次 | 元数据三件套 | 有效产品证据 | 无效保留 | 原生适配 | 有效状态编号数 | 有效产品模式分布（390浅/390深/360大/420浅） | 批次结论 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| A | 10 | 10 | 0 | 0 | 7 | 7 / 1 / 1 / 1 | 核心空态、采购状态、续做已实测；无新 P0/P1。长清单未在本轮重拍 |
| B | 8 | 8 | 0 | 0 | 6 | 6 / 1 / 1 / 0 | 列表、份数、详情、步骤、完成已实测；缺日期安排 P1，另有 P2 |
| C | 28 | 21 | 6 | 1 | 11 | 11 / 3 / 4 / 3 | 周月统计、健康明细、水/睡眠/运动表单和删除确认已实测；无新 P0/P1 |
| D | 35 | 34 | 0 | 1 | 25 | 25 / 3 / 3 / 3 | 计划与状态主流程已实测；未来状态保存 P1，另有 P2/P3 |
| E | 31 | 28 | 3 | 0 | 21 | 21 / 3 / 2 / 2 | 设置、隐私规则、健康导入、备份恢复、分类迁移已实测；提醒入口崩溃 P1，另有 P2/P3 |
| F | 40 | 40 | 0 | 0 | 14 | 16 / 8 / 8 / 8 | 欢迎、账号、登录注册、校验错误、重复注册、退出重登已实测；无新 P0/P1 |
| G | 81 | 80 | 0 | 1 | 30 | 39 / 13 / 14 / 14 | 列表、详情、编辑、导入、照片暂存/替换/上传、确认和失败重试已实测；无新 P0/P1，有 P2/P3 对齐问题 |

## A–G 全量页面与关键状态矩阵

状态口径：**已实测** 指本轮或同 APK 的已查看有效三件套支持该结论；**既有证据** 指前序构建报告记录但本轮未重拍、因此不计入上表 221 张；**待运行** 指本轮未走的正常入口、错误注入或组合，不写成通过；**阻塞** 指正常 UI 不可达；**原生适配** 单列且不判缺陷。

### A：今日、采购、四 Tab

正式依据：`design/v4/quiet/review.html`、`today.html`、`shopping.html`、`ui.css`、`prototype.js`。A 批此前的品牌、今日/采购及目录兼容结论可引用 `qa/v41-android-build-2026-12-14.md`；以下为同一冻结 APK 在本轮 runtime 目录中的新证据，不重复目录升级回归。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem（均在 `runtime/evidence/`） | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 今日空态 | 全新隔离 AVD、无餐食/清单资料；已实测 | `A01-today-empty-light-390`（390浅） | `review.html`、`today.html`。暖纸/墨蓝、品牌与空态主动作可见，四 Tab 同屏，未把空态外推到有数据首屏 |
| 采购待更新 | 选菜后清单与当前目录不一致的虚构状态；已实测 | `A02-shopping-dirty-light-390`（390浅） | `shopping.html`。明确提示用量变化、保留旧清单供核对并显示更新清单主动作，不能直接当成买齐；该证据也支持 B 的日期缺口 |
| 采购待买清单 | 虚构三道菜/多项食材清单；已实测 | `A03-shopping-pending-390-light`、`A03-shopping-pending-390-dark`、`A03-shopping-pending-360-large`、`A03-shopping-pending-420-light` | `shopping.html`。未买数量、食材名、数值与单位分层可读；360/1.3 低位行需滚动才能看全，未声称首屏一次展示全部行 |
| 已买折叠/展开 | 部分虚构项勾选；已实测 | `A04-bought-collapsed`（390浅）、`A05-bought-expanded`（390浅） | `shopping.html`。折叠计数与展开行一致，勾选视觉与主色清楚 |
| 已买齐/可开做 | 全部虚构项已买；已实测 | `A06-all-bought`（390浅） | `shopping.html`、`meal-flow.*`。底部切为食材备齐/开始做，未把旧目录兼容的“已买齐但需更新”混同 |
| 烹饪续做摘要 | 已有在烹饪第 2 步的虚构 Kitchen；已实测 | `A07-cooking-resume-on-today`（390浅） | `today.html`。返回今日保留续做第 2 步摘要；完成回顾与独立烹饪页差异见 B/P2 |
| 长清单与既有今日/采购回归 | 前序 `v41-android-build-2026-12-14.md` 记录 3 菜 12 项长清单、浅深/1.3、买齐续做等；既有证据 | 本轮 `evidence/` 没有独立长清单 triad，不纳入 221；不把 `A03` 多模式当成 12 项长清单 | 本轮未重跑该历史范围；已有 V41-AND-01/AND-CATALOG-01 结论保持原范围 |

### B：食谱列表、搜索筛选、详情、份数、烹饪

正式依据：`recipe-review.html`、`recipes.html`、`cooking.html`、`meal-flow.*`。入口为底部“食谱”Tab 与公共目录/采购联动，使用随包 15 道正常目录及隔离 AVD 虚构选择/餐食；未访问线上目录。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 食谱列表 | 首次打开公共列表；已实测，存在批准稿层级差异 | `B01-recipe-list-light-390`（390浅） | `recipe-review.html`、`recipes.html`。卡片、分类和主色可读；没有批准稿的大幅推荐菜图焦点，统一小图列表，列 P2 |
| 列表搜索、难度/餐次筛选、收藏、手边食材结果 | 本轮未逐一操作这些状态及空/失败态；待运行 | 无有效 runtime 证据；不从 `B01` 推断 | 仅列待覆盖；不称通过，也不把未测当缺陷 |
| 选菜与份数 | 选择公共菜、调整份数的虚构状态；已实测 | `B02-selection-portion-light-390`（390浅） | `recipes.html`、`meal-flow.*`。份数控件和明细可见；没有“安排这餐/日期”入口，是 P1 核心流程缺口 |
| 公共详情 | 打开菜谱详情弹层；已实测，存在结构差异 | `B03-public-detail-dialog-light-390`（390浅） | `meal-flow.*`、`recipes.html`。详情在长内容 AlertDialog 内，照片/食材/动作均可见；只呈现当前步骤，份数在列表行，非批准稿独立完整详情，列 P2 |
| 烹饪第 1/2 步 | 从买齐进入，正常点下一步；已实测 | `B04-cooking-step1`（390浅）、`B09-cooking-step2-390-light`、`B09-cooking-step2-390-dark`、`B09-cooking-step2-360-large` | `cooking.html`、`meal-flow.*`。步骤卡嵌入采购/今日且进度与下一步可辨，390 浅深和 360/1.3 未出现主按钮被截断；不是独立专注页，列 P2 |
| 烹饪完成 | 最后一步完成后落回今日；已实测 | `B10-cooking-complete-on-today`（390浅） | `cooking.html`、`meal-flow.*`。今日出现已完成 1 餐，但无独立完成回顾/照片结束反馈，列 P2；实际写入餐食由前序主动作证据支持，本图只证可见结果 |
| 缺安排日期流程 | 今日→食谱→选洋葱炒鸡蛋→加入→调份数→公共详情→采购→更新；已实测缺口 | `B01`、`B02`、`B03`、`A02`、`A03`；正常 UI 全程未见日期/安排餐入口 | `meal-flow.js` 的“安排这餐”含日期；用户只能立即生成/更新清单，无法指定未来餐日。P1 已登记，不在本任务修源码 |

### C：统计、日期明细、健康记录

正式依据：`records-review.html`、`stats.html`、`records.html`、`records-flow.*`。入口为统计/健康相关底部 Tab、日期选日和新增/编辑表单。数据是隔离 AVD 的合成饮食、饮水、睡眠和运动记录；未授权真实 Health Connect。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 周统计 | 含虚构餐食/健康本机数据的周视图；已实测 | `C01-stats-week-390-light`、`-390-dark`、`-360-large`、`-420-light` | `records-review.html`、`stats.html`。数字、单位、指标层级和纸色/墨蓝在四模式稳定；360/1.3 在下方内容需滚动，未用单图替代组合 |
| 月统计日历 | 月历+逐日记录；已实测 | `C02-stats-month-390-light`、`-390-dark`、`-360-large`、`-420-light` | `stats.html`。日历格、日期和记录数字可读，无证据显示控件叠压；不把月统计初探误当日期明细 |
| 日期明细/健康列表 | 选中有饮食、饮水等虚构记录的本机日；已实测 | `C04-day-records-actual-390-light`、`-390-dark`、`C08-health-day-14-with-water`（390浅） | `records.html`、`records-flow.*`。记录分组、撤销条与单位清晰。`C03-day-records-390-light/-dark` 是首次进入仍停在月统计的失败尝试，已标无效，不覆盖成通过 |
| 饮水新增表单 | 当日健康新增饮水；已实测 | `C05-water-add-form-390-light`、`-360-large`、`-420-light` | `records.html`、`records-flow.*`。输入与保存区可见，360/1.3 文案完整；截图中来自前序虚构保存的撤销提示会占用上方留白，未据此推断其他尺寸/主题；表单深色未单列截图 |
| 饮水编辑/删除确认 | 已有虚构饮水记录进入编辑与删除确认；已实测 | `C09-water-edit-actual`（390浅）、`C10-health-delete-confirm`（390浅） | `records-flow.*`。编辑值可读、确认层说明清楚。`C06-*` 四张是编辑入口失败尝试并明确无效，保留原记录；`C09` 是修正后的有效编辑图 |
| 睡眠新增/编辑 | 新增表单、系统时间选择、已有虚构睡眠记录编辑；已实测 | `C11-sleep-add`（390浅）、`C15-sleep-edit`（390浅）；`C12-native-sleep-timepicker` 单列原生适配 | `records.html`。开始/结束时间和保存主动作可辨；系统钟表弹层见原生适配节，不以英文系统按钮判缺陷 |
| 运动新增/编辑 | 新增运动与已有记录编辑；已实测 | `C13-workout-add-form-390-light`、`C13-workout-add-form-360-large`、`C14-workout-edit`（390浅） | `records.html`、`records-flow.*`。运动类型/时长字段、保存与取消可辨；360/1.3 下半在首屏外，未声称整页一屏 |
| C 行为边界 | 已查看页面不等于全部功能/错误态验收 | 未运行：睡眠冲突覆盖、非法数值逐项报错、删除后的持久化结果、真实健康授权/读取、各表单未截图的深色/宽度组合 | 这些保持待运行；未发现新的 C P0/P1 |

### D：状态、周/月计划、单次与重复事项

正式依据：`life-review.html`、`life.html`、`plans.html`、`life-flow.*`。入口为“设置→生活计划”和“今日→安排打开全屏日历”。数据全部在隔离 AVD 内，以 `QA_walk_fixture`、`QA_future_recheck_2026-12-16`、`QA_single_fixture` 等虚构值构造；不调用真实服务。`D01`–`D03` 是前序同 APK 历史图，保留原设备日期；恢复轮重新按设备当天选次日，避免跨日误证。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 历史未来状态记录 | 设备日 2026-12-14 选 2026-12-15；已实测并保留历史证据 | `D01-future-day-selected`、`D02-future-state-keyboard`、`D03-future-state-saved`（390浅）、`evidence/health-journal-after-future-state.json` | `life-review.html`、`life-flow.*`。旧图证明当时未来日已写入；今日断言以 D05–D08 的新复现为主 |
| 生活计划根与周视图 | 设置→生活计划；已实测 | `D04-planner-root-390-light`、`-390-dark`、`-360-large`、`-420-light` | `life.html`、`plans.html`。日历周行、筛选、添加与计划/状态区可见。390 浅色“清空”竖向断行，360/1.3 两位数日期拆行，列 P3；默认筛选以外未切 |
| 未来日状态选择/输入/保存 | 恢复轮设备日 2026-12-15，选 2026-12-16，填心情 3、精力 2、虚构短记；已实测 P1 | `D05-future-date-selected-2026-12-16-390-light`、`D06-future-state-keyboard-2026-12-16-390-light`、`D07-future-state-filled-actions-2026-12-16-390-light`、`D08-future-state-saved-2026-12-16-390-light` | `life-review.html`、`life-flow.js`。标题明确“选择日期·2026-12-16”；IME 未遮当前输入但保存需滚动；保存后出现删除、周复盘从 1 天变 2 天并列出该未来日期，违反未来日不可记状态口径 |
| 重复/习惯新增表单 | 新重复事项，虚构标题 `QA_walk_fixture`、开始 2026-12-16、每日重复、无结束日；已实测 | `D09-new-repeated-dialog-390-light`（空）、`D10-new-repeated-filled-{390-light,390-dark,360-large,420-light}` | `plans.html`、`life-flow.*`。四模式弹层字段、星期、取消/保存可见，深色和 360/1.3 完整；未逐一操作开始/结束日原生选择器 |
| 保存、完成、编辑、历史限制 | 保存习惯后完成一次，再编辑；已实测 P2 | `D11-repeated-saved-day-actions-390-light`、`D12-repeated-completed-390-light`、`D16-edit-series-dialog-390-light` | `life-flow.*`。完成后状态与撤销语义正确；有 1 条历史后系列区只有编辑/结束日提示，没有删除系列入口，不满足批准稿删除系列及历史确认 |
| 改期/跳过与同日两类安排 | 对虚构系列改期至次日；已实测 | `D13-move-series-dialog-390-light`、`D14-moved-original-skipped-390-light`、`D15-moved-new-day-single-plan-390-light` | `life-flow.*`。确认层说明原日记跳过、新日生成单次；原日显示已跳过，新日有单次+每日习惯两条，日历计数 2 与行数一致，不是重复渲染缺陷 |
| 未保存离开 | 编辑系列把标题改为 `QA_walk_fixture_dirty` 后系统返回；已实测 P2 | `D17-edit-series-dirty-390-light`、`D18-edit-series-back-no-confirm-390-light` | `life-flow.js` 期望继续/放弃确认；实际无提示直接关闭，旧标题保留、草稿丢失 |
| 今日全屏安排/月历/周月复盘 | 今日→安排打开全屏日历，切月历并展开本周复盘；已实测 | `D19-agenda-calendar-overlay-390-light`、`D25-agenda-calendar-month-390-light`、`D26-agenda-calendar-review-expanded-390-light` | `life.html`、`plans.html`。周历/月历/周月复盘、日历计数、当日列表、添加单次与状态区可见；复盘统计完成/跳过/状态天数 |
| 单次安排新增/保存/删除 | 今日全屏日历新增虚构 `QA_single_fixture`；已实测 P2 | `D20-single-plan-new-dialog-390-light`、`-390-dark`、`-360-large`、`-420-light`；`D22-single-plan-filled-390-light`、`D23-agenda-calendar-single-plan-saved-390-light`、`D24-single-plan-delete-no-confirm-390-light` | `plans.html`、`life-flow.*`。空表单保存禁用，填入日期/标题后保存到日历；点删除立即消失，无确认/撤销。原生日期选择器 `D21` 单列 |
| D 未运行边界 | 不把上述模式外推为所有 D 行为 | 待运行：筛选切到计划/习惯、历史向前/向后翻页、开始/结束日期选择器、删除系列取消/确认及撤销、状态/计划非法输入、其他表单的宽度主题组合 | 无新增 D P0；P1/P2/P3 见缺陷段 |

### E：设置、目标、提醒、健康、备份恢复与迁移

正式依据：`settings-review.html`、`settings.html`、`data-tools.html`、`settings-flow.*`、`settings-data.js`。入口为底部“设置”及各设置子页；健康/迁移/备份文件全是隔离 AVD 中的虚构 `qa-life-transfer-conflict.json`、`qa-full-backup.json` 或本机夹具，不连接真实服务或 Health Connect。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 设置首页与每日目标 | 设置根页，含虚构健康本机资料；已实测页面，目标交互未逐项运行 | `E01-settings-root-390-light`、`-390-dark`、`-360-large`、`-420-light` | `settings-review.html`、`settings.html`。账号、目标增减器、生活计划/购物、提醒/健康/备份/同步等入口层次清楚；饮水 2 L、睡眠 8 小时、运动 30 分钟与步长提示可辨。未实际逐次加减并重启验证持久化/恢复默认 |
| 数据与同步 | 设置→数据与同步；页面已实测，保存后反馈未由 E03 证明 | `E02-data-sync-390-light`、`E02-data-sync-390-dark`；`E03-fixture-endpoint-configured` 无效保留 | `data-tools.html`、`settings.html`。本机存储说明、服务地址输入、保存按钮可见；E03 捕获时仍聚焦编辑态，不能证明已保存。后续 F/G 经 `127.0.0.1:3001` 得到夹具响应证明本轮实际接入，但保留 E03 无效，不改写旧记录 |
| 提醒 | 设置→提醒；**阻塞 P1** | 正常入口前设置根页 `E01`/`E02` 等已证可达；`E04-reminders-empty-390-light` 已标无效，实际截到桌面；原始崩溃日志 `runtime/crash-E-reminders-2026-12-15.log:1-134` | `settings.html`、`data-tools.html`、`settings-flow.*`。App 主线程致命异常 `IllegalStateException: Vertically scrollable component was measured with an infinity maximum height constraints`，提醒管理不可达；空态、规则列表、新增编辑、开关、权限与真实通知均无法做页面通过。精确栈帧和 wrapper 核对见 P1 第 3 项 |
| 隐私与数据、使用规则 | 设置底部正常进入；已实测 | `E05-privacy-390-light`、`E07-usage-rules-390-light`（均 390浅） | `settings.html`、`settings-flow.*`。本机数据边界、健康授权说明、三/四段使用规则与卡片留白完整。`E06-usage-rules-390-light` 是坐标误点截到设置根页，标无效；有效替代为 E07 |
| 健康数据入口与文件导入预览 | 设置→健康数据→从生活资料文件导入，在原生 DocumentsUI 选虚构 v1 文件；已实测入口与文件预览 | `E08-health-data-390-light`、`E09-health-file-preview-390-light`（均 390浅） | `data-tools.html`、`settings-flow.*`。无真实 Health 授权时显式显示权限待授权，提供文件导入；E09 列出睡眠 2、运动 2 的虚构数值。首句“5 条睡眠与运动记录”与实际健康记录 4 条口径不一致，见 P3；未做真实 Health Connect |
| 备份与分类迁移 | 设置→备份与恢复/迁移生活资料；已实测主体 | `E10-backup-restore-transfer-page-390-light`、`E11-transfer-categories-390-light`、`E12-transfer-import-preview-390-light`、`E13-transfer-full-preview-top-390-light`、`E14-transfer-preview-actions-disabled-390-light`、`E15-transfer-preview-options-checked-390-light`、`E16-transfer-merged-feedback-390-light`（均 390浅） | `settings.html`、`settings-flow.*`、`settings-data.js`。五类迁移、健康子集与全分类预览、冲突提示、未选覆盖禁用、勾选覆盖目标/独立追加后按钮启用、确认后新增/跳过反馈均实际可见；未点系统 CreateDocument 把导出真正写入存储，也未做“恢复前先导出” |
| 完整备份恢复确认层 | 选取兼容的隔离 v3 虚构备份，确认、差异、勾选、完成；已实测 | `E17-restore-backup-confirm-top-{390-light,390-dark,360-large,420-light}`、`E18-restore-backup-confirm-differences-390-light`、`E19-restore-backup-confirm-acknowledgement-390-light`、`E21-restore-confirm-clean-bottom-390-light`、`E22-restore-confirm-clean-ack-390-light`、`E23-restore-confirm-acknowledged-390-light`、`E24-restore-finished-feedback-390-light` | `settings-flow.*`、`settings-data.js`。四模式确认层标题、备份/当前摘要、取消/覆盖与说明可读；滚动可见各分类差异、提醒保留、不可撤销复选和先导出入口，未勾选禁用、勾选启用，恢复后反馈“已恢复备份中的本机资料”。360/1.3 文件名末尾换行见 P3 |
| 配置重建后的恢复预览 | 恢复确认打开时依次切主题/宽度/字号造成配置重建；已实测 P2 | `E20-restore-backup-confirm-bottom-390-light`（有效的历史异常状态证据） | 出现“预览后本机资料或提醒实例已变化，请重新选择备份并核对”，确认保持禁用。重新选择同一备份后 E21–E24 正常；不是备份损坏，是预览状态未跨配置变更保留 |
| E 未运行边界 | 不把可见页面外推为完整系统能力 | 待运行：真实健康授权/读取、真实 CreateDocument 导出落盘、恢复前导出、目标加减/恢复默认及重启持久化、迁移长列表的深色/窄屏、提醒全流程 | 提醒阻塞之外的未运行项保持明确缺口；不写成全通过 |

### F：欢迎、登录、注册与账号状态

正式依据：`auth-review.html`、`welcome.html`、`account.html`、`auth-flow.*`。所有认证请求只到本机 loopback 夹具。虚构用户名仅用于隔离 AVD，测试口令在运行时内部生成且证据中密码为圆点；报告不记录认证头、令牌或具体测试口令。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 欢迎 | 全新隔离 AVD 首次启动、无会话；已实测 | `F01-welcome-light-390`（390浅） | `auth-review.html`、`welcome.html`。品牌图、食物照片、文案和两个入口可见；仅此图覆盖欢迎的 390 浅色，不外推其他组合 |
| 未登录账号卡与干净空态 | 设置→账号与登录；退出后空态；已实测 | `F02-account-settings-signed-out-390-light`、`F10-account-settings-signed-out-clean-{390-light,390-dark,360-large,420-light}` | `account.html`、`auth-flow.*`。未登录说明只影响账号菜谱/照片、本机健康/每日目标仍保留；登录或注册与“我的菜谱”清楚；四模式无截断，深色卡面与描边正常 |
| 登录空表单 | 账号页→登录或注册；已实测 | `F03-login-form-{390-light,390-dark,360-large,420-light}` | `account.html`。登录/注册切换、用户名/密码、显示口令、本机服务地址、主按钮禁用状态清晰；360/1.3 帮助文案换行但可读 |
| 创建账号空表单 | 登录页切到“注册”；已实测 | `F04-register-form-empty-{390-light,390-dark,360-large,420-light}` | `account.html`、`auth-flow.*`。用户名、密码、显示名、确认密码、可选邀请码、禁用“注册并登录”可见；360/1.3 字段行数增加并保持滚动，无非本机服务地址 |
| 两次密码不一致与键盘 | 输入不匹配虚构值，键盘开/收起；已实测 | `F05-register-mismatch-keyboard-390-light`、`F05-register-mismatch-390-light` | `auth-flow.*`。红框与“两次输入的密码不一致”帮助出现，主按钮禁用；键盘打开时当前输入在键盘上方，需滚动才能看到底部按钮，不把截不到按钮当遮挡当前输入 |
| 有效表单与键盘 | 改为匹配的虚构值；已实测 | `F06-register-valid-keyboard-390-light`、`F06-register-valid-390-light` | `auth-flow.*`。错误红框消失、帮助清除、按钮启用；密码圆点，不泄露实际值 |
| 注册成功/继续/来源返回 | 经夹具创建虚构账号成功后返回设置；已实测 | `F07-register-success-{390-light,390-dark,360-large,420-light}`、`F08-account-settings-signed-in-{390-light,390-dark,360-large,420-light}` | `auth-review.html`、`account.html`。成功态显示虚构用户名、会话有效期与健康在本机说明；返回设置后账号卡显示已创建并登录和有效会话，提供退出/我的菜谱。四模式文字可读、无白底残留 |
| 退出登录与本机保留 | 已登录账号卡点退出；已实测 | `F09-logout-settings-feedback-390-light`、`F10-*` | `auth-flow.*`。设置根页反馈“已退出登录，本机设置仍保留”，账号回到未登录；未清除隔离 AVD 生活健康资料 |
| 错误登录 | 未注册账号错误登录，以及已注册虚构账号错误口令；已实测 | `F11-login-wrong-{390-light,390-dark,360-large,420-light}`、`F12-login-wrong-existing-account-390-light` | `auth-flow.*`。两次均显示同一“账号或密码不正确”状态卡，不区分账号是否存在、不创建会话，保留输入供重试；真实账号枚举/线上速率限制不在本轮结论 |
| 重复注册 | 退出后用已被占用的虚构用户名再注册；已实测 | `F13-register-duplicate-{390-light,390-dark,360-large,420-light}` | `auth-flow.*`。409 映射为“用户名已被占用/换一个用户名后重试”，保留表单不改写已有账号；360/1.3 需滚动查看提交按钮但字段/错误完整 |
| 正确重登 | 退出后同一虚构账号正确口令登录；已实测 | `F14-login-success-{390-light,390-dark,360-large,420-light}` | `auth-review.html`。已登录、账号、有效期和本机保存边界可见，返回设置/退出动作清楚；全部是本机夹具会话 |
| F 未运行边界 | 正常入口来源与系统返回已实测，特定异常不冒充已跑 | 待运行：邀请码错误、429 限流、断网/超时/服务不可用、令牌失效恢复、注册提交 loading 瞬态、从食谱/编辑草稿等其他来源返回 | 无新 F P0/P1；不宣称覆盖全部认证服务错误 |

### G：个人菜谱列表、详情、编辑、导入与照片

正式依据：`personal-recipes-review.html`、`personal-recipes.html`、`personal-recipes-flow.*`、`personal-recipes-data.js`。入口为 F 登录后→账号页/我的菜谱。初始夹具两篇虚构菜谱：`番茄炒蛋·隔离演示`（家常菜、2 人份、15 分钟、有随包循环照片）与 `番茄蛋花汤·隔离演示`（汤羹、2 人份、18 分钟、无照片）。新增/导入/照片均经本机 loopback 契约响应，不能等同于真实服务或外部网页结果。

| 页面/状态 | 入口、虚构资料与结论 | 真实覆盖与截图 stem | 对照评审稿与真实观察 |
| --- | --- | --- | --- |
| 个人列表初始态 | 账号页→我的菜谱；已实测，存在层级差异 | `G01-personal-recipes-list-{390-light,390-dark,360-large,420-light}` | `personal-recipes-review.html`、`personal-recipes.html`。2/500 计数、搜索、全部/家常菜/汤羹、有/无照片行、详情/加入采购/编辑/分享菜谱/删除和底部导入区可见；360/1.3 菜名/副文案换行、照片未拉伸 |
| 搜索无结果与键盘 | 搜索 `zzz_no_match`；已实测 | `G02-search-no-result-keyboard-390-light`、`G02-search-no-result-390-light` | `personal-recipes-flow.*`。“没有找到这道菜/清除筛选”、0 道和导入区保留；键盘只压缩列表、未盖当前输入，关闭后布局恢复 |
| 分类筛选 | 点家常菜/汤羹；已实测 | `G03-category-filter-390-light`、`G03-category-filter-soup-390-light` | 各命中 1 道，图片/无照片占位随行正确，计数与结果一致 |
| 搜索命中 | 导入保存后搜 `QA_import`；已实测 | `G24-search-positive-{390-light,390-dark,360-large,420-light}` | 命中 1 项，正文字段和计数正确；360/1.3 顶部分类横排末端在屏外但可横向滚动，核心结果未遮挡 |
| 私有详情：有照片/无照片/底部 | 夹具原菜及保存移除照片后的详情；已实测，存在批准稿差异 | `G04-private-detail-photo-{390-light,390-dark,360-large,420-light}`、`G04-private-detail-bottom-390-light`、`G10-private-detail-no-photo-{390-light,360-large,420-light}`、`G10-list-after-photo-remove-390-light`、`G10-save-photo-remove-feedback-390-light` | `personal-recipes-flow.js`。标题、分类/份数/时间、照片或占位、管理照片、食材数值单位、步骤、来源和加入采购/分享可读；编辑/删除在顶部而非批准底部主次动作。详情省略已保存的难度/餐次，也不显示导入步骤的小节名，列 P2；移除保存后详情/列表同步无照片，布局稳定 |
| 已有照片管理 | 详情→管理照片；已实测 | `G05-photo-existing-{390-light,390-dark,360-large,420-light}` | `personal-recipes-flow.*`。大预览、选择其他照片、移除照片、返回编辑可见，未改时主任务禁用；360/1.3 文案完整、底部动作未被截断 |
| 移除照片确认/暂存/撤销 | 管理照片点移除→确认层→暂存→返回编辑；已实测 | `G06-photo-remove-confirm-{390-light,390-dark,360-large,420-light}`、`G07-photo-remove-staged-{390-light,390-dark,360-large,420-light}`、`G08-editor-photo-remove-staged-{390-light,390-dark,360-large,420-light}`、`G08-editor-bottom-actions-390-light` | `personal-recipes-flow.*`。确认层说明保存才更新账号照片并保留文字；暂存空预览提示“原照片尚未更改”且可撤销；编辑顶部提示保存时移除原照片，原字段保留，底部保存/删除/取消可滚动到达，四模式无遮挡 |
| 未保存确认与保存移除 | 暂存照片修改后系统返回，继续编辑再保存；已实测 | `G09-editor-unsaved-confirm-{390-light,390-dark,360-large,420-light}`、`G10-save-photo-remove-feedback-390-light` | `personal-recipes-flow.*`。“放弃这次修改？/尚未保存的菜谱内容会丢失”及继续编辑/放弃修改四模式清楚；继续后保存成功反馈“已保存 番茄炒蛋·隔离演示”，详情/列表变无照片，夹具 PATCH 保留食材后 DELETE 照片正常 |
| 手动新增空表单 | 列表新增；已实测，存在字段/顺序差异 | `G11-manual-new-empty-390-light` | `personal-recipes.html`、`personal-recipes-flow.*`。长表单从照片区/菜名到分类、难度、餐次、份数/时间、食材、步骤可滚动；空态禁用保存 |
| 手动填写、保存失败与重试 | 填 `QA_manual_toast`、分类 `QA_breakfast`、简单/早餐、2 份、7 分钟、`QA_egg 2 pcs`、步骤 `QA_whisk_then_toast`；已实测 | `G12-manual-editor-filled-top-{390-light,390-dark,360-large,420-light}`、`G12-manual-editor-filled-bottom-390-light`、`G13-manual-save-failure-390-light`、`G14-manual-save-success-390-light` | `personal-recipes-flow.*`。选中态与输入可读，底部可见保存/删除菜谱/取消；360/1.3 标签未截断。夹具一次性 503 时保留草稿并反馈“保存菜谱失败：隔离演示服务暂不可用，请保留草稿后重试”；重试成功详情显示新名、`QA_breakfast · 2 人份 · 7 分钟`、`QA_egg 2 pcs` 和步骤，但省略难度/餐次。编辑未提供批准稿的小节名输入，列 P2；照片先于基本字段、顺序及“未设置/进阶”措辞差异列 P3 |
| 编辑未保存确认与更新 | 编辑改名 `QA_manual_toast_edit`，系统返回再继续，保存更新；已实测 | `G15-edit-text-unsaved-confirm-390-light`、`G15-edit-update-success-390-light` | `personal-recipes-flow.*`。未保存修改返回出现继续/放弃确认；保存后详情标题更新，其余数据保留 |
| URL 导入与核对 | 输入 `https://fixture.invalid/tomato-egg`，读取仅发往本机 `/recipes/import`；已实测 | `G18-import-url-entered-390-light`、`G19-import-review-{390-light,390-dark,360-large,420-light}` | `personal-recipes-flow.*`。核对页显示夹具草稿 `番茄蛋花汤·导入草稿`、汤羹/2 人份/20 分钟、来源、食材与带“制作”分节的步骤，明示尚未保存；提供编辑并补充信息/确认保存/修改网址。草稿数据和来源完全虚构 |
| 导入预填编辑与回核对 | 预填编辑，改 `QA_import_tomato_egg`、`QA_soup`、简单/午餐、25 分钟，回核对；已实测 | `G20-import-editor-prefilled-{390-light,390-dark,360-large,420-light}`、`G21-import-editor-edited-390-light`、`G21-import-editor-bottom-390-light`、`G22-import-review-updated-390-light` | `personal-recipes-flow.*`。预填来源/草稿标注、字段和四模式可读；底部保留确定用量食材和带入分节，主动作“完成编辑，返回核对”。回核对更新菜名/分类/25 分钟且仍未保存，但不显示难度/餐次，记入 P2 |
| 导入确认保存 | 核对页确认保存，夹具 POST 成功；已实测 | `G23-import-save-success-390-light`、`G24-search-positive-*` | `personal-recipes-flow.*`。详情显示 `QA_import_tomato_egg`、`QA_soup · 2 人份 · 25 分钟`、来源/食材/步骤及已保存反馈，随后列表搜索命中。仅证明已有契约的夹具响应，不证明外部网站解析质量 |
| 空照片与原生候选 | 保存后的无照片菜进入添照；已实测 | `G25-photo-empty-390-light`；`G26-native-photo-picker-390-light` 原生适配单列 | 空态说明、选择照片、未选禁用清楚；原生 Photo Picker 只列隔离 AVD 扫描的纯虚构图 `qa-private-photo-candidate.jpg`，系统英文隐私文案不算产品缺陷 |
| 候选暂存、应用、替换和保存 | 经 Photo Picker 选生成图，预览→使用→编辑器→保存；已实测 | `G27-photo-replacement-staged-{390-light,390-dark,360-large,420-light}`、`G28-editor-photo-replace-staged-390-light`、`G29-photo-existing-replacement-staged-390-light`、`G30-editor-existing-replace-staged-390-light`、`G31-photo-replace-save-success-390-light` | `personal-recipes-flow.*`。预览新图、选择其他照片、移除/撤销、返回编辑/使用清楚。另草稿选中后放弃返回详情仍无照片；已有照片菜选中候选只暂存，提示保存前不替换；使用后编辑器显示新图/保存时更新，保存成功详情反馈并显示新图，证明暂存→确认→夹具上传/回传→刷新。G31 顶部截断黑字来自合成图自身的 `QA SYNTHETIC PHOTO` 标记被取景裁切，不是 App 文案叠压 |
| 删除确认与成功 | 私有详情点删除→确认；已实测 | `G16-detail-delete-confirm-{390-light,390-dark,360-large,420-light}`、`G17-delete-success-list-390-light` | `personal-recipes-flow.*`。确认层说明菜谱/照片从账号移除且本机生活资料不受影响，四模式无截断；确认后列表反馈“菜谱已删除”，2/500 计数正确，本机生活记录未动 |
| G 未运行边界 | 核心流程已走过，错误矩阵未穷举 | 待运行：会话 401/过期恢复、列表非 401 错误重试、导入接口失败/超时/非法网址、照片上传失败/重试、空账户空列表、手动空必填/非法数字逐项校验、500 条上限与长标题压力、列表行删除、真实分享与真实服务上传 | 无新 G P0/P1；静态/运行对齐差异见 P2/P3，不把未注入的错误写通过 |

## 原生系统适配单列

- `C12-native-sleep-timepicker`（390浅）：Android 传统时钟选择器叠在睡眠新增页上，深色/英文按钮均为系统控件；不因与 HTML 时间输入不同判缺陷。
- `D21-native-single-plan-date-picker-390-light`（390浅）：Android 日历日期选择器叠在生活计划页上，用于选择单次安排日期；系统字体/星期首列与 HTML 日期输入不同不判缺陷。
- `G26-native-photo-picker-390-light`（390浅）：Android Photo Picker 隐私文案、Photos/Albums、取消等为系统界面，只访问隔离 AVD 的生成图。此项与上述两张在元数据中标注 `evidenceKind=native-system-adaptation`、`validForCoverage=false`，保留 PNG/XML/JSON 但不计入 221 张产品证据。
- 文件导入/恢复实际经 Android DocumentsUI 选隔离文件，但入库截图是返回 App 后的预览/确认；没有把系统选择器外观误写成 App 页面。Material 3 按钮、筛选、开关、对话框、底部导航及已接受的系统字体降级也未作为缺陷。
- `ENV01-system-ui-anr`、`ENV02-system-ui-anr-recovery` 显示 Android **System UI** 无响应，ENV02 在恢复轮冷启动后点 Wait 恢复；它们是系统环境证据。E04 则确有 `com.yirenshi.meals` 主线程致命异常，两者不混写。

## 缺陷与复现优先级

### P0

未发现确认的 P0。

### P1：3 项均未关闭，冻结 APK 不通过全量验收

1. **V41-AND-RT-01 未来日生活状态可保存（D）。** 在隔离设备日 2026-12-15，正常路径“设置→生活计划”点日期 16，按 `D05` 显示“选择日期·2026-12-16”，填心情 3、精力 2、虚构短记 `QA_future_recheck_2026-12-16`，收起键盘后保存。`D08` 出现“删除”，周复盘由 1 天变 2 天并列出 `2026-12-16 · 查看明细`；`D06` 确认 IME 未遮当前输入。前序 `D01`–`D03` 在设备日 12-14 选 12-15 及 `evidence/health-journal-after-future-state.json` 提供同包历史佐证。批准 `life-flow.js` 明确未来日不可编辑/保存状态。影响：用户能把尚未发生的情绪/精力写入本机，周/月状态天数与均值被未来资料污染。已报告协调者 `msg_fe610c07c3bf`。修复方向是 UI 与持久化边界同时拒写未来日，保留为计划安排日期。
2. **V41-AND-RT-02 食谱/采购流程没有安排餐食日期入口（B）。** 正常 UI 从今日→食谱→选洋葱炒鸡蛋加入→列表份数→公共详情→采购→更新清单，`B01`、`B02`、`B03`、`A02`、`A03` 均无日期/安排这餐动作；用户只能立即生成或更新采购。批准 `meal-flow.js` 的“安排这餐”包含日期输入并回到今日/采购。影响：Android 不能按已批准流程指定未来餐日，是主流程缺失而非样式差异，已由原运行 QA 和任务卡登记。
3. **AND-REM-01 设置→提醒入口 App 致命崩溃（E）。** 正常路径“设置→提醒”，冻结 APK 立刻退回桌面。崩溃前可正常进入设置根页，已有 `E01-settings-root-*`、`E02-data-sync-*` 等正常 UI 证据；点击提醒后 `E04-reminders-empty-390-light` 实际截到桌面并已标 invalid，没有伪造提醒页。`crash-E-reminders-2026-12-15.log` 第 2–4 行记录设备时间 12-15 16:12:11.250、主线程 `FATAL EXCEPTION: main`、进程 `com.yirenshi.meals` PID 3085、`IllegalStateException: Vertically scrollable component was measured with an infinity maximum height constraints`；第 5–6 行精确帧为 `CheckScrollableContainerConstraintsKt.checkScrollableContainerConstraints-K40F9xA(CheckScrollableContainerConstraints.kt:35)`、`LazyListKt$rememberLazyListMeasurePolicy$1$1.invoke-0kLqBqw(LazyList.kt:187)`，第 28–31 行继续出现 `LazyListMeasuredItemProvider.getAndMeasure-0kLqBqw(LazyListMeasuredItemProvider.kt:55)`、`LazyListMeasureKt.measureLazyList-x0Ok8Vo(LazyListMeasure.kt:214)`、`LazyListKt...invoke-0kLqBqw(LazyList.kt:326)`，与一个 LazyColumn 在另一个 LazyColumn 的 item 中被以无限最大高度测量一致（栈为 Compose 帧，未保留 App 符号帧）。冻结源码只读核对：`SettingsScreen.kt:84` 用 `SettingsSubpage` 包裹 `ReminderSettings`，`:516-518` 将其作为 `item { content() }` 放入 `SettingsSubpageScaffold` 的外层 `LazyColumn`（`:529-538`）；`ReminderScreens.kt:102-106` 的 `ReminderSettings` 自身又有 `LazyColumn(Modifier.fillMaxSize())`。同一 `SettingsSubpage` wrapper 还用于健康数据（`:87-92`）、数据与同步（`:99-101`）、隐私与数据（`:102-104`）、使用规则（`:105-107`）；这些子内容及 `DeviceHealthSettings.kt` 是普通卡片/Column，文件中没有第二个 `LazyColumn`，并已分别在 E05/E07/E08/E09/E02 实际可达。生活计划使用 `SettingsSubpageScaffold` 直接提供 items，备份用独立 `BackupSettingsScreen`，账号用独立 `AccountSettingsScreen`；它们没有 Reminder 这组同向内层 LazyColumn。该同 wrapper 核对是只读源码判断，不替代修复后对健康/数据/隐私/规则入口的针对性回归。批准要求管理提醒而页面完全不可达，用户无法查看、添加、编辑、开关或删除提醒。已报告协调者 `msg_f3432289771b`，任务卡已登记修复要求；新包需独立指纹复测，不复用本轮冻结包结论，也未在崩溃入口反复点击。

### P2：有绕行或局部体验/能力缺口

1. **D 未保存草稿无离开确认并静默丢失。** `D17` 编辑虚构习惯标题为 `QA_walk_fixture_dirty`，系统返回后 `D18` 直接关闭回列表，旧值仍为 `QA_walk_fixture`，没有批准 `life-flow.js` 的继续填写/放弃并离开。用户输入被丢弃，只能重填；已保存记录未被破坏。
2. **D 单次计划删除无确认无撤销。** `D24` 在已保存的单次安排上点“删除”，安排立即消失，无确认层或撤销；误触后用户需重填日期和标题，与批准流程的破坏性操作保护不一致。
3. **D 有历史的重复系列没有删除入口。** `D12` 完成后及 `D14` 改期产生历史后，系列区只有编辑/结束日提示；批准 `life-flow.js` 要能确认删除系列及完成/跳过记录。用户无法清理已有历史的习惯，只能停未来生成，静态源码也以历史为空才允许删除。
4. **B 食谱列表缺少推荐菜图焦点。** `B01` 是统一小缩略图列表，批准 `meal-flow.js`/`meal-flow.css` 的默认推荐菜大幅主图与重菜名层级缺失；用户扫列表时所有条目权重相同，减弱暖纸与真实菜图的品牌/识别效果。可正常浏览，故为 P2。
5. **B 公共详情压入长内容对话框。** `B03` 在限定高度对话框内滚动，仅展示当前步骤；份数在列表行而非详情。批准稿为独立可滚动完整步骤详情并在详情内调份数；用户核对完整做法或临时改人数要退出弹层回列表，增加操作往返。
6. **B 烹饪步骤缺少独立专注页和完成回顾。** `B04`/`B09` 是嵌在采购/今日中的步骤卡，`B10` 完成后直接回今日显示已记一餐，无批准 `cooking.html` 的突出步骤阅读、结束确认/照片回顾。用户仍能逐步完成，阅读专注度和结束反馈较弱。
7. **E 恢复预览遇配置重建失效。** `E20` 在确认层打开时切换显示/主题/字号，提示资料或提醒实例变化并使“覆盖并恢复”禁用，必须重新选文件；原因对应预览快照未跨配置变更保留。用户旋转、换主题或系统字号后恢复流程中断，需多选一次；备份文件本身无损坏，重新选择后 E21–E24 可完成。
8. **G 详情和导入核对省略已选元数据，详情省略步骤分节。** `G04`/`G31` 详情只显示分类/份数/时间，`G22` 编辑选择简单/午餐并回核对仍不显示；批准 `personal-recipes-flow.js` 详情/核对展示餐次与难度，详情步骤还展示 section。`G08` 编辑器可见带入的“制作”，但详情只剩编号步骤。影响是用户无法在提交前/保存后确认这些字段是否保留，需再进编辑；现有证据不表示数据被丢弃，静态映射显示模型保留，不应误报数据丢失。
9. **G 手动编辑无法填写步骤小节名。** `G12` 底部节点只有步骤正文、删除步骤、添加步骤；批准 `personal-recipes-flow.js` 每步有“小节名（可选）”。导入带入的分节可显示/保留，但用户不能手工给步骤命名或改分组，削弱结构化做法的编写能力。
10. **静态映射已确认的 D 日常状态发现性。** `A01`/`A07` 今日页主要呈现安排、提醒收件与健康，状态编辑器实际入口在设置生活计划/日期明细；批准 `life.html` 把日常状态作为更靠前的主任务。用户记录当天心情/精力需多级导航，容易找不到。此项是源码映射与运行入口位置的共同结论，不另称本轮新增 P0/P1。

### P3：细节与对齐打磨

1. **D 小尺寸/大字号排版。** 390 浅色 `D04`/`D08`/`D11` 的“清空”被挤成上下单字；360dp/1.3 的 `D04` 周日期把两位数拆成两行单字，`D20` 遮罩后的“周月复盘”也换行。仍可操作/辨认日期，但扫读节奏和按钮观感变差。
2. **E 360/1.3 恢复备份文件名换行。** `E17-restore-backup-confirm-top-360-large` 中 `qa-full-backup.json` 在窄值列把末尾字符换行，内容仍可读，未截断操作按钮。
3. **E 健康文件提示计数口径。** `E09` 写“已从文件读取 5 条睡眠与运动记录”，实际列出睡眠 2 + 运动 2 = 4 条；水记录被总数计入却不在该预览，易让用户怀疑有记录遗漏，应统一为实际预览分类口径或明确包含饮水。
4. **G 编辑表单顺序与措辞。** `G12` 先照片区、后菜名，难度/餐次先于份数/用时；批准 `personal-recipes-flow.js` 先名称/分类/份数与用时，再难度/餐次、照片。原生使用“未设置/简单/中等/进阶”，批准是“未填写/简单/适中/较难”。功能可完成，但长表单扫读顺序和难度措辞有轻微偏差。
5. **G 详情动作层级与批准稿不同。** `G04` 返回/编辑/删除在顶部同等文字权重，批准稿为底部次级删除+主要编辑。Android 顶部操作常见且删除有确认，故列为层级对齐观察；用户找到主要编辑/破坏性操作的位置与视觉优先级不同于已批准方案。

## 清理与交接

收尾在证据审计、实图查看和报告落盘后执行：先用 `adb -s emulator-5584 reverse --remove tcp:3001`、`adb -s emulator-5584 emu kill` 关闭唯一 AVD；核实 PID 30756/29084 的命令行都指向本 runtime 的 `fixture_server.py` 后仅停止自有夹具，父/子进程已退出。清理结果保存 `runtime/cleanup-result-2026-12-16.json`：约 2026-12-16 01:31:56 +08 实查 `adb devices` 无设备、3001/5584 无监听、无自有 PID 30756/29084/32572/11576 残留、冻结 APK 仍为上述大小与 SHA-256。`runtime/fixture-server.pid`、`fixture-server.ready` 是保留的过时运行标记，不对应活动进程或端口；没有动任何其他 AVD、用户设备或非自有服务。

交接材料均在 `android/.gradle/v41-visual-runtime/`：

- `evidence/`：236 PNG、对应 XML、235 元数据 JSON、P1 本机导出与旧无效图原件。
- `screenshot-manifest-2026-12-16.json`：每项分类、页面、入口/观察、模式、APK 指纹、serial、PNG/XML/JSON 路径与 SHA-256、节点一致性；`final_audit.py` 可重算（设备关闭后仅跳过已安装 APK 实时查询，磁盘和历史字段仍可审）。
- `sheets/`：实际查看用联系表、来源 JSON，以及 `native-system-adapters.png`；`references/approved-html-2026-12-15/` 仅是本轮早期查看的批准 HTML 渲染依据，从未计入原生截图。
- `runtime_qa.py`、`scenario_tools.py`、`capture_state.py`、`contact_sheet.py`、`final_audit.py`、`fixture_server.py`、各批 `run_*.py`：ADB 采集、模式配置、联系表、审计及仅本机夹具源码。`fixtures/` 与 `crash-E-reminders-2026-12-15.log` 保留虚构资料、合成照片与崩溃日志，不含应披露的真实凭据或认证头。
- `phase-checkpoint-2026-12-15.md` 记录恢复阶段矩阵和最终盘点；正式结论以本报告与清单为准。共享推进计划和 QA 索引未由本 worker 修改。
