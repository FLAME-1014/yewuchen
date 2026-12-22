# 小程序公共契约（源码口径，2026-12-21）

本文件描述当前微信小程序源码，不宣称已在微信运行时完成验收。代码使用 CommonJS，不依赖 npm 包；生活和餐食资料写入 wx 本机 Storage。账号适配层允许注入 transport，但当前默认实例没有服务地址或 transport，账号远程请求不可用。C 盘复查工作区的报告未见真实 AppID，此结论只适用于该报告所检查的工作区。另一条本机审计确认 owner 已导入的 F 盘工程已配置真实 AppID 并导入微信开发者工具；该配置和导入状态不等于编译、登录或真机验证。本文不回显 AppID。

## 存储与错误语义

存储适配器给业务 key 加 flame.wx. 前缀。当前源码常量如下：

| 用途 | 源码常量 | wx Storage 完整键 |
| --- | --- | --- |
| Journal 主库 | JOURNAL_KEY | flame.wx.journal.v3 |
| 写入前 Journal 快照 | BACKUP_KEY | flame.wx.journal.v3.backup |
| 公共目录缓存 | CATALOG_STORAGE_KEY | flame.wx.catalog.cache.v1 |
| 本机个人菜谱集合 | RECIPE_KEY | flame.wx.personal-recipes.v1 |
| 本机编辑草稿 | DRAFT_KEY | flame.wx.personal-recipe-drafts.v1 |

read 和 write 是宽松辅助方法：wx 读写异常时 read 返回 fallback、write 回退到当前进程内存，不适合作为业务持久化成功证明。readStrict 与 writeStrict 保留平台异常。writeChecked 写入后严格回读并按 JSON 深比较；失败时尝试恢复写前值或删除新值，然后抛出 Error。本机菜谱和 Journal 业务写入使用 writeChecked。

Journal v3 的 state 接口如下：readJournal 返回 journal 与 error；新安装的空库返回新 Journal 且 error 为 null，读取失败返回 read-failed，无法解析或校验失败返回 corrupt，并保留原始存储内容。writeJournal 成功返回 ok 与 error；失败时返回 ok=false 和错误，持久化失败还带原 journal。updateJournal 始终返回 ok、journal、error；任何读取、更新或写入失败都返回原 journal，不以新状态覆盖界面。状态错误码为 read-failed、write-failed、corrupt，message 为可显示的中文。life.commit 对并发快照冲突或无效操作还会返回 conflict-or-invalid。

persist 先用 writeChecked 保存旧 Journal 到 BACKUP_KEY，再写主键。备份是写入前快照，不是另一份同步库。个人菜谱集合、草稿和照片文件另存，完整 Journal v3 备份不包含它们；设置页的清空操作也只清 Journal 主库和内部快照，目录缓存、个人菜谱集合和照片文件不在其清理范围。

## 数据形状

Journal 顶层为 version=3、entries、meals、favorites、plans、local、life。日期统一为设备本地日历 YYYY-MM-DD。

- HabitEntry 包含 id、kind（water/sleep/sport）、day、amount、label、start、end。source 与 sourceId 必须同时存在或同时省略；zoneId 可选。
- MealPlan 包含 id、day、可选 mealSlot、selected、selections、items、bought、cards、step、phase。每餐最多两道菜，每道 1–12 份；bought 保存 GroceryItem.key；phase 为 pick/list/cook/done，step 是整餐步骤游标。
- GroceryItem 包含 key、name、unit、quantity、sources；key 为 JSON.stringify([name, unit])，同名同单位合并。
- CookingLog 包含 id、day、slot、recipeIds，可选 mealId、rating、actualMinutes。完成一餐按 mealId 幂等。
- local 包含 recipes、cooking、waterGoalMl、sleepGoalMinutes、workoutGoalMinutes。Journal 中的 local.recipes 是 Journal 字段；本机个人菜谱页面使用独立 RECIPE_KEY，不与它混为一组。
- life 包含 series、occurrences、states、reminders。Series 使用 plan/habit、起止日和 1–7 星期日；occurrence 的 id 为 seriesId:day，状态为 done/skipped；每日 state 存 mood、energy（1–5 或 null）及 note。Reminder 存 water/activity/sleep 类别、小时分钟、重复星期、enabled，并可含稍后和已处理日状态。

原始随包目录 pages/recipes/catalog-data.js 的 contentVersion 为 2.0.1、updatedAt 为 2026-12-22，recipes 有 15 条 active，legacyRecipes 有 14 条历史条目。catalog.js 将其规范为 schemaVersion=1、source=bundled-public 并写本机缓存；目录在线更新服务未配置。Recipe 必填 id、name、category、difficulty、mealSlots、servings、timeMinutes、ingredients、steps、source；可有 sourceUrl 和 ingredientNotes，随包内容另含图片映射、额外食材搜索词等字段。搜索和筛选主要作用于 active；按 id 查找可返回 legacy 以支持历史回看。收藏保存在 Journal.favorites。

本机个人 Recipe 与草稿由 personal-recipes.js 单独校验和读写，照片路径必须在小程序 USER_DATA_PATH 下，照片支持 JPEG/PNG/WebP，大小 1 字节至 5 MiB。草稿可在未登录时保留；服务端个人菜谱及网页导入需要可用账号服务。

## 模块入口

| 模块 | 当前主要导出 |
| --- | --- |
| utils/storage.js | read、readStrict、hasValue、write、writeStrict、writeChecked、remove、update |
| utils/journal.js | newJournal、dayKey、validDay、shiftDay、uniqueId、sleepMinutes、validate、normalize |
| utils/state.js | readJournal、writeJournal、updateJournal |
| utils/catalog.js | bundledCatalog、loadCatalog、refreshCatalog、findRecipe、isActiveRecipe、recentRecipes、searchRecipes、filterRecipes、suggestRecipes、isCatalog |
| utils/shopping.js | MAX_SERVINGS=12、groceriesForServings、toggleKey |
| utils/cooking.js | slotAt、newMeal、applySelections、nextCookingStep、startCooking、finishMeal、resumeMeal、cookedMeals、cookingLogForMeal、todayCooking |
| utils/discovery.js | availableIngredients、findRecipes |
| utils/trends.js | weekDates、periodTrend、cookingStreak |
| utils/today.js | todayCardData |
| utils/life.js | commit、stateFor、saveState、deleteState、tasksForDay、changeTask、saveSeries、deleteSeries、periodDays、nextPeriod、review、saveReminder、deleteReminder、dueInPage、respondReminder、saveHealthEntry |
| utils/personal-recipes.js | listRecipes、getRecipe、readDraft、saveDraft、removeDraft、saveRecipe、deleteRecipe、photoError、localPhotoPath |
| utils/share.js | recipeShare、shoppingShare、readShoppingShare |
| utils/transfer.js | makeLifeTransfer、validateLifeTransfer、previewLifeTransfer、validateBackup、previewBackupRestore、applyLifePreview、applyBackupPreview、writeExportToSandbox、readJsonFile |
| utils/account.js | createAccountRepository、repository、accountFieldError、accountFailure、accountSecurityFailure、normalizeServiceAddress；repository 支持 login/register/cancelPendingAuth/logout/changePassword/revokeOtherSessions/privateRequest/importRecipe，recoverAccount/listSessions/revokeSession/deleteAccount 明确拒绝 |

账号 repository 默认 serviceStatus 为 service-unconfigured；即使提供 HTTPS URL，还须注入 transport 并明确 domainApproved 与 reviewApproved，才会报告 ready。它不调用 wx.login；接口层不应把健康或生活 Journal 放入账号请求。当前 settings 页面没有服务域名输入项。

### 账号安全边界（F-02，小程序源码）

- 改密严格使用共享合同 `POST /auth/password/change`，请求字段只有 `currentPassword`、`newPassword`；退出其他会话使用 `POST /auth/sessions/revoke-others`，只发送 `currentPassword`。两个接口都要求当前 Bearer，响应必须是 `{ok:true, revokedSessions:非负安全整数}`；成功保留本机会话，不展示设备身份。403 保留登录并要求重试当前密码，401 清除过期会话，网络失败可重试。
- 当前正式合同没有恢复凭据、会话列表、逐条撤销或账号删除接口。页面显示不可用状态，repository 调用返回 `unsupported` 且不会触发 transport；不得为这些动作构造 endpoint 或字段。会话能力仅为撤销全部其他有效会话，不是设备清单管理。
- 删除入口要求两次独立确认；因服务端能力缺失，确认后明确报告未接入并保持登录状态。未来只有服务合同可用时才能执行服务端账号/会话清理；删除流程不得删除或上传本机 Journal、个人菜谱、草稿、照片。退出只清客户端账号会话，不清本机生活或菜谱资料。
- `node tests/account-f02.test.js` 是 mock transport 与页面状态回归，不证明真实服务、微信域名配置、开发者工具或真机闭环。

## 分享 API

recipeShare(recipe, servings) 接受有效公开菜谱 ID 和 1–12 份，返回微信卡片 title、path；本地封面通过 imageUrl 返回。shoppingShare(items, sources, notes) 接受调用方传入的待买条目，生成 version 1 的 query payload：items 仅含 name/quantity/unit，sources 含 name/servingsText，notes 为文本。页面调用方传入待买项；不能把已买项或本机 Journal、账号资料放进 payload。分享路径写入 pages/shopping/index?shared=，readShoppingShare 校验后只读显示，不合并到接收方 Journal。路径最长 2200 字符、清单最多 60 项、来源最多 4 项、备注最多 40 条。

## 页面与导航

app.json 当前登记 18 个路由，前四项是 custom-tab-bar 的 tab：

| 页面 | 路由 | 作用与 query |
| --- | --- | --- |
| 今日 | pages/today/index | 主面板；tab 0 |
| 食谱 | pages/recipes/index | 公共目录、搜索、筛选、收藏；tab 1 |
| 采购 | pages/shopping/index | 当前餐采购或 shared 分享只读页；tab 2 |
| 统计 | pages/stats/index | 周/月趋势；tab 3 |
| 菜谱详情 | pages/recipe/index?id=&servings= | 菜谱 ID 与份数 |
| 选菜 | pages/select/index?mealId=&mode= | 选餐或计划模式 |
| 食材发现 | pages/discovery/index | 依本机目录找菜 |
| 烹饪 | pages/cook/index?mealId= | 续做当前餐 |
| 完成 | pages/done/index?mealId= | 评分和实际用时 |
| 历史 | pages/history/index?day= | 指定日的餐食与健康记录 |
| 设置 | pages/settings/index | 目标及账号、生活、提醒、数据工具入口 |
| 单次计划 | pages/plans/index?day= | 单次待办列表 |
| 账号 | pages/account/index | 登录/注册界面；服务配置完成前不可用 |
| 个人菜谱 | pages/personal-recipes/index | 本机个人菜谱列表 |
| 菜谱编辑 | pages/recipe-edit/index?id= | 新建或编辑本机菜谱草稿 |
| 生活记录 | pages/life/index?day= | 日历、计划/习惯、状态与回顾 |
| 提醒 | pages/reminders/index | 本机规则和页内响应，无推送 |
| 本机数据工具 | pages/data-tools/index | Journal 备份和 life-v1 文件预览/导入 |

tab 页通过 wx.switchTab 导航，子页通过 wx.navigateTo/返回栈导航；tabBar 页面 onShow 同步 custom-tab-bar selected。微信分享路径是 query 页面，不是跨端调用 HarmonyOS 原生分享接口。

## 验证与状态口径

worker 的[本地验证记录](qa-miniprogram.md)写有 node scripts/check.js 与 node tests/integration.test.js 通过，但记录中的路由数是 12，与当前 app.json 的 18 项不一致；这份结果只证明该 worker 报告所覆盖的快照，不能冒充当前源码的独立重测。[V4.1 审计](v41-parity-2026-12-21.md)记录 CLI --help 成功，未打开或编译项目。C 盘复查报告未见真实 AppID；owner 的 F 盘工程则由另一条本机审计确认已配置真实 AppID并已导入开发者工具。前者只限于所查工作区，后者只证明配置/导入。本文档更新只做源码核对和文档静态检查；没有本轮 Node 源码测试、DevTools 编译、服务请求、真实登录或真机结论。
