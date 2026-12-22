# 小程序部分对齐分类与实现切片（2026-12-22）

本文件依据 miniprogram/docs/v41-full-parity-audit-2026-12-22.md 的 20 个“部分”项及其末尾 F-02 addendum 编写。分类只判断小程序侧下一步是否能在当前源码中独立完成：

- A 源码差异：小程序与 HarmonyOS 的可见行为/字段有明确差异，小程序可以在现有本地目录和契约内独立补齐。
- B 源码已对齐：两端源码逻辑已同向，剩余证据属于微信 DevTools、真机、读屏、布局或其他平台运行时；不把静态源码当作平台通过。
- C 外部依赖：需要服务合同、服务域名/账号、系统权限、微信平台能力或业主决定；当前不擅自补造接口或把未确认能力写成已完成。

HarmonyOS 复核结果：C:/Users/25618/orca/workspaces/yewuchen/yewuchen-time-harmony 当前 HEAD 为 494fa804f1b4826abd9ef168b7131f8180d15638，与审计基线一致。当前工作树仍有审计时记录的 dirty 文件：app/entry/src/main/ets/data/CatalogSync.ets、model/RecipeDiscovery.ets、pages/Index.ets、pages/Settings.ets、app/entry/src/test/Journal.test.ets、app/entry/src/test/LocalUnit.test.ets，以及 3 个未跟踪 QA 文件：qa/harmony-recipe-discovery-accessibility-follow-up-2026-12-20.md、qa/harmony-recipe-discovery-audit-2026-12-20.md、qa/harmony-recipe-empty-state-focus-follow-up-2026-12-20.md。未发现审计后新的提交变化；这些 dirty 文件未被本任务修改。

审计的 2 个“外部阻塞”项 E-02、F-01 不属于本次 20 个“部分”项清单，仍保持外部阻塞状态；本文件不把它们混入 20 项计数。

## 20 个部分项分类

“审计依据”列引用审计报告的逐项段落行；源码行号是当前工作区静态证据。平台运行、DevTools、DevEco、真机、读屏和真实服务均按报告标为“未确认”，不推断通过。

| ID | 名称 | 类别 | 依据（审计段落；双端源码文件:行） | 结论与待做 |
|---|---|---|---|---|
| A-01 | 四主入口、子页路由与返回 | B | 审计 :22；Harmony pages/Main.ets:1424,1490,1576,1744,1865-1871、pages/Index.ets:636；小程序 miniprogram/app.json:2-20,29-38、pages/today/index.js:282-293、pages/today/index.wxml:8,21。 | 18 路由、4 custom tab、来源返回和错误重试均有源码；缺微信页面栈、坏 query、返回键和错误态实测。未确认，不列源码补齐任务。 |
| A-02 | 今日主动作随餐次阶段变化 | B | 审计 :23；Harmony pages/Main.ets:347,595-621,1521-1531；小程序 pages/today/index.js:151-175,246-275。 | 空餐、已排菜、待买、烹饪中、已完成和未来日的决策源码同向；只缺持久化恢复、导航和真机走通证据。未确认。 |
| B-01 | 公共目录搜索、筛选、推荐与食材发现 | A | 审计 :24；Harmony model/RecipeDiscovery.ets:56,104-120、pages/Main.ets:1490、data/CatalogSync.ets:284-310,410；小程序 pages/recipes/index.js:26,52-74,77-94、pages/recipes/index.wxml:6-10、utils/catalog.js:258-285、pages/discovery/index.js:12-37。 | 两包 29 条目录对象静态相同，但 Harmony 暴露时间、类别、难度、餐次等筛选，小程序主列表只暴露 15 分钟内/新手/收藏/早餐，食材发现另页；这是可在小程序现有目录上独立补齐的可见筛选差异。拟改 miniprogram/utils/catalog.js、pages/recipes/index.js、pages/recipes/index.wxml、对应 index.wxss，并补定向测试。在线更新服务仍另属 C（NFR-04）。 |
| B-02 | 份数、两菜选择、采购合并与原方说明 | B | 审计 :25；Harmony pages/Index.ets:840-844、model/MealShopping.ets:20-28、model/ShoppingList.ets:79-116；小程序 pages/recipe/index.js:69-100、pages/select/index.js:45-72、utils/shopping.js:7-59。 | 1-12 份、最多两菜、同名同单位合并和 ingredientNotes 均有源码/Node 依据；实际返回来源、长文和窄屏显示未确认，属于平台验收。 |
| B-03 | 待买清单分享边界 | B | 审计 :26；Harmony pages/Main.ets:802-811,1636、model/ShoppingList.ets:107-116；小程序 utils/share.js:35-75、pages/shopping/index.js:143-156,244-245。 | 两端均只构造待买项、来源和备注；载体分别是原生文本分享与 query 只读页。分享面板、超长 query、取消和无效 query 未确认。 |
| B-04 | 烹饪续做、完成回顾与幂等 | B | 审计 :27；Harmony model/Cooking.ets:33-66、model/CookingReview.ets:7-32、pages/Index.ets:498,1195-1216；小程序 utils/cooking.js:101-169、pages/cook/index.js:80-126、pages/done/index.js:66-104。 | mealId 幂等、空评分/分钟和续做逻辑同向，Node/Mock 已覆盖；冷启动、后台恢复和 ArkTS 测试运行未确认。 |
| C-01 | 饮水、睡眠、运动本机 CRUD | B | 审计 :28；Harmony pages/Main.ets:672、pages/Today.ets:135-190、components/HealthUndoBar.ets:24-37；小程序 pages/today/index.js:168-182,277-287、pages/history/index.js:89-166、utils/state.js:72-200。 | 手工记录、编辑删除、跨夜睡眠和失败保留已有源码/Node 依据；Storage 回读、撤销、跨夜日期在设备上未确认。Harmony HealthService 导入另见 E-02。 |
| C-02 | 周/月生活回顾与逐日入口 | B | 审计 :29；Harmony model/WeekReview.ets:51-93、components/LifeWorkspace.ets:708-743；小程序 pages/life/index.js:33,161-175,185,289、pages/life/index.wxml:68-93、pages/life/tests/review.test.js。 | 均值、状态日、习惯、餐食健康汇总和逐日跳转已有源码/3 项测试；空周/月、跨月、未来日期可读性和参数在真机未确认。 |
| D-01 | 心情、精力、短记按日记录 | B | 审计 :30；Harmony model/Journal.ets:18-50,82-94、components/LifeWorkspace.ets:429-430,549-562；小程序 utils/life.js:51-61、pages/life/index.wxml:95-104。 | Journal v3 字段、可选评分和短记保存逻辑同向；大字号、长文本、读屏和失败保留只缺平台证据。 |
| D-02 | 重复计划/习惯及 occurrence 状态 | B | 审计 :31；Harmony data/LifeService.ets:78-165、components/LifeWorkspace.ets:198-268；小程序 utils/life.js:72-140、pages/life/index.wxml:39-65。 | 周/月规则、完成/跳过/恢复和历史 occurrence 的源码/Mock 逻辑同向；跨周/月真实操作和草稿返回未确认。 |
| E-01 | 页内提醒规则与到期响应 | C | 审计 :32；Harmony data/LifeReminderService.ets:1-111、pages/Settings.ets:457-546 使用系统 alarm；小程序 pages/reminders/index.js:37-165、utils/life.js:195-284 明确仅页内到期，pages/today/index.wxml:44 提供记录/稍后/忽略。 | 小程序规则、启停和页内响应有源码；Harmony 后台系统提醒的等价能力涉及微信平台通知/权限和产品降级决策。前台到期、拒绝通知后的状态仍未确认，不能自行构造后台推送。 |
| E-03 | 完整备份封套与恢复范围 | C | 审计 :34；Harmony data/JournalFile.ets:251-268、pages/Settings.ets:1011-1089 以 Journal 为边界；小程序 utils/transfer.js:39,395,539-597、pages/data-tools/index.js:74-84,97-118,208-218 还包含本机个人菜谱/草稿且排除照片字节。 | 两端备份覆盖范围不同；统一封套字段、是否纳入私菜/草稿和照片排除提示需要业主/契约决定，不能只改小程序推断等价。取消零写、失败回滚已有 Node 证据，真实文件验收未确认。 |
| E-04 | life-v1 导入、冲突与二次确认 | B | 审计 :35；Harmony data/LifeTransfer.ets:54-160,182-277、pages/Settings.ets:252-287；小程序 utils/transfer.js:91-160,194-357、pages/data-tools/index.js:136-246。 | schema 封闭校验、重复跳过、冲突保留和目标独立确认源码同向；尚未用同一 golden 文件在两平台互导，属平台/文件证据缺口。 |
| G-01 | 本机个人菜谱、草稿和 URL 导入 | C | 审计 :38；Harmony model/RecipeImportDraft.ets:128-208、data/AccountRepository.ets:339-423、pages/Settings.ets:1142-1313；小程序 utils/personal-recipes.js:227-269、pages/recipe-edit/index.js:48-77,251-260、utils/account.js:311-323。 | 本机手工 CRUD/草稿已有；远端 URL 导入和账号私菜依赖服务合同、账号和域名配置。失败保留草稿与确认入库需在获批服务上验证。 |
| G-02 | 个人菜谱照片选择、替换、删除与同步 | C | 审计 :39；Harmony data/RecipePhoto.ets:191-218、data/AccountRepository.ets:427-460、pages/Settings.ets:1450-1512；小程序 pages/recipe-edit/index.js:145-230、utils/personal-recipes.js:22,286。 | 小程序本机沙盒照片动作源码存在；相册权限、可持续路径和 Harmony 的远端上传/下载/删除隔离依赖微信权限、账号服务及真实环境，均未确认。 |
| NFR-01 | 购物计算请求的敏感字段边界 | C | 审计 :40；Harmony data/AccountRepository.ets:347-370、pages/Settings.ets:1642 发送 selections/privateSelections；小程序 utils/account.js:106-150,188-251 默认无 transport，scripts/check.js 未发现 wx 网络 API。 | 是否允许远端购物计算、允许字段是否仅 ID/份数需要业主和服务合同确认；小程序当前无远端请求，不能凭空接入。应在获批服务/Mock 中验证不带 Journal、健康、生活、计划、已买状态和烹饪历史。 |
| NFR-02 | 持久化失败、取消和恢复回滚 | B | 审计 :41；Harmony data/JournalFile.ets、pages/Settings.ets:1067-1100；小程序 utils/state.js:112-200、utils/storage.js:144-187、utils/transfer.js:515-597。 | 两端均有失败不假成功、过期预览阻断和回滚源码；小程序 Node integration/transfer hardening 已通过，设备文件系统原子性未确认。 |
| NFR-03 | 窄屏、大字号、读屏和触控语义 | B | 审计 :42；Harmony components/PageBack.ets:17、pages/Main.ets/pages/Index.ets、WarmTheme.ets；小程序 app.wxss、pages/today/index.wxss:18,77-78、pages/life/index.wxss:90、各 WXML aria-label、custom-tab-bar/index.wxml:2。 | 静态触控尺寸、语义标签和窄屏规则已准备；系统字号、暗色、读屏焦点顺序、键盘与真实返回仍未确认。 |
| NFR-04 | 离线目录缓存与在线更新 | C | 审计 :43；Harmony data/CatalogSync.ets:284-310,410 支持 endpoint 刷新/回退；小程序 utils/catalog.js:170-200 使用随包/缓存并明示未配置 HTTPS 更新服务。 | 小程序离线目录已有；在线更新需要获批服务、缓存版本策略和域名/网络配置，属外部依赖。无服务配置时保持无网络请求，不把静态目录比较写成在线等价。 |
| NFR-05 | 证据追溯与平台验收状态 | B | 审计 :44；Harmony 当前 HEAD/dirty 状态见本文开头；小程序 app.json:2-20、scripts/check.js、各项源码行号和 Node 回归。 | 源码和 Node 证据可追溯；DevTools、DevEco/HAP、服务、设备矩阵和截图/日志未确认，不能关闭全量状态。 |

## 分类计数

这 20 个“部分”项的最终分类为：

- **A：1 项** — B-01。
- **B：13 项** — A-01、A-02、B-02、B-03、B-04、C-01、C-02、D-01、D-02、E-04、NFR-02、NFR-03、NFR-05。
- **C：6 项** — E-01、E-03、G-01、G-02、NFR-01、NFR-04。

合计 20 项。审计矩阵另外列出的 E-02、F-01 仍是 2 个外部阻塞项，不属于本次 20 个“部分”项；F-02 是单独按 addendum 重判的原“缺失”项。
## F-02 addendum 的重新判定

F-02 不再按审计快照中的“缺失”处理，当前应判为 **部分（合同内已实现，合同外阻塞）**：

- 小程序已按正式共享 contract 完成改密和撤销其他会话：miniprogram/utils/account.js:244-285,318-323；合同要求改密请求只含 currentPassword/newPassword，撤销其他会话只含 currentPassword，并保留本机会话。
- 恢复凭据、会话列表/逐条撤销和账号删除没有正式服务合同，repository 明确以 unsupported 返回，不能构造未批准 endpoint 或字段：miniprogram/utils/account.js:295-323、miniprogram/docs/contract.md 的“账号安全边界（F-02，小程序源码）”。
- addendum 记录的 account-f02、account-hardening、wave3-account-ui Mock 回归、tests/run.js 23/23、integration 8/8、scripts/check.js 已通过；真实服务、微信 DevTools/运行时和真机仍未确认。

因此 F-02 的可实现合同范围为“改密 + 撤销其他会话”已完成；完整矩阵仍因恢复凭据、会话清单/逐条撤销和删号的服务合同缺口保持部分，不能标记为严格对齐。

## A 类并行实现切片

A 类当前只有 B-01，工作量不超过 4 片，因此只排一片；没有第二轮 A 类切片。该片不改 HarmonyOS，不改 backend，不触碰本机账号或个人资料。

### Slice A1：公共目录筛选维度对齐（B-01）

可修改文件（文件边界与其他片不重叠）：

- miniprogram/utils/catalog.js
- miniprogram/pages/recipes/index.js
- miniprogram/pages/recipes/index.wxml
- miniprogram/pages/recipes/index.wxss
- miniprogram/tests/catalog-discovery.test.js（定向回归）

具体差异：Harmony 的 findRecipes/browseRecipes 暴露时间、类别、难度、餐次和收藏等维度；小程序主目录 filters 只有 all/quick/beginner/favorites/breakfast，食材发现页面另有独立时间/食材筛选。Slice A1 在现有 15 active + 14 legacy 目录和 filterRecipes 约束内补齐主列表的可见筛选映射；不实现在线更新，不接入网络，不改服务契约。

3 条验收标准：

1. 主目录至少可按时间、类别、难度、餐次和收藏筛选；每个筛选项作用于同一份 catalog-data.js active 目录，按 id 查历史 legacy 仍可回看，不把 legacy 混入新筛选结果。
2. 组合筛选、关键词、推荐和收藏状态结果稳定且可清除；零结果显示现有空态并能清除筛选/重新载入，筛选切换不丢当前本机选菜状态。
3. 320/360/390 宽度下筛选控件可触达并带当前选中语义；本条静态控件准备需在后续微信 DevTools/真机核对，源码通过不等于平台通过。

测试命令（在 miniprogram/ 目录执行）：

- 定向：node tests/catalog-discovery.test.js
- 全量单元：node tests/run.js
- 集成：node tests/integration.test.js
- 静态检查：node scripts/check.js
- 受影响 JS 语法：node --check utils/catalog.js；node --check pages/recipes/index.js；node --check tests/catalog-discovery.test.js

A1 完成后仍需单独记录 DevTools 编译/预览、真机布局和读屏结果；上述 Node 命令只证明本地逻辑与静态绑定。

## 本轮实际核验

本轮只读核验并新建本文件，未改其他源码、未同步 F 盘、未提交或推送，DevTools 服务端口保持关闭，未使用真实账号或个人资料。执行结果：node scripts/check.js 通过（18 路由、61 JS、21 WXML、227 绑定，未发现 wx 网络 API）；node tests/run.js 通过（23/23）；node tests/integration.test.js 通过（8/8）；node tests/catalog-discovery.test.js 及 utils/catalog.js、pages/recipes/index.js、pages/discovery/index.js 的 node --check 通过。HarmonyOS 未构建、未运行 DevEco/HAP、未上真机；服务、读屏和平台行为均未确认。



## Slice A1 实现结果（2026-12-22 续做）

本节为续做追加，上文历史正文未改。改动只在本切片列出的 5 个源码/测试文件内；未改 HarmonyOS、backend、服务契约或在线目录，未接入网络，未提交、推送或发布，未操作微信开发者工具，未使用真实账号或个人资料。

对照基线为 Orca checkpoint e2d863d（12:47，上一位 worker 改动前）。核实时发现上一位 worker 的版本有 3 个需要修正的问题，已在本轮修复：

- pages/recipes/index.js 的 _setFilterViews 把 this._filterState 当作 filter 回调的 this，访问 this._filterState 得到 undefined，onShow 首次 refresh 即抛 TypeError，页面无法渲染；scripts/check.js 只做语法和绑定检查，没有捕获。
- 筛选状态 _filterState 原先挂在 Page 定义对象上并被原地修改；现改为每次切换都替换为新对象，未初始化时按空状态处理，不依赖定义对象上的可变字段。
- filterRecipes 把旧 filter=beginner/breakfast 并入新维度数组，组内按“任一匹配”计算，导致条件被放宽：beginner+difficulty:medium 返回 14 条（应为 0），breakfast+mealSlot:dinner 返回 15 条（应为 3）。现恢复旧 filter 的独立条件，新维度按 AND 叠加；只传旧 filter 的调用（今日、分享、hardening 测试）结果不变。

实现后的行为（小程序 miniprogram/）：

- utils/catalog.js:258 filterRecipes 新增 maxMinutes、category/categories、difficulty/difficulties、mealSlot/mealSlots、favoriteOnly，与 Harmony model/RecipeDiscovery.ets browseRecipes 的 CatalogFilter 字段同义：类别单选、难度和餐次为“任一匹配”、收藏只看 journal.favorites、时间为“≤ 分钟数”。只遍历 source.recipes（15 active），legacy 14 条不进入筛选结果，findRecipe 按 id 仍可回看。空串、null 和非字符串选项被忽略。
- pages/recipes/index.js:25-57 主列表筛选分 5 组：时间（15/30 分钟内，对应 Harmony PREPARATION_TIME_LIMITS 0/15/30，“不限”由“全部”承担）、类别（由当前目录 category 去重排序生成）、难度（简单/适中/进阶，只显示目录中存在的级别）、餐次（早餐/午餐/晚餐）、收藏。组内单选、再次点按取消，组间 AND 组合。
- “全部”只清除筛选维度并保留搜索词，与 Harmony Index.ets “全部”按钮一致；搜索框“清除”和空态“清除筛选”同时清除搜索词与筛选，与 Harmony clearRecipeBrowseFilters 一致。筛选切换只重算列表，不写 Storage，当前本机选菜草稿和已选数保持不变。
- 空态：只开收藏且无搜索词时显示“还没收藏食谱”，其他零结果显示“没有符合条件的菜谱”，按钮为“清除筛选”；无筛选零结果显示“重新载入”。加载态：页面初始 loading=true 显示“正在读取离线菜谱…”，空态在 loading 期间不显示，避免首帧误报零结果。错误态：目录读取失败时保留上一次成功渲染的列表并显示错误卡与“重新读取”，与 Harmony catalogSyncFailureStatus“继续使用当前离线菜谱”同向；首次读取即失败时只显示错误卡。
- 窄屏：pages/recipes/index.wxss 的 .filter-group/.filter-options 使用 flex-wrap，组标签固定 84rpx，选项最小触控 44px，320/360/390 宽度下按行折返；每个选项 aria-label 为“选项，组名筛选，已选中/未选中”，“全部”的 aria-label 写明清除项数与保留搜索词。本条只是静态准备，未在微信 DevTools 或真机上看过。
- pages/recipes/index.js:175-178 选菜写回 phase=pick 时同时清空 cards/step。applySelections 会生成 cards，而 journal.validate 要求 pick 餐 cards 为空，原写法在 Node 中被 persist 以“待保存的资料无效”拒绝；该行为在 A1 之前已存在，因页面测试要验证“筛选不丢选菜”而一并修正，修正方式与 pages/recipe/index.js 的预期 pick 草稿形态一致。是否影响真实设备上的已有草稿需在 DevTools/真机复核。

与 HarmonyOS 的差异说明：Harmony 当前 Index.ets 浏览页只暴露 全部/新手/收藏、准备时间 0/15/30、早餐 开关，类别通过 CatalogFilter.category 字段支持但页面未出按钮；小程序本轮按切片验收标准 1 把类别、难度三级和餐次三项都做成可见筛选，是对 Harmony 模型能力的完整映射，比 Harmony 当前页面多出类别、适中/进阶、午餐/晚餐 按钮。是否需要两端页面完全一致，由产品决定。

本轮实际执行（在 miniprogram/ 目录，Node 本地）：

- 定向 node tests/catalog-discovery.test.js：通过，退出码 0（文件由 run.js 聚合，单独直接执行无输出）；按用例逐个执行 6/6 通过，含新增“公共目录支持时间、类别、难度、餐次和收藏组合筛选且排除 legacy”和“食谱页组合筛选可清除、零结果可恢复且不丢本机选菜”。
- node tests/run.js：25 passed, 0 failed（原 23 + 本轮新增 2）。
- node tests/wave3-core-pages.test.js：3 项 [PASS]，退出码 0。
- node tests/integration.test.js：8 项闭环验收通过，退出码 0。
- node scripts/check.js：全部检查通过；扫描 61 个 JS、21 个 WXML，228 个 bindtap 直接绑定均在 JS 中出现，未发现 wx 网络 API。
- node --check：utils/catalog.js、pages/recipes/index.js、tests/catalog-discovery.test.js 均退出码 0。
- 额外回归（引用目录或食谱路由）：catalog-share 9/9、catalog-share-hardening 6/6、onboarding 12/12、wave3-account-ui 通过。

C→F 同步：5 个源码/测试文件与本文件复制到 F:/AI/hmDevCode/yewuchen/miniprogram，复制后对 miniprogram/ 全部非配置文件逐文件比较 SHA-256：C 盘 162 个、F 盘 161 个，共有的 161 个全部一致，F 无独有文件；唯一差异是 C 独有的 docs/partial-parity-recheck-2026-12-22.md（另一任务的复查文档，不在本切片范围，未复制）。5 个源码/测试文件的 SHA-256：utils/catalog.js 4e9011e72bd9a7ac579d9ff5f4d2728c9024d32ac5c2985c6cad160e43057fc3，pages/recipes/index.js 1c887df46c6424a657aee607d9d475b01448ce271f495424b8960bfc7ec43fa2，pages/recipes/index.wxml c76d9580e08ea851a030b2eceaf0382572473d3070ae8963aeb2a8dd64f5f0bd，pages/recipes/index.wxss 06027d6e33013eb6101dc2af901b3721cab03086cfe5323953eb258643c48116，tests/catalog-discovery.test.js e038bcfbec0d4012fc42c92cd260abd52714ce8633a12c5c6320c90787210725；本文件自身的哈希随写入变化，见交付回执。project.config.json 与 project.private.config.json 未复制、未修改，C/F 两端哈希一致且修改时间仍为 2026-12-20 23:15:02。上一位 worker 第一次复制时误写到 F:/AI/hmDevCode/yewuchen 根目录；据中控转达，该 worker（ctx_52899aa3c27f）恢复后已删除根目录下误写的 utils/、pages/、tests/、docs/ 未跟踪副本。本轮只读核实（未删除任何文件）：这 4 个目录均不存在；git ls-files 在这 4 个根路径下为 0 个已跟踪文件；F 盘 git status 无已跟踪文件被删除或改名，39 个已修改已跟踪文件与本轮开始时一致，无根目录 utils/pages/tests/docs 条目。

仍未确认：微信 DevTools 编译/预览、320/360/390 真机布局、读屏焦点与朗读、真实 Storage 中已有 pick 草稿的兼容性、HarmonyOS 构建与运行；以上 Node 结果只证明本地逻辑与静态绑定。
