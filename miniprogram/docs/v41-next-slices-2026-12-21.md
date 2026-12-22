# 小程序 V4.1 下一波适配切片建议（2026-12-21）

本文件按当前小程序工作树源码、现行小程序 contract/feature-map、HarmonyOS V4.1 页面与模型、仓库审计报告及 Orca worker 回执做静态规划。没有运行 Node 测试、微信开发者工具、网络请求、账号或设备；源码和 worker 记录不能替代微信运行验收。

## 已定事实与最终态基线

- 全量对齐 HarmonyOS V4.1 是已定目标；早期游客首冲范围不能继续用来删减目标。已批准 `design/v4/quiet/` 是视觉与行为基线，微信可采用原生控件，但需保留流程、内容和状态。（`miniprogram/docs/v41-parity-2026-12-21.md:7,58-61`；`design/v4/推进计划.md:155-180,209-216`）
- 健康、餐食、计划、习惯、状态和提醒属于本机资料；认证只服务账号和私有菜谱，不得带入生活/健康日志或自动云同步。（仓库 `AGENTS.md:10,14-18`；`backend/CONTRACT.md:239-241`；`miniprogram/docs/feature-map.md:17`）
- `miniprogram/app.json:3-20` 登记 18 条活动路由：今日、食谱、采购、统计；菜谱详情、选菜、食材发现、烹饪、完成；历史、设置、单次计划；账号、个人菜谱、菜谱编辑；生活记录、提醒、数据工具。前四项是 tab。（另见 `miniprogram/docs/contract.md:63-88`。）
- 当前 14 个 utils 为 `account.js`、`catalog.js`、`cooking.js`、`discovery.js`、`journal.js`、`life.js`、`personal-recipes.js`、`share.js`、`shopping.js`、`state.js`、`storage.js`、`today.js`、`transfer.js`、`trends.js`。（`miniprogram/docs/contract.md:38-57`）路由登记与模块存在只证明有源码调用面，不证明微信渲染或真机效果。
- 最终态随包公共目录不是四道合成菜：`miniprogram/pages/recipes/catalog-data.js:1-3,970` 与 `miniprogram/docs/contract.md:34` 记录内容版本 2.0.0、15 道在架菜和 14 道 legacy；搜索、筛选、收藏、发现、分享及下架只读边界见 `miniprogram/docs/catalog-review.md:7-12`。在线刷新仍未配置，见 `miniprogram/docs/feature-map.md:13`。
- 生活/提醒已有真实页面与本机调用链：重复规则、状态、完成/跳过/恢复和周月回顾在 `pages/life/**` 与 `utils/life.js`；提醒规则、稍后、忽略、记录在 `pages/reminders/**`、今日页与 `utils/life.js`。页面打开时才处理提醒，没有系统推送。（`miniprogram/pages/life/index.js:85-193`；`miniprogram/utils/life.js:51-175,195-301`；`miniprogram/pages/reminders/index.js:82-161`；`miniprogram/docs/feature-map.md:9-12`）
- 账号页和个人菜谱页也已登记，本机增改删、编辑草稿和照片路径处理已实现；但默认账号 repository 没有 serviceUrl 或 transport，且要求 domainApproved、reviewApproved 才会报告 ready。（`miniprogram/utils/account.js:106-124,244-251`；`miniprogram/docs/contract.md:36,57,81`）
- 数据工具已有 Journal v1–v3 备份恢复预览和 life-v1 选择性导入/导出，不是只靠 Storage 内部快照。（`miniprogram/pages/data-tools/index.js:18-36,70-127,147-217`；`miniprogram/utils/transfer.js:323-400,451-488`）文件写入私有沙盒、选文件和恢复效果尚无本轮微信环境证据。（`miniprogram/docs/feature-map.md:16,31`）
- HarmonyOS 对照锚点已直接复核：`app/entry/src/main/ets/pages/Main.ets:145-231,252-273,1163,1375-1467,1744-1804`、`app/entry/src/main/ets/pages/Index.ets:303-423,565-628`、`app/entry/src/main/ets/pages/Today.ets:430-435`、`app/entry/src/main/ets/pages/Weekly.ets:1-17`、`app/entry/src/main/ets/pages/Settings.ets:684-724,1006-1126,1837,2002-2005,2084-2086,2300-2330`、`app/entry/src/main/ets/pages/Account.ets:25-26,268-316`、`app/entry/src/main/ets/components/LifeWorkspace.ets:708-743`；对应数据层为 `app/entry/src/main/ets/model/Journal.ets:36-94`、`app/entry/src/main/ets/model/WeekReview.ets:31-93`、`app/entry/src/main/ets/model/AccountSession.ets:7-12`、`app/entry/src/main/ets/data/AccountRepository.ets:79-315`、`app/entry/src/main/ets/data/JournalFile.ets:251-268`、`app/entry/src/main/ets/data/LifeTransfer.ets:101-160`、`app/entry/src/main/ets/data/LifeReminderService.ets:1-111`、`app/entry/src/main/ets/data/CatalogSync.ets:282-436` 与 `app/entry/src/main/ets/data/HealthServiceImport.ets:17-61`。

### 旧差异审计与 worker 证据的处理

`miniprogram/docs/v41-parity-2026-12-21.md` 是较早的静态快照。其“4 道合成菜”以及重复生活、提醒、账号、备份迁移、分享均缺页面/调用链的结论（`miniprogram/docs/v41-parity-2026-12-21.md:25,34-43`）已被当前源码及较新的 `miniprogram/docs/contract.md`、`miniprogram/docs/feature-map.md` 和专项复查报告推翻；其 G0–G4 排期（`miniprogram/docs/v41-parity-2026-12-21.md:81-84`）也以这些过时缺口为前提，不能直接当作本波任务。仍适用的缺口是：今日健康表单入口比 HarmonyOS 多绕一步、生活回顾未合并餐食/健康明细、微信提醒没有推送、服务地址/隐私配置未就绪、平台文件与页面尚未实测。

本轮也核对了 Orca run `run_fbc64c08aae1` 的全部 worker_done 回执：小程序骨架（seq 361）、页面组 B/存储/QA/页面组 A/同步（444、445、455、459、465）、V4.1 差异审计（499）、账号与个人菜谱（525、547）、生活首轮和今日兼容（531、533）、数据工具和迁移（534、546、551）、离线目录与分享（542、557）、文档口径（553）、生活与提醒硬化（558）。早期 escalations seq 427-430 对应范围后来已有存储、页面和 QA 的成功完成回执；生活复查首轮失败回执 seq 545 由 seq 558 的成功复查接续。不把这些失败重试当作当前失败，也不把不同时点测试数拼成一次当前全绿结果。当前 route 数与 `miniprogram/docs/qa-miniprogram.md:9-22` 所记 12 路由不一致；专项报告的测试摘要不是本轮重跑结果。来源报告分别为 `miniprogram/docs/account-review.md:3-30`、`miniprogram/docs/catalog-review.md:7-34`、`miniprogram/docs/transfer-contract-audit-2026-12-21.md:5-7,24-26,67,109-111`。

## 建议切片（按用户收益和依赖排序）

### S1 · 今日页健康记录直达（P1）

**功能差异：** HarmonyOS `Today.ets` 从今日底部直接提供饮水、睡眠和运动记录入口；小程序今日已有 +250、身体摘要、生活状态与提醒操作，但身体行统一进入历史页，再从历史选择新增/编辑，记录睡眠或运动多一层导航。（`app/entry/src/main/ets/pages/Today.ets:430-435`；`app/entry/src/main/ets/pages/Main.ets:1163`；`miniprogram/pages/today/index.wxml:34-35`；`miniprogram/pages/today/index.js:122-131,231-234`）

**写入边界：** 仅改 `miniprogram/pages/today/**` 与必要的 `pages/history/**` 入口；复用现有 Journal 健康记录写入，不新增字段或网络调用。生活状态仍由 `pages/life/**` 维护，提醒回应仍走当前本机调用链。

**依赖：** 只依赖现有 `utils/state.js`、健康记录模型和历史表单；无需 Backend、shared contract、serviceUrl、隐私授权或消息模板。

**可验证验收：** 从今日一次到达饮水、睡眠、运动表单并返回；保存成功后今日摘要、历史和周/月健康统计一致。跨夜睡眠归起床日；空值、非法时间、只读未来日期和本机写失败均不产生半条记录，失败时保留输入并可重试。

**闸口：** 代码与本机数据回归可独立完成；主动作布局、键盘及窄屏滚动需要 DevTools/真机确认，不能用静态绑定检查代替。

### S2 · 生活回顾并入餐食与健康明细（P1）

**功能差异：** HarmonyOS `LifeWorkspace.reviewPage()` 同屏给出心情/精力均值、状态天数、习惯完成次数，以及期间餐食和健康指标，并提供逐日入口；小程序 `生活回顾` 目前只展示心情、精力、习惯和状态行，餐食与健康另在统计/历史页面。（`app/entry/src/main/ets/components/LifeWorkspace.ets:708-743`；`miniprogram/pages/life/index.wxml:68-72`；`miniprogram/utils/life.js:161-175`；`miniprogram/pages/stats/index.js:6-9,173-222`）

**写入边界：** 先只写 `miniprogram/pages/life/**`（如需共享派生值再由 life slice owner 改 `utils/life.js`）；回顾读取现有 `Journal.life`、`entries`、`local.cooking`，不新增或改写持久字段，也不重复做 `stats` 的主图。

**依赖：** 复用现有 week/month 日期与统计函数。与 S1 可并行，二者都只读写本机 Journal；S2 不依赖 S1 完成。

**可验证验收：** 周/月回顾显示已记录状态天数（包括仅有短记日）、仅以非空分数计算的心情/精力均值、按习惯和日期计数的完成次数，以及餐食/饮水/睡眠/运动期间汇总；一餐多道菜只计一餐，睡眠按已保存的起床日分钟计算，未来日期不纳入回顾。点逐日条目可回到该日餐食/健康明细；空周期和仅短记场景可读。

**闸口：** 不受 serviceUrl、隐私或模板阻塞；周/月密度、窄屏可读性、点按触控范围仍需 DevTools/真机核对。

### S3 · 备份与 life-v1 迁移安全收口（P1，先定边界）

**功能差异：** 小程序备份对象是 Journal；本机个人菜谱、草稿与照片分存 RECIPE_KEY/DRAFT_KEY/沙盒文件，不在 Journal v3 备份中。（`miniprogram/docs/contract.md:21,31,36`；`miniprogram/utils/personal-recipes.js:4-6,121-169`）HarmonyOS Journal 模型将 `local.recipes` 放在 Journal 中，`JournalFile.exportJournal()` 导出整个 Journal JSON。（`app/entry/src/main/ets/model/Journal.ets:63-65,82-95`；`app/entry/src/main/ets/data/JournalFile.ets:251-258`）因此两端“完整备份”的本机菜谱覆盖口径不同；照片二进制是否纳入 HarmonyOS Journal 文件也需单独核实，不能假定已打包。另有已记录的 life-v1 接收范围差异：共享 schema 只在 `data` 明确禁止额外属性，小程序还拒绝根对象和各类记录的未知字段。（`shared/transfer/life-v1.schema.json:4-23,28-98`；`miniprogram/utils/transfer.js:16,54-110`；`miniprogram/docs/transfer-contract-audit-2026-12-21.md:5,11-26`）

**写入边界：** 本机 slice owner 限于 `miniprogram/pages/data-tools/**`、`utils/transfer.js`、个人菜谱本机存储映射和对应测试。是否把本机菜谱/照片纳入“完整备份”需先冻结产品口径；是否封闭 life-v1 根/记录对象及包内重复策略需 shared owner 决定。不能在小程序单端改 shared schema、backend 或偷偷上传资料。

**依赖：** 依赖两项明确决定：备份包含范围与失败/删除提示；life-v1 未知字段、包内同/异内容重复和目标单独确认规则。life-v1 没有 HTTP 上传/同步合同，数据继续经用户选文件和本机写库。（`miniprogram/docs/transfer-contract-audit-2026-12-21.md:7,67,109-111`；`backend/CONTRACT.md:240`）

**可验证验收：** 按决定后的范围做完整样例导出→导入→再次导入，逐类核对目标、健康（含 zone/source）、单次计划、series/occurrences、状态短记；空类别不清库、冲突保留本机、目标需独立确认、取消零写入、过期预览拒绝、部分写失败旧库保持。若“完整备份”纳入菜谱/照片，需包含其清单/字节并证明恢复读回，否则在页面明确列出排除项。

**闸口：** 不依赖 serviceUrl、账号或消息模板；最终文件选取、沙盒路径、导出可取回及恢复回读卡微信基础库/真实设备。schema 口径未定前不得把现有严格校验称为“四端 schema 完全一致”。

### S4 · 账号与私有菜谱真实服务接通（P1，外部配置闸口）

**功能差异：** 小程序已具备账号和个人菜谱 UI、本机菜谱/照片草稿及可注入 repository；生产默认仓库因没有 serviceUrl/transport 而拒绝远程操作。HarmonyOS Settings/Account 已接登录、会话、私有菜谱、网页导入草稿和照片分阶段保存，后端契约已有相应接口。（`miniprogram/utils/account.js:106-124,147-171,193-218`；`miniprogram/docs/contract.md:36,57,81-84`；`backend/CONTRACT.md:98-111,189-243,245-255`）

**写入边界：** 仅在 `miniprogram/utils/account.js`、`pages/account/**`、`pages/personal-recipes/**`、`pages/recipe-edit/**` 与账号测试接真实 transport；调用仅限认证、私有菜谱、导入草稿和菜谱照片端点。Journal、健康、提醒、计划、餐食与生活状态保持本机，不能借登录同步。

**依赖：** 当前缺少正式 serviceUrl/transport；必须先有 HTTPS 合法域名、微信后台通信域名与隐私配置、真实测试账号及账号/照片隐私审批。账号 worker 报告工作树的 AppID 描述与 owner F 盘已配置并导入的后续记录指向不同工作区；`miniprogram/docs/contract.md:3,92` 已区分这两者。配置/导入不等于编译、登录或真机验收。

**可验证验收：** mock 与真实服务分别验证注册/登录/退出/失效恢复、跨账号隔离、导入预览确认、文本成功但照片失败时只重试照片；捕获所有请求体，断言没有任何生活、健康、提醒或餐食字段。真实端到端必须在已批准域名和测试账号上完成，不能拿 mock 通过替代。

**闸口：** 明确卡 serviceUrl、HTTPS 域名/隐私授权与真实服务；照片相册取消、移动端文件路径和登录页面需要 DevTools/真机。缺任一项时可交付 mock/本机路径，但不得称“账号与私有菜谱全量对齐”。

### S5 · 提醒机制平台等价（P2，消息模板/设备闸口）

**功能差异：** HarmonyOS 使用 `LifeReminderService` 系统排程并从 Main 处理；小程序当前已能编辑类别/时间/重复日/启停，且在页面打开时记录、稍后或忽略，明确不推送。（`app/entry/src/main/ets/data/LifeReminderService.ets:1-111`；`app/entry/src/main/ets/pages/Main.ets:252-273,1375-1419`；`miniprogram/pages/reminders/index.js:82-161`；`miniprogram/docs/feature-map.md:12`）

**写入边界：** 规则、稍后和已处理状态继续只写本机 `Journal.life.reminders`。如需微信订阅通知，新增部分只能处理用户授权的提醒事件，不上传健康/生活记录；当前页面打开时处理作为拒绝授权或未配置时的可用 fallback。

**依赖：** 先由产品/平台确认是否必须等价于系统推送。若选订阅消息，需要微信通知模板 ID、用户逐次授权流程及服务端发送能力；当前后端合同未定义提醒投递端点。

**可验证验收：** 真机上分别验证同意/拒绝模板、规则编辑和停用、到时记录/稍后/忽略、重启及重复打开；实际触发时刻、失败提示与 fallback 符合所选机制。拒绝权限时本机规则仍可管理，不产生任何未经用户动作的健康记录。

**闸口：** 卡消息模板、服务端投递能力及真机；仅把模板配置、页面倒计时或打开页时展示称作“通知已完成”不合格。

### S6 · 公共目录版本刷新与回退（P2，保持离线可用）

**功能差异：** 当前随包正式目录与本机缓存已满足离线浏览、筛选、发现和下架回看；HarmonyOS 另有 CatalogSync 发布快照刷新，小程序未配置在线目录端点。（`miniprogram/utils/catalog.js:170-210`；`miniprogram/docs/contract.md:34`；`app/entry/src/main/ets/data/CatalogSync.ets:282-436`）Backend 已有公开 release manifest 与按哈希取图合同。（`backend/CONTRACT.md:25-31`）

**写入边界：** 仅写公共目录缓存、图片缓存及 `utils/catalog.js`/菜谱页的版本显示；不触碰 Journal 私人记录、个人菜谱、认证或生活数据。只接受合同中的公开目录与照片内容。

**依赖：** 经批准的 catalog serviceUrl/HTTPS 合法域名和微信通信域名配置；服务不可用时继续使用 2.0.0 随包目录。账号隐私审批不是公开目录数据的授权理由，仍需单独说明请求内容和缓存边界。

**可验证验收：** 新版本仅在 manifest、图片字节数及 SHA-256 全部有效后整体启用；断网、404、哈希错、部分图片失败和损坏缓存均回退到完整旧版本，不混用版本；旧菜仍可回看且不能加入新餐；无配置时无网络请求。需 mock 覆盖故障矩阵，真实域名/图片和微信环境另验。

**闸口：** 卡批准 serviceUrl、合法域名和 DevTools/真实设备网络缓存实测；当前离线 2.0.0 可用，故排在账号/本机流程之后。

## 不作为本波“假完成”的平台差异

HarmonyOS Health Service 不能直接移植到微信运行时。当前小程序可手动记录健康数据，也可经 life-v1 文件导入/迁移；这不等于系统健康平台读取。若要覆盖该能力，需先有微信官方能力与授权证据，或冻结可用的兼容文件格式和冲突预览，然后在真实设备验证；不能凭一个文件选择器宣称 Health Service 对齐。（`miniprogram/docs/feature-map.md:8,16`；`app/entry/src/main/ets/data/HealthServiceImport.ets:17-61`；`产品功能地图与生活功能开发计划.md:43,50-57`）

以上切片不合并成“八小时全部完成”。S1/S2 是本机业务和 UI 收口；S3 等待数据边界决策并需要微信文件验收；S4–S6 均有明确外部配置/平台闸口。任何 gate 未通过时，交付回执应标出已实现的源码部分和未通过的真实环境部分。
