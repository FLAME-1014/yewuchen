# V4.1 四端统一矩阵 23 项跨端审计（2026-12-22）

本报告按需求矩阵 C:/Users/25618/.orca/bots/bot-6/yewuchen-四端功能开发需求表-2026-12-21.md、miniprogram/docs/contract.md 和 miniprogram/docs/feature-map.md 核对。比较依据是当前 C 盘小程序 worktree 与当前 C 盘 HarmonyOS worktree。小程序路径为 C:/Users/25618/orca/workspaces/yewuchen/yewuchen-miniprogram/miniprogram；HarmonyOS 原指定的 C:/Users/25618/orca/workspaces/yewuchen/e03-harmony 不存在。按协调者只读定位指示，HarmonyOS 比较端使用 Orca 清单确认的 C:/Users/25618/orca/workspaces/yewuchen/yewuchen-time-harmony，源码入口为 app/entry/src/main/ets。F:/AI/hmDevCode/yewuchen 是单独镜像快照，结果单列，未拿 F 盘内容推断 C 盘当前行为。

审计覆盖需求矩阵 2026-12-21 文件中的全部 23 个统一 ID。源码路径均带物理行号和符号，描述的是当前文件中的实现逻辑，不代表平台运行。证据等级：S=当前 C 两端源码静态；N=Node/Mock 自动化或只读 Node 数据内容比较；D=微信 DevTools 编译；R=真实设备。状态“已对齐”要求端侧源码行为证据，且涉及运行、布局或系统 API 的结论须有对应平台证据。本轮 D、Harmony DevEco/HAP 构建和 R 均未执行；Service Port 保持关闭。没有访问真实账号或个人资料。

## 当前 worktree 与镜像快照

- 小程序 C worktree：C:/Users/25618/orca/workspaces/yewuchen/yewuchen-miniprogram，分支 FLAME-1014/yewuchen-miniprogram，HEAD 494fa804f1b4826abd9ef168b7131f8180d15638。小程序目录在该 worktree 中显示为未跟踪目录；本报告按工作树当前文件审计，不把 HEAD 单独当成这些文件的内容版本。
- HarmonyOS 当前 C worktree：C:/Users/25618/orca/workspaces/yewuchen/yewuchen-time-harmony，分支 FLAME-1014/yewuchen-time-harmony，HEAD 同为 494fa804f1b4826abd9ef168b7131f8180d15638。审计时 app/entry/src/main/ets 下已有四个修改文件（data/CatalogSync.ets、model/RecipeDiscovery.ets、pages/Index.ets、pages/Settings.ets）；另有 Harmony 测试和 QA 文件改动。本轮只读，未写入这些目录。
- 写入本报告前，F 盘小程序镜像与 C 两边各 160 个文件，逐文件 SHA-256 一致 160/160、差异/缺失 0。覆盖当时存在的 docs、页面、utils、tests、资源和项目配置文件；未读取或回显配置内容。本报告随后只新增于 C 盘，因此不属于上述 F 盘哈希快照。
- F 盘 HarmonyOS ETS 快照：C 与 F 的 app/entry/src/main/ets 各 45 个文件，SHA-256 相同 25 个、不同 20 个。F 盘只能代表自己的 main 镜像快照。
- HarmonyOS rawfile 资源各 16 个文件，15 个哈希相同；recipes.offline.json 哈希不同：C 为 3D7CB4936F72626481415FBF95CC6D416F775A45C8F14979230B66B7B686BA4E，F 为 30887D46496806EE7068D74A646CAC768935085EF62D6880582EFE02E35A63E7。对 C、F JSON 实际字段做规范化只读比较，两包均为 2.0.0、15 active、14 legacy，内容相同；这是独立的 F 内容比较，不由 C 推断 F。
- 当前小程序 pages/recipes/catalog-data.js 与当前 C HarmonyOS rawfile/recipes.offline.json 做规范化 Node 只读比较，contentVersion、updatedAt、active/legacy 全数组、discoverRule 与 filterRule 均完全相同，计数为 15 active、14 legacy。目录记录层面已对齐；搜索/筛选入口和在线更新策略仍有差异。

下表中“矩阵优先级”保留 owner 确认矩阵的阶段/顺序；“差异级别”按项目 P0–P3 影响定义。当前小程序 Node/Mock 证据是本轮在该 C 目录执行的：node scripts/check.js 通过（18 路由、60 JS、21 WXML、219 绑定，未发现 wx 网络 API）；node tests/run.js 23/23；node tests/integration.test.js 8/8；node tests/v41-wave3-transfer.test.js 15/15；node tests/wave5-meal-core.test.js 2/2；node tests/today-health-entry.test.js 3/3；node pages/life/tests/review.test.js 3/3；node tests/account-hardening.test.js 通过；node tests/life-hardening.test.js 20/20；node tests/transfer-hardening.test.js 8/8。它们是 Node/Mock 逻辑证据，不是 DevTools、微信运行时、HarmonyOS 构建或真机证据。

## 23 项逐条结果

| ID / 矩阵优先级 | 状态 | HarmonyOS 当前 C 源码与行为 | 微信小程序当前 C 源码与行为 | 差异、用户影响、根因与可执行后续任务 | 证据等级 |
|---|---|---|---|---|---|
| A-01 / P0/S1 | 部分 | pages/Main.ets:1424、1490、1576、1744、1865-1871 的 todayTab、recipesTab、shoppingTab、statsTab 构成四个主入口；pages/Index.ets:636 onBackPress 管理餐食子流程返回。 | app.json:2-20、29-38 登记 18 路由和四个 custom tab；pages/today/index.js:282-293 用 navigateTo/switchTab 并给失败提示；today/index.wxml:8、21 有欢迎读取错误和今日错误重试。 | P1：源码入口齐全，但微信 tab/页面栈、参数返回和错误态在平台未走通；用户可能遇到无法返回或跳错页。任务：真机逐项跑四 tab 与 14 子页路由、来源返回、坏 query、Journal 读取错误和空页恢复。 | S+N：scripts/check.js 静态路由；D、DevEco、R 未验 |
| A-02 / P1/S1 | 部分 | pages/Main.ets:347、595-621 currentMeal/heroActionLabel/heroActionIntent/runMainAction 根据餐次 phase 进入选菜、采购或续做；pages/Main.ets:1521-1531 显示续做步数。 | pages/today/index.js:151-175 renderJournal 派生底部动作；:246-275 runMainAction 按 phase 进入选菜、采购、烹饪或完成页。 | P1：状态决策在源码中同向，导航与真实持久化恢复仍未实测。任务：覆盖空餐、已排菜、待买、烹饪中、已完成和未来日，从今日进入并返回后核对主动作。 | S+N：tests/run、integration；D/R 未验 |
| B-01 / P0-P1/S1 | 部分 | model/RecipeDiscovery.ets:56、104-120 findRecipes/browseRecipes/setFavorite 支持关键词、食材、时间、类别、难度、餐次和收藏；pages/Main.ets:1490 recipesTab；data/CatalogSync.ets:284-310、410 读随包/已安装目录并提供 refresh。 | pages/recipes/catalog-data.js:2 为 2.0.0 正式包；utils/catalog.js:170-200、221-320 读随包/缓存、最近做过、搜索筛选和推荐；pages/recipes/index.js:30-82、88-90 管页面空结果恢复和推荐。 | P1：当前两包 29 条记录完整字段静态相同；但入口筛选不等价：Harmony 提供时间、类别、难度、餐次等筛选维度，小程序页面用“15 分钟/新手/收藏/早餐”等固定筛选，食材发现另页。在线更新在 Harmony 可设 endpoint，小程序明示未配置更新服务。任务：冻结可见筛选映射，并补跨端目录 ID/字段和筛选样例对照。 | S+N：Node 目录全对象比较、tests/run；D/R 未验 |
| B-02 / P1/S1 | 部分 | pages/Index.ets:840-844 份数步进器；model/MealShopping.ets:20-28 更新选择和购物阶段；model/ShoppingList.ets:79-116 按份数合并同名同单位食材并保留来源。 | pages/recipe/index.js:69-100 变更份数、加入当前餐并拒绝第三道菜；pages/select/index.js:45-72 按 1-12 份选择；utils/shopping.js:7-59 生成合并清单。 | P2：两端源码均有最多两菜、每菜 1-12 份和原方说明；实际返回来源、保留选菜、长原方和窄屏详情显示未验。任务：真机从详情改份数、来回选菜、两菜重算采购并核对原方 ingredientNotes/适量文案。 | S+N：tests/run、integration；D/R 未验 |
| B-03 / P1/S1 | 部分 | pages/Main.ets:802-811 sharePendingShopping，:1636 触发分享；model/ShoppingList.ets:107-116 关联食材来源。分享入口只构造待买项、菜谱来源和简短备注的文本。 | utils/share.js:35-75 shoppingShare/readShoppingShare 将待买食材、来源和备注写进 query；pages/shopping/index.js:143-156、244-245 控制分享及只读接收页，已买项不进 payload。 | P2：字段边界源码明确，但载体分别为 Harmony 原生文本分享和微信页面 query；实际分享面板、超长 query、取消/接收行为未知。任务：对照两端实际分享内容，验证仅待买项、没有已买、Journal、账号或生活日志，并测取消和无效 query。 | S+N：源码字段；D/R 未验 |
| B-04 / P1/S0 | 部分 | model/Cooking.ets:33-66 checkIn 以 mealId 关联和幂等完成；model/CookingReview.ets:7-32 允许评分/分钟省略并按原记录 ID 编辑；pages/Index.ets:498、1195-1216 管步骤及完成回顾。 | utils/cooking.js:101-169 start/finish/resume；pages/done/index.js:66-104 评分和分钟可留空、重复提交复用餐记录；pages/cook/index.js:80-126 采购门禁和续做。 | P2：源码和 Node/Mock 已覆盖空回顾、幂等、失败留值；Harmony ArkTS 测试文件存在但本轮未运行，微信冷启动/后台恢复未验。任务：设备中断后从今日恢复同一 mealId、空回顾完成一次、历史编辑保留 ID。 | S+N：tests/run、integration、wave5-meal-core；D/DevEco/R 未验 |
| C-01 / P2/S0 | 部分 | pages/Main.ets:672、pages/Today.ets:135-190 openHealth/saveForm/quickWater/deleteEntry 处理本机饮水、睡眠、运动增改删；components/HealthUndoBar.ets:24-37 提供限时撤销。 | pages/today/index.js:277-287 从 Today 跳到预置表单或 History；pages/history/index.js:89-166 新增、保存、删除；utils/state.js:72-200 严格读取和更新 Journal。 | P2：手工本机 CRUD、跨夜睡眠和失败保留有源码/Node 依据；Harmony Health Service 导入单列 E-02，不等同手工记录。设备上的 wx Storage 回读、删除撤销及跨夜日期未验。任务：真机录入/编辑/删除三种记录，测跨夜睡眠、撤销和失败重试。 | S+N：today-health-entry、life/storage 逻辑；D/DevEco/R 未验 |
| C-02 / P2/S1 | 部分 | model/WeekReview.ets:51-93 periodTrend/summarizeWeek 汇总周月餐食和健康；components/LifeWorkspace.ets:708-743 reviewPage 给 mood、energy、状态日、习惯和逐日餐食健康入口。 | pages/life/index.js:33、185、289 reviewView/openReview/openDayHistory；utils/life.js:161-175 review；pages/life/tests/review.test.js 覆盖均值、空值、同餐计数和逐日跳转。 | P2：两端源代码均组合餐食与健康；本轮 Node review 3/3。月份密度、未来日期在真实日历 UI 上的可读性和逐日入口尚未设备核验。任务：真机查空周/月、跨月、只有短记、单餐多菜和逐日 History 参数。 | S+N：review.test.js 3/3；D/DevEco/R 未验 |
| D-01 / P3/S1 | 部分 | model/Journal.ets:18-50、82-94 定义 life series/occurrences/states/reminders 和 Journal v3；components/LifeWorkspace.ets:429-430、549-562 编辑 mood/energy 1-5 与选填值。 | utils/life.js:51-61 saveState；pages/life/index.wxml:98-100 提供选填 mood/energy，页面另存短记；Journal v3 独立 life 字段。 | P2：字段和本机行为源码对应，Node 的 life-hardening 20/20；无 DevEco/微信读屏或字号实际证据，不能等同视觉交付。任务：设备核对空值均值、只写 note、编辑失败保留、长文本和大字号。 | S+N：life-hardening 20/20；D/DevEco/R 未验 |
| D-02 / P3/S1 | 部分 | data/LifeService.ets:78-165 lifeTasks/changeLifeTask/saveLifeSeries 生成按 seriesId+day 的 occurrence 并支持 done/skipped/pending；components/LifeWorkspace.ets:198-268 处理系列编辑与按日状态切换。 | utils/life.js:72-140 tasksForDay/changeTask/saveSeries；pages/life/index.wxml:44-47、61 有完成/跳过/恢复/规则入口。 | P2：规则和历史分开存的逻辑已在两端源码中；Node/Mock 覆盖跨日状态和旧快照保护，真实跨周/月操作、返回草稿保留未验。任务：设备按周/月新建重复规则，改期/跳过/恢复后回看原发生日。 | S+N：life-hardening 20/20、review 3/3；D/DevEco/R 未验 |
| E-01 / P4/S1 | 部分 | data/LifeReminderService.ets:1-111 使用 reminderAgentManager 申请权限、发布/撤销系统 alarm；pages/Settings.ets:457-546 配置、授权、同步。 | pages/reminders/index.js:88-128 和 utils/life.js:195-284 维护规则、重复日、启停、页内到期、记录/稍后/忽略；today 页标明仅打开小程序时查看，不推送。 | P2：核心规则可在小程序内处理，但无 HarmonyOS 后台系统提醒等价物；不声称微信后台送达。任务：保留“仅页内”降级预期，真机验证前台到期、拒绝通知后的操作和返回状态。 | S+N：life-hardening 覆盖页内行为；Harmony 系统 API 静态；D/DevEco/R 未验 |
| E-02 / P4/S1 | 外部阻塞 | data/HealthServiceImport.ets:17-61 使用 HealthServiceKit 读取睡眠/运动并保留 source/sourceId；pages/Settings.ets:329-429 显示候选、冲突并确认写本机。 | utils/transfer.js:136-160、250-357 与 pages/data-tools/index.js:136-185、200-246 支持 life-v1 健康记录文件预览、去重冲突、确认后合并；没有 Harmony HealthService 对应调用。 | P2：微信有兼容文件导入途径，但它不是系统健康来源授权/自动读取。外部依赖是微信端是否存在可用且 owner 批准的健康来源机制；Service Port 和真实权限均未验。任务：按官方可用能力冻结等价源；若无源，明确将 life-v1 文件作为唯一替代并做实际文件验收。 | S+N：transfer 15/15 与 hardening 8/8；健康系统权限外部未验；D/DevEco/R 未验 |
| E-03 / P4/S0 | 部分 | data/JournalFile.ets:251-268 exportJournal/chooseJournal 导出与选择恢复 Journal；pages/Settings.ets:1011-1089 预览并确认 Journal 替换。源码仅能确认 Journal 边界，未发现与账号私菜及草稿联包的导出入口。 | utils/transfer.js:39、395、539-597 captureLocalSnapshot/makeBackupDocument/applyCompositeBackup；pages/data-tools/index.js:74-84、97-118 处理 Journal、独立本机菜谱及草稿；personal-recipes.js:131-164 清掉照片路径并由页面提示照片文件排除。 | P1：备份覆盖不等价。微信结构包包含 Journal、私菜结构和草稿但排除照片字节；Harmony 当前 Journal 备份序列化 Journal，本机 Journal.local.recipes 与账号远端私菜/导入草稿不是同一对象。跨端恢复可能让用户误以为私菜草稿已随包。任务：统一并验证备份封套字段、照片排除提示、取消零写和失败回滚。 | S+N：v41-wave3-transfer 15/15、transfer-hardening 8/8；微信真文件系统/DevEco/R 未验 |
| E-04 / P4/S1 | 部分 | data/LifeTransfer.ets:54-160、182-277 对 kind/version/data/目标/记录封闭校验并预览合并、冲突；pages/Settings.ets:252-287 控制预览和目标确认。 | utils/transfer.js:91-160、194-357 校验 life-v1、拒绝未知字段、相同内容跳过、冲突保留本机并显示明细；pages/data-tools/index.js:136-246 目标独立二次确认。 | P2：源字段与策略静态同向，微信 Node/Mock 已测；没有用真实导出文件在两个平台互导。任务：生成同一 golden life-v1 文件，两端实际导出/预览/导入，再导入验证幂等、冲突保留和目标二次确认。 | S+N：transfer 与 hardening 本轮通过；真实互导、D/DevEco/R 未验 |
| F-01 / P5/S1 | 外部阻塞 | data/AccountRepository.ets:91-108 可配置服务地址和会话边界；pages/Account.ets:90-105、272-300 有登录/注册状态处理。当前只证明源码，不代表服务可达。 | utils/account.js:106-118、162-188、228-251 有账号适配和导入接口，但生产 repository 没 serviceUrl/transport，serviceStatus 为 service-unconfigured；本机菜谱和生活 Journal 继续独立可用。 | P1：微信匿名本机路径存在，远程登录和账号隔离不能验证。外部依赖是经批准的服务地址、transport 和合法平台配置；没有账号或服务实际测试。任务：在批准的隔离服务上用测试账号验证登录返回来源、登出、服务切换和缓存隔离，禁止送入个人 Journal。 | S+N：account-hardening 为注入 transport Mock；真实服务/账号、D/DevEco/R 未验 |
| F-02 / P5/S0 | 缺失 | data/AccountRepository.ets:276-283 目前有改密与撤其他会话接口；当前可读 AccountAuth/Account/Repository 未发现恢复码找回、恢复码重置密码或删除账号入口。 | utils/account.js:244-251 只导出登录、注册、登出、私有请求和菜谱 URL 导入；未见恢复码、改密、撤会话或删号入口。 | P1：账号安全闭环在两端都未覆盖完整，用户无法按矩阵完成找回/删号并确认本机记录保留。任务：按共享契约补恢复码、改密、撤会话、删号与本机资料不变；以 mock 测全流程，再单独用获批测试账号验服务。 | S；Node account hardening 只覆盖现有登录边界；D/DevEco/R 未验 |
| G-01 / P6/S1 | 部分 | model/RecipeImportDraft.ets:128-208 验证 URL 草稿、编辑待确认字段并产出显式确认输入；AccountRepository.ets:339-423 负责导入及私菜 CRUD；Settings.ets:1142-1313 驱动两阶段。 | utils/personal-recipes.js:227-269 支持本机菜谱 CRUD/草稿；pages/recipe-edit/index.js:48-77、251-260 手工编辑；account.js:228 起有 URL 导入但服务未配置。 | P2：微信未登录时可手工保留本机菜谱草稿，远端 URL 导入/账号私菜不通；与 Harmony 的账号私菜模型不同。任务：服务配置获批后验证导入失败保留草稿、确认后入库和本机离线手工 CRUD。 | S+N：account-hardening Mock；真实 service/API、D/DevEco/R 未验 |
| G-02 / P6/S1 | 部分 | data/RecipePhoto.ets:191-218 选择、缓存、清理、移除照片；AccountRepository.ets:427-460 上传/下载/删除私菜照片；Settings.ets:1450-1512 管确认及失败状态。 | pages/recipe-edit/index.js:145-230 通过 chooseMedia 选/换/删本机照片并在失败时保留旧路径；personal-recipes.js:22、286 校验沙盒路径、格式和大小。没有远端上传完成证据。 | P2：本机照片动作代码存在，但真实相册授权、可持续沙盒路径、远端同步/分享隔离和混合采购隔离未在微信平台验证。任务：设备测取消、替换失败保旧图、移除、重试；确认照片不进入采购分享或生活请求。 | S+N：account-hardening Mock；微信相册/API、D/DevEco/R 未验 |
| NFR-01 / 全程/S0 | 部分 | AccountRepository.ets:347-370 远端购物计算请求的字段是 selections/privateSelections（菜谱 ID 与份数）；Settings.ets:1642 有私菜 shopping call site。未看到该请求传 Journal、健康、生活、计划、购买进度或烹饪日志。 | account.js:106-150、188-251 的 transport 默认未配置；scripts/check.js 本轮未发现 wx 网络 API。当前本机 Journal 与个人菜谱存储模块分离。 | P0：没有静态证据表明日志被上传，但 Harmony 会向购物计算服务发送用户当前选中的菜谱 ID/份数，属于需要明确 allowlist 的敏感临时动作；小程序当前无远端购物计算。任务：冻结 payload 允许字段并测试请求不含 Journal、生活/健康/计划、已买状态和烹饪历史；若“当前选择”也不得上传，则删除远端计算并本机计算。 | S+N：请求调用链静态、微信网络扫描；没有真实服务请求；D/DevEco/R 未验 |
| NFR-02 / 全程/S0 | 部分 | data/JournalFile.ets 的 saveJournal/restore preview 与 pages/Settings.ets:1067-1100 校验过期预览并在失败后保留重试状态。 | utils/state.js:112-141、158-200 严格写回和回滚；utils/storage.js:144-187 writeChecked；utils/transfer.js:515-597 阻止过期预览并回滚复合恢复。 | P1：来源和 Node Mock 覆盖失败不假成功、取消零写与恢复标记；系统文件/本机多键持久化原子性没设备证据。任务：设备注入或模拟读写失败、取消备份恢复和重复应用，确认原库不变且界面不显示成功。 | S+N：integration 8/8、W3 transfer 15/15、transfer-hardening 8/8；D/DevEco/R 未验 |
| NFR-03 / 全程/S1 | 部分 | components/PageBack.ets:17、Main.ets/Index.ets 有读屏语义、焦点框和触控尺寸；WarmTheme.ets 提供暖色 token。源码不能证明系统字号、读屏顺序或暗色实际呈现。 | app.wxss 和各页 WXSS 有 44px 操作最小尺寸及窄屏媒体规则（如 today/index.wxss:18、77-78；life/index.wxss:90）；WXML 含 aria-label，custom-tab-bar/index.wxml:2 标识当前页。 | P2：窄屏/语义提示有静态准备；系统字号放大、暗色、TalkBack/VoiceOver 对应读屏、键盘及真实返回尚未验。任务：未来 owner 在实际设备核对 320/360/390 宽、系统大字号、读屏焦点、错误/空/加载态和返回。 | S+N：WXML 绑定静态扫描；不含读屏/布局平台证据；D/DevEco/R 未验 |
| NFR-04 / 全程/S1 | 部分 | data/CatalogSync.ets:284-310、410 支持随包回退、已安装缓存和 endpoint 刷新并返回错误状态。 | utils/catalog.js:170-200 以随包 2.0.0 为默认并缓存；refreshCatalog 明示未配置 HTTPS 更新服务，不请求在线目录。 | P2：内置离线内容可用，但在线目录更新、服务切换和多源缓存隔离不等价。任务：若在线更新属于本轮目标，按获批服务配置实现并测试断网回退/版本切换；否则在交付边界保持明确未完成。 | S+N：Node 当前源数据比较与逻辑检查；服务端/平台缓存状态未实测；D/R 未验 |
| NFR-05 / 全程/S0 | 部分 | 当前 Harmony 工作区、分支、HEAD、dirty 状态已在本报告记录；本轮没有 Harmony 构建/设备命令或逐 ID 平台证据。 | 本报告逐项绑定 C 端源码路径、行号、优先级、状态和 Node 命令；F 镜像以独立哈希快照列出。 | P2：源码与 Node 结果可追溯，但 D/R、服务、平台环境仍为未测，不能关闭全量总项。任务：平台验收时给每 ID 添加实际设备/DevTools 版本、命令/场景、结果、截图或日志和未测项，不复用 C/F 同步哈希作平台证据。 | S+N；D/DevEco/R 明确未验 |

## 汇总与关键边界

严格全对齐：0/23。部分：20；缺失：1（F-02）；外部阻塞：2（E-02、F-01）。未计算加权覆盖率，避免将未验平台行为折算成通过。

数据字段口径：两端 Journal v3 都有 entries、meals、favorites、plans、local、life；微信 full backup 另包独立个人菜谱和草稿集合，照片字节/路径排除；Harmony JournalFile 导出整个 Journal，但当前可定位入口没有把远端私菜及草稿一并纳入。life-v1 两端源码都接受 goals/health/plans/series/occurrences/states，检查未知字段，提供冲突预览与目标单独确认；真实跨端 JSON 文件往返没有验。

错误/空/加载：微信 Today、recipe、select 和数据工具源码包含加载、错误重读或空结果恢复；Harmony Journal/目录/备份源码有失败消息、回退或重新预览状态。Node 可以证明特定逻辑分支，不能证明平台 modal、文件 picker、路由栈、返回键、焦点或页面不溢出。

旧报告只作背景快照：miniprogram/docs/v41-parity-2026-12-21.md 和 docs/qa-miniprogram.md 仍记录旧的 12 路由及合成目录判断；本报告直接读取的当前 app.json 有 18 路由，当前 catalog-data.js 有 2.0.0、15 active、14 legacy。docs/wave5-final-close-2026-12-21.md 和 docs/v41-phase-close-2026-12-22.md 是既有阶段/测试快照；其中 Node 回执用于历史证据上下文，本轮已另行执行上列 Node 命令，未把旧报告的 DevTools/真机空缺改写成通过。

### F 盘 HarmonyOS ETS 20 个内容不同文件的 SHA-256

路径均相对 app/entry/src/main/ets；完整值分别来自当前 C yewuchen-time-harmony 与 F:/AI/hmDevCode/yewuchen 快照。

| 相对路径 | 当前 C SHA-256 | F 快照 SHA-256 |
|---|---|---|
| components/CookingReviewFields.ets | AA46C16041C615BB6A8D695E94F25B939C706F14C533AE6349AB0482863A7C37 | 995FA755004A48E0618A6D81E58DA7E0E6E93A9EAA1DBC5794AC8E1C19680F15 |
| components/HealthUndoBar.ets | 7778CD8E0B4BE69ECF5D699898BCA4C81BD6832CDDFCE6B325A0088239718A0C | 449B792E90B2F59A01382FAABE8B0D9254333804F563CDB776C573F1C7FAEAFE |
| components/LifeUndoBar.ets | ECE45406799948A17A59574E6B8B77D9EC28BE697A2BA4A0465BA2A1697064C0 | A80C6C56A712BB3E674AA0D7644EAD94B26FA9DEC439C3E1210DCE6ECBAC6302 |
| components/LifeWorkspace.ets | 89F2953EF9CBF50ADEBE41B309811C7D048ACE406B1A55EAC59814C9C0B420B3 | 70CDF69E41C3C2DE08E6A2B549C783714C85D5771CEF545862981A365BE92C7C |
| components/PageBack.ets | BB92CE249E20A345D90C1C54E64643C273890499F9A92BFEB9FD307F5E5EAFB3 | 81284A88F0E7B8DF0887A282744F0C6CAE70C865ED906A595A44D977A1451677 |
| data/AccountAuth.ets | 5CEB33312632B8C26792584AA1FA8D8B9CDC1950A2C13F3538B51A3DDB15D87D | 2806A6E0CF94C108C9219DB9B92F1F6CA34C1787EED84A485022CA30605A5760 |
| data/AccountRepository.ets | 86DD1DEDE59B4AA513BB00E91C45C85D787B235718BC164F9607DCE88155FC1A | 5BF04047491ADF15A2E04E7BB2D7B76B34556A28B485A7EF7BE8489D47DB81BC |
| data/CatalogSync.ets | 5FCC77115DB8C585654D4F9F642184C042B7808045BCA8875620FCA0B28C7CD9 | 350C648521733E0FDF5F6AE446B2A94AF9824B1519D04BD258946413810B0E3E |
| model/Cooking.ets | B49E936AA8C2A48454CADBA335139E2971E26091C56FFA0E68288A35CD427395 | 51DB222F5911642FC503E0F0A7B440E179B492B75BA3960273ED4DCBF8518A6A |
| model/CookingReview.ets | 6680B33EC77468C35FBF83AD848608C5C95A1E7BCB51D5CBF7145B7A9C090548 | C683C3345D03E4BD1A88BACBA39DAF2DB6746BEC81FB014AE401104323DB032B |
| model/HealthImport.ets | 15F93977137DA417008FDBF887261622FC32C2AF37B4A275050B019E111B2FD1 | 650E0B6439F6375DDF95563FBA113180ADC5F5B589DF9D45361F83742A3A2B34 |
| model/LifeTransferAction.ets | 179E516D1C6F02CE23A1DE4FD83BC515C4AB6338672E4869868116174F30253A | EB9671110D7575B8E883CE8065F7301FB1F768D4B23B2B5F896549BC6ED77A9D |
| model/RecipeDiscovery.ets | BFFCD2EC7702A3000B96024604529C308D7BE8FCEF6B4682B290F2BDB4A9CFD6 | 2D04250029C56C02FF725ABD32F2BF9766C57C0F7FB391FF413C8EA543122F13 |
| pages/Account.ets | 8E779CF0E11F58BB45B07D68D1C536F0E07FD005F67E2304AAF6851DFED1B42B | FE88E7CDA112C0B3706DF616D065AA52CC9D6A83CC3DBD8C42A6505BDD92B5CD |
| pages/Index.ets | 9B05F96856FEEC390EF5997CAF03E1F267965DCEFEBC57C796D4CA09A3C5CD1A | 4571EE3DAE01E0BD26530C95073C42DB9E7B41525374C64F4E25E448EDE18E82 |
| pages/Life.ets | 37E070608874239DC679978C0450A9C90279A5F81B88ADC4C9078BDEDF76507A | CEBD79CF5F26699DA3C1F5A96183008A5C8BA91E16C490BC48C53F098026A833 |
| pages/Main.ets | 6367F1B670E03F1479736C187B8058DC3AC78CC5838819DCE9D9A3AFB3CF75E5 | 5F010330AA5AC026ACD9DBE7CF03DCB46098D83125096BA7DF63654A1E5B0974 |
| pages/Settings.ets | 682A7E9930F9B048A8319324687A04A2C8BC3B228DC7F216077FA93AA11ACCD8 | 3664D4DB05CAFF669D0D29506E439B4DB1686CC816A7705F33FE8EB2BF982368 |
| pages/Today.ets | 26BFF3FD3202BEDBE238AE08DEBF55BF1FB89A3451B56320727252545BE9006E | C9C351B907EAA70133B412AB159C525009185CBD24CA236890318B2B844A65C0 |
| pages/Weekly.ets | 7011B3E9A67B147280C21A8BD1DD188F715F0F1829E02C7E55CFE732928EFDE5 | 3D19A8EA109A30E8C3482C986B976F2E14BCB6C0289B0275F4D89C3E069E68F1 |

## Owner 真机验收清单

以下均为后续待做清单，不是本代理执行结果。等 owner 按自己的环境安排平台验收时，逐项记录机型、微信/HarmonyOS 版本、构建/导入来源和证据：

1. 四 tab、18 路由、跨 tab/子页返回、今日到详情/选菜/采购/烹饪/完成，以及被打断后同一餐恢复。
2. 正式目录搜索、各筛选维度、零结果恢复、active/legacy 回看、原方说明、食材缺料状态和图片加载失败。
3. 选两菜与份数、合并采购、增量后重算已买状态、只分享待买项、继续做菜、空评分/分钟完成和历史编辑原 ID。
4. 饮水/睡眠/运动新增编辑删除，23:00–07:00 跨夜记录；心情/精力空值、短记、重复计划完成/跳过/恢复和周月逐日回看。
5. 提醒规则重复日和启停；明确小程序只能在打开页面时处理的降级，测试记录/稍后/忽略和拒绝通知后的返回。
6. 在允许使用真实平台文件能力后，测完整备份导出/选择/取消/恢复、目标独立确认、失败回滚、life-v1 未知字段拒绝/重复/冲突；确认照片文件按合同排除。
7. 仅在获批的隔离服务与测试账号上检查账号/私菜/草稿/照片；同时核对任何请求 payload 不带 Journal、生活健康、计划、购买状态或烹饪历史。当前 F-01 服务阻塞、F-02 生命周期缺失，不使用真实账号代替。
8. 设备上分别检查 320/360/390 窄屏、大字号、深色、读屏焦点与标签、键盘和返回、空/加载/错误态、长文换行及控件可触达。

本代理完成的是当前源码静态对照、目录字节/字段只读比较和 Node/Mock 自动证据核对。未编译/构建 DevEco 或微信小程序，未启用 Service Port，未预览/上传，未访问真实服务或账号，未操作真机；设备状态一律未验，不作为通过条件。

### 2026-12-22 addendum：F-02 小程序后续实现

上文 F-02“缺失”及汇总记录的是本报告审计时的源码快照，历史行与统计未回写。此后，小程序已按正式共享 contract 完成可实现范围（改密、撤销其他会话）；恢复凭据、会话列表/逐条撤销和账号删除因无正式服务合同，仍保持明确的未接入状态。account-f02、account-hardening、wave3-account-ui mock 回归、tests/run.js 23/23、integration 8/8 与 scripts/check.js 均通过；这些是本地自动化证据，真实服务、微信 DevTools/运行时及真机仍未验证。
