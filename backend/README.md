# 食谱与购物清单服务（backend/）

**公共菜谱在线更新。** 用同一份持久化 `MEAL_CATALOG_DIR` 运行一个后端实例。首次启动从 `data/recipes.json` 和鸿蒙 `rawfile/recipe-photos` 初始化目录；独立部署 backend 时，把这批 JPEG 一并部署，并用 `MEAL_BUNDLED_PHOTOS` 指向照片目录。服务启动后检查 HowToCook，此后每 6 小时检查一次。上游请求失败时继续提供最近发布版本。`MEAL_CATALOG_SYNC=off` 可关闭定时检查；`MEAL_HOWTOCOOK_TOKEN` 可提高 GitHub 请求配额。服务放在 HTTPS 反向代理后，手机设置中的服务地址填写代理地址。

缺省审核文件 `config/howtocook-rights.json` 收录了 PR #947 的西红柿豆腐汤羹；原文与原图都符合其中指定的版本时，上游同步会发布它。生产部署设置 `NODE_ENV=production`（也可显式设置 `MEAL_CATALOG_REVIEWED_ONLY=1`），公共目录仅发布经逐项审核的记录。首次同步前可以是空目录；默认开发预演保留内置 15 道用于比对。正式分发 HAP 前，随包素材也需取得相应授权。运营也可用 `MEAL_HOWTOCOOK_RIGHTS` 指向独立维护的审核文件，字段见 `config/howtocook-rights.example.json`。在审核记录中分别保存原文和对应照片的许可依据。`MEAL_CATALOG_DIR/howtocook/reviews` 保存每次扫描的来源路径、blob、审核结果和未通过原因。有审核记录的版本还会保留解析出的用料、步骤与图片引用。数据目录包含非公开的审核材料，应仅供服务账号及授权运营人员访问。

手机读取 `GET /catalog/manifest`，按 `snapshotUrl` 下载快照，按 `/catalog/photos/<photoSha256>.jpg` 下载照片。`version` 是快照原始 UTF-8 字节的 SHA-256；每张照片同时提供 SHA-256 和字节数。升级中请求旧快照遇到 404 时重新读取 manifest。目录、照片、审核记录和 `current.json` 需要一起备份。

配置至少 32 字符的随机 `MEAL_CATALOG_ADMIN_TOKEN` 后，运维可通过受限网络上的 HTTPS 请求管理同步。`GET /catalog/admin` 与 `POST /catalog/admin` 均使用 `Authorization: Bearer <token>`；不要将凭据配置到手机。POST 请求体为 `{"action":"sync"}`（异步启动）、`{"action":"withdraw","value":"菜谱ID"}`（持续撤回）、`{"action":"rollback","value":"曾发布的快照摘要"}`（回滚并暂停同步）或 `{"action":"resume"}`。回滚会继续执行已有撤回。查看 `sync-status.json` 中的最近成功时间、失败次数和审核积压；将结构化日志 `catalog.sync.failed` 的 `severity=alert` 及长时间无成功同步接入值班告警。公开监控探针 `GET /catalog/health` 在首次同步前、超过 24 小时无成功同步或连续失败 3 次时响应 503，否则响应 200。发布、回滚和撤回历史见 `operations.jsonl`。

一人食 App 的后端：公开内容接口（列表、详情、按食材发现、采购清单、单篇菜谱链接导入）加账号与私有数据接口（注册登录、私有菜谱、照片）、一个进程、只用 Node.js 标准库，无第三方依赖。本目录可单独启动、自测和交接；项目根目录的旧启动方式 `node backend/server.cjs` 仍然有效。

- 运行时：Node.js ≥ 18（本机以 v24.21.0 验证）
- 监听：`HOST`（默认 `127.0.0.1`，只本机）与 `PORT`（默认 `3001`）；局域网联调要显式设 HOST，默认不监听公网
- 内置基线为 `2.0.1`，含 15 道菜。开启在线更新后，详情、发现和采购以当前发布目录为准，修订号见 `/catalog/manifest`。
- 契约：`CONTRACT.md`（App 引用入口，当前 v1.9）；首轮两道菜的 ID 与食材数量是兼容硬线
- 每道菜带 `difficulty`（easy/medium/hard）、`mealSlots`（breakfast/lunch/dinner 数组）与基准份数 `servings`；采购清单支持按份数缩放
- `POST /recipes/import` 只读用户当次提交的一个公开页面，返回可编辑草稿；接口本身不落库、不发布、不写共享食谱库，用户确认后由 App 调 `POST /my/recipes` 保存到当前登录账号
- 账号与私有菜谱：scrypt 口令、30 天 bearer 会话、每账号隔离；照片上限 5 MiB 并清元数据；数据存 `data/private/`（JSON 原子写 + 串行锁）
- 健康日志仍只在手机本地：服务端不接收、不同步

## 一、启动

在 `backend/` 内：

```powershell
npm start                 # 等价于 node server.cjs
node server.cjs           # 不装 npm 也能启
$env:PORT = 39117; node server.cjs   # 换端口
$env:HOST = '0.0.0.0'; $env:PORT = 3001; node server.cjs   # 局域网联调（显式开，默认不开）
```

在项目根目录（保持原方式）：

```powershell
node backend/server.cjs
```

启动成功打印 `食谱服务已启动 http://127.0.0.1:<端口>`。端口被占用时打印提示并以退出码 1 结束；`Ctrl+C` 或 `SIGTERM` 会正常关闭。

## 二、自测与验收

入口分两档，互不依赖：`npm test` 只靠本目录（服务源码 + `samples/`），`npm run verify` 才用仓库外的 `qa/`。

```powershell
# 1) 纯 backend 自测：自己起临时端口、跑完自动关，整目录单独拷出去也能跑
cd backend
npm test                  # = node selftest.cjs（样例 + 内容/详情 + 发现 + 协议）

# 2) 加跑 qa 独立预期（需要仓库里的 ../qa，单独拷 backend 时会报缺少预期并退出 2）
npm run test:qa           # = node selftest.cjs --qa ../qa

# 3) 一键验收（仅完整仓库）：起真实服务 -> 自测 -> qa/api-runner.ps1 -> 关服务
npm run verify            # = powershell -File verify.ps1，默认端口 39117
powershell -NoProfile -ExecutionPolicy Bypass -File verify.ps1 -Port 39117
powershell -NoProfile -ExecutionPolicy Bypass -File verify.ps1 -SkipQa   # 只跑自测

# 4) 对已启动的服务单独跑（不负责起停）
node selftest.cjs --base http://127.0.0.1:3001
node selftest.cjs --base http://127.0.0.1:3001 --qa ..\qa
powershell -NoProfile -ExecutionPolicy Bypass -File ..\qa\api-runner.ps1 -BaseUrl http://127.0.0.1:3001 -QaRoot ..\qa
```

`selftest.cjs` 默认跑三组：`samples/index.json` 的 78 条样例（状态码 + 响应体深比较；导入样例带本地 HTML 夹具，直接对夹具复算，不联网；账号样例回放前生成临时账号），内容与详情（离线包与 `data/recipes.json` 同步、15 道菜详情逐字一致且带 `difficulty`/`mealSlots`、取值枚举、首轮两道菜食材数量未变、列表字段仍是 `id/name/ingredients`），发现与筛选（按配方取 matched/差集 missing、排序、时间上限、难度与餐次筛选、零结果、参数校验、路由优先级），加采购清单份数缩放（旧双选 3/2/1、`selections` 按份数换算、重复 ID 相加、份数边界与两种口径冲突），加私有菜谱采购（公共+私有同名合并、私有重复 ID 相加、缺令牌 401、待确认/无份数/缺单位 400、他人 ID 404、份数 0 与 13 边界、超过 100 项），加导入的路由与访问限制（405、入参缺失、非 http(s)/带凭据/本机/内网地址抓取前 400、`/recipes/imports` 不当导入路由、草稿字段与详情对齐），加账号与私有数据（无令牌/无效令牌 401、用户名与口令规则 400、邀请码缺失/错误/一次性 400、注册限流 429、跨账号读改删取图 404、照片伪装 400、超 5 MiB 413、上传带 GPS 的 PNG 取回后无 `GPSLatitude`、删照片/删条目、登出后旧令牌 401、来源 url/site/title/via 往返、60 步上界内容可保存、超 128 KiB 413），加协议补充（OPTIONS/CORS、405 的 `Allow`、404、查询串忽略、`items` 无 `purchased`/`key`）。显式给 `--qa <目录>` 才会回放 `qa/expected-results.json` 的 TC-01…TC-07；`--qa` 指过去但目录里没有预期文件时退出码为 2，不会假装通过。退出码 0 为全过。

`qa/` 只读复用：本目录不复制、不修改 `qa/` 下的任何文件；`qa/api-runner.ps1` 与 `qa/expected-results.json` 是独立推导的验收依据，数值以它为准。`verify.ps1` 找不到 `qa/` 时会把第二轮标成缺失（退出码 4），不会拿自测冒充独立验收。

默认自启服务还会在独立临时目录检查改密与撤销其他会话：错误当前密码返回 403 且文件不变、新盐/哈希与密码长度边界、原 bearer/过期时间保留、其他有效会话撤销与计数、跨用户隔离、并发请求、IP/账号各 5 次固定 10 分钟窗口、HTTP 路由及 `Retry-After`。这组检查不对 `--base` 指定的服务执行，也不读取本机真实账号资料。
同一套本机自测也检查账号生命周期：恢复码仅存哈希、重新生成作废旧集合、空格/大小写/连字符归一、单码消费和全会话撤销、恢复限流，以及账号删除对会话、菜谱、引用照片和邀请码历史的影响。

## 三、接口契约

| 接口 | 方法 | 请求 | 成功响应 |
| --- | --- | --- | --- |
| `/recipes` | `GET` | 无 | `200 {"recipes":[{"id","name","ingredients":[{"name","quantity","unit"}]}]}`（15 道，字段冻结） |
| `/recipes/discover` | `GET` | `?ingredient=番茄&ingredient=鸡蛋&maxMinutes=10&difficulty=easy&mealSlot=dinner`（`ingredient`/`difficulty`/`mealSlot` 可重复；`maxMinutes` 可选） | `200 {"ingredients":[...],"maxMinutes":10,"difficulties":[...],"mealSlots":[...],"count":N,"recipes":[{"id","name","category","difficulty","mealSlots","timeMinutes","matched":[...],"missing":[...],"ready":bool}]}` |
| `/recipes/{id}` | `GET` | 无 | `200 {"recipe":{"id","name","category","difficulty","mealSlots","servings","timeMinutes","ingredients":[...],"steps":[...],"source"}}`；未知 ID `404 {"error":"菜谱不存在"}` |
| `/recipes/import` | `POST` | `{"url":"https://cook.example.com/tomato-egg"}` | `200 {"draft":{"name","category","difficulty","mealSlots","servings","servingsText","timeMinutes","ingredients":[{"raw","name","quantity","unit","pending"}],"steps":[{"text","section"}],"source":{...},"pendingFields":[...],"notes":[...]}}`；不支持 `422`、私有地址 `400`、抓取失败 `502`、超时 `504` |
| `/shopping-list` | `POST` | `{"recipeIds":[...]}`（旧）或 `{"selections":[...],"privateSelections":[{"recipeId":"<私有 ID>","servings":2}]}`，`Content-Type: application/json`；带 `privateSelections` 时需 `Authorization: Bearer` | `200 {"items":[{"name","quantity","unit"}]}`；他人私有 ID `404`，私有菜谱待确认/缺份数/缺单位 `400` |
| `/auth/register` | `POST` | `{"username":"demo_a","password":"8–128 位","inviteCode":"内测邀请码"}` | `201`，账号公开信息 + bearer 令牌；重复 `409`、规则不符或缺/错邀请码 `400`、限流 `429` |
| `/auth/login` | `POST` | 同上 | `200`，同上形状；口令错 `401 用户名或密码不正确` |
| `/auth/logout` | `POST` | 带令牌 | `200 {"ok":true}`，当前令牌立即失效 |
| `/auth/me` | `GET` | 带令牌 | `200 {"user":{...}}`；缺令牌/无效 `401` |
| `/auth/recovery-codes` | `POST` | 带令牌 + `currentPassword` | `200 {"ok":true,"codes":[8 个恢复码]}`；错当前密码 `403`，服务端只存 SHA-256 哈希，明文只在本响应出现，再生成会替换旧集合 |
| `/auth/password/recover` | `POST` | 无令牌 + `username`、`recoveryCode`、`newPassword` | `200 {"ok":true}`；消费一个码、改密并撤销所有会话，不返回令牌；未知用户/无效或已用码统一 `401` |
| `/auth/password/change` | `POST` | 带令牌 + `currentPassword`、`newPassword`（8–128 位） | `200 {"ok":true,"revokedSessions":N}`；新盐/哈希保存，保留当前 bearer 和原过期时间，撤销其他有效会话 |
| `/auth/sessions/revoke-others` | `POST` | 带令牌 + `currentPassword` | `200 {"ok":true,"revokedSessions":N}`；保留当前 bearer，重复撤销返回 0 |
| `/auth/account` | `DELETE` | 带令牌 + `currentPassword`、完全匹配的 `confirmUsername` | `204` 空响应；删除在线账号、全部会话、私有菜谱与引用照片，解除邀请码 `usedBy` 并保留 `usedAt` |
| `/my/recipes` | `GET` | 带令牌 | `200 {"recipes":[...]}`，仅本账号，倒序 |
| `/my/recipes` | `POST` | 带令牌 + 确认后的草稿 | `201 {"recipe":{...}}`；最多 500 条，超出 `409` |
| `/my/recipes/{id}` | `GET` / `PATCH` / `DELETE` | 带令牌；`PATCH` 只给要改的键 | `200 {"recipe":{...}}` / `204`；非本人或不存在 `404 菜谱不存在` |
| `/my/recipes/{id}/photo` | `POST` | 图片字节，`Content-Type: image/jpeg|image/png|image/webp`；也可用 multipart/form-data（取第一个 image/* 部件） | `201 {"recipe":{...}}`；超 5 MiB `413`，非图片 `400` |
| `/my/recipes/{id}/photo` | `GET` / `DELETE` | 带令牌 | `GET` 回图片字节，没有照片 `404 这篇菜谱没有照片`；`DELETE` 回 `200 {"recipe":{...}}`，`photo` 为 `null`，重复删除也 `200`（幂等） |

路由优先级 `/recipes` → `/recipes/discover` → `/recipes/import` → `/recipes/{id}`；`discover` 与 `import` 是保留字，菜谱 ID 不允许重名。私有路由都在 `/my/` 下，先验 Bearer 再按账号隔离。完整字段、发现排序、导入字段与访问限制、账号规则、照片边界、错误码、兼容硬线和离线包格式见 `CONTRACT.md`。

规则：

- 受保护接口都要 `Authorization: Bearer <token>`（除注册、登录、密码找回以外的 `/auth/*`，以及全部 `/my/*`）；令牌 30 天过期，认证失败响应头带 `WWW-Authenticate: Bearer`。采购清单只要出现 `privateSelections` 字段（含空数组）也要令牌。
- 内测期注册要邀请码：`npm run invite:new` 生成，注册时传 `inviteCode`；文件里的码一次性，`invite:list` 看状态、`invite:revoke` 撤销。注册每 IP 每小时 20 次、登录每 IP+用户名 10 分钟 10 次，超出 `429` 并带 `Retry-After`。
- 恢复码规范化为大写并去掉空格与连字符；每个 IP 和用户名分别限 10 分钟 5 次固定窗口，超限 `429` 并带 `Retry-After`。找回成功消耗一个码、更新口令并撤销全部会话；没有只凭用户名的公开重置接口。
- 恢复码由 8 组、每组 4 位大写十六进制字符组成；生成时明文只回一次，账号文件只存 SHA-256 哈希。重新生成替换旧的未用集合；有效码配合 8–128 位新口令找回后只消耗该码，其余码继续有效。未知用户名、无效码和已使用码同回 `401`；新口令不合规则回 `400`，成功响应不含 token。
- 改密、撤销其他会话、生成恢复码和删除账号均重新校验当前密码；错误返回 `403 当前密码不正确`，不修改凭据或会话。四接口共用来源 IP 和账号两个独立限流 key，各为 10 分钟最多 5 次（含错误口令和无效请求体），任一超限返回 `429` 与 `Retry-After`；进程重启清零。成功的改密/撤销响应只含 `ok/revokedSessions`，不返回设备、令牌或会话列表。
- 服务端账号数据包括用户名凭据、会话、私有菜谱与私有照片；恢复码只保存哈希。饮水、睡眠、运动、计划、心情等生活记录由客户端本机负责，服务端不接收也不参与账号删除。
- 服务端不自动备份私有账号数据。服务运行方负责手动加密备份，最长保留 30 天；账号在线删除立即清理，但保留期内的备份副本可能仍包含删除前数据。运行方须在备份之外独立维护删除记录，并在恢复旧备份时据此排除已删除账号及其会话、菜谱和照片，不能复活已删除账号。本服务不自动生成删除台账、不自动过滤备份，也未验证真实恢复流程。
- 跨账号访问一律 `404 菜谱不存在`，不区分「不存在」与「别人的」，避免探测。
- 照片只按文件头认 JPEG/PNG/WebP，落盘前去掉 EXIF/GPS 等元数据，文件名随机；替换或删除菜谱会同时删旧图。
- `recipeIds` 是首轮口径且独占：与 `selections` 同给回 `400 recipeIds 与 selections 只能给一个`，与 `privateSelections` 同给回 `400 recipeIds 与 privateSelections 只能给一个`。
- `selections` 与 `privateSelections` 可同时出现，各自按 1–12 份缩放后同名同单位合并；`privateSelections` 最多 100 条，超过时返回 `400 privateSelections 最多 100 条`。私有菜谱没有基准份数、含待确认配料或缺数量/单位时整单 `400`，不生成部分清单；ID 不属于当前账号 `404 菜谱不存在`。
- `selections` 元素形如 `{"recipeId":"tomato-egg","servings":2}`：`recipeId` 须已知，`servings` 须为 `1`–`12` 的整数。物料按 `配方用量 × (servings / 基准份数)` 计算，缩放结果保留两位小数、整数不带小数点；同一 `recipeId` 出现多次时份数相加。
- 同名同单位（`name+unit`）合并成一行并相加，跨单位不合计；行顺序按物料首次出现顺序。
- 空 `recipeIds` 或空 `selections` 返回 `200 {"items":[]}`（D1 的接口侧 fallback 口径；界面是否拦截由前端决定）。
- 每次请求按本次选择重算，不保留上一次结果，不存已买状态（`items` 无 `key`、无 `purchased`）。

以上是采购清单的口径；导入接口没有清单计算，字段、提取规则与访问限制见 `CONTRACT.md` 的 `POST /recipes/import`。

## 四、请求响应样例（可直接给 App 用）

样例由内容源按与服务同一套规则生成（`npm run content:samples`），逐条由 `selftest.cjs` 回放校验，见 `samples/index.json`。

| 文件前缀 | 场景 | 请求 | 结果 |
| --- | --- | --- | --- |
| `00-recipes` | 拉菜谱列表 | `GET /recipes` | `200`，15 道菜及配料（字段仍为 `id/name/ingredients`） |
| `01-empty` | 空选 | `{"recipeIds":[]}` | `200 {"items":[]}` |
| `02-two-dishes` | 双选 | `["tomato-egg","tomato-tofu-soup"]` | `200`，番茄 3 个、鸡蛋 2 个、豆腐 1 块 |
| `03-soup-only` | 单选汤 | `["tomato-tofu-soup"]` | `200`，番茄 1 个、豆腐 1 块 |
| `04-egg-only` | 单选炒蛋 | `["tomato-egg"]` | `200`，番茄 2 个、鸡蛋 2 个 |
| `05-duplicate-ids` | 重复 ID | `["tomato-egg","tomato-egg"]` | `200`，只计一次 |
| `06-unknown-id` | 含未知 ID | `["tomato-egg","tomato-unknown"]` | `400`，`recipeIds 须为已知菜谱 ID 组成的数组` |
| `07-ids-not-array` | `recipeIds` 非数组 | `{"recipeIds":"tomato-egg"}` | `400`，同上 |
| `08-invalid-json` | 非法 JSON | 原始体 `{"recipeIds":[` | `400`，`请求体须为有效 JSON` |
| `09-method-not-allowed` | 方法不符 | `GET /shopping-list` | `405`，`请求方法不支持`，带 `Allow: POST, OPTIONS` |
| `10-unknown-path` | 未知路径 | `GET /nope` | `404`，`接口不存在` |
| `11-body-too-large` | 请求体超限（小接口） | > 16384 字节 | `413`，`请求体超过 16 KiB` |
| `12-recipe-detail-tomato-egg` | 首轮菜谱详情 | `GET /recipes/tomato-egg` | `200`，难度、餐次、份量、食材、4 步 |
| `13-recipe-detail-tomato-tofu-soup` | 首轮菜谱详情 | `GET /recipes/tomato-tofu-soup` | `200`，难度、餐次、份量、食材、4 步 |
| `14-recipe-detail-garlic-greens` | 新增菜谱详情 | `GET /recipes/garlic-greens` | `200`，难度、餐次、份量、食材、4 步 |
| `15-recipe-detail-unknown` | 未知 ID | `GET /recipes/unknown-dish` | `404`，`菜谱不存在` |
| `16-shopping-list-new-dishes` | 新菜合并 | `["egg-fried-rice","steamed-egg"]` | `200`，鸡蛋 4 个、小葱 2 根、米饭 1 碗 |
| `17-discover-browse` | 无食材浏览 | `GET /recipes/discover` | `200`，15 道，首项为洋葱炒鸡蛋 |
| `18-discover-full-match` | 番茄 + 鸡蛋 | 同上带两个 `ingredient` | `200`，6 道，首项为糖拌西红柿 |
| `19-discover-missing-one` | 番茄 + 豆腐 | 同上 | `200`，2 道，首项为糖拌西红柿 |
| `20-discover-time-cap` | 番茄 + 鸡蛋 + 10 分钟 | `&maxMinutes=10` | `200`，2 道，首项为微波炉鸡蛋羹 |
| `21-discover-zero` | 巧克力 | `?ingredient=巧克力` | `200`，`count: 0`，空数组 |
| `22-discover-bad-max-minutes` | `maxMinutes=abc` | 同上 | `400`，`maxMinutes 须为正整数` |
| `23-discover-filter-easy` | 只看简单 | `?difficulty=easy` | `200`，8 道，首项为洋葱炒鸡蛋 |
| `24-discover-filter-breakfast` | 只看早餐 | `?mealSlot=breakfast` | `200`，3 道，首项为微波炉鸡蛋羹 |
| `25-discover-filter-easy-dinner` | 简单 + 晚餐 | `?difficulty=easy&mealSlot=dinner` | `200`，8 道，首项为洋葱炒鸡蛋 |
| `26-discover-filter-with-terms` | 番茄 + 鸡蛋 + 早餐 | 两个 `ingredient` 加 `&mealSlot=breakfast` | `200`，2 道，首项为微波炉鸡蛋羹 |
| `27-discover-bad-difficulty` | `difficulty=简单` | 同上 | `400`，`difficulty 须为 easy、medium、hard 之一` |
| `28-discover-bad-meal-slot` | `mealSlot=supper` | 同上 | `400`，`mealSlot 须为 breakfast、lunch、dinner 之一` |
| `29-shopping-list-selections` | 按份数下单 | 炒蛋 2 份 + 汤 1 份 | `200`，番茄 5 个、鸡蛋 4 个、豆腐 1 块 |
| `30-shopping-list-selections-grams` | 克/瓣按份数放大 | 蒜蓉青菜 2 份 + 玉米豌豆 1 份 | `200`，上海青 600 克、大蒜 4 瓣、玉米粒 100 克、豌豆 100 克、胡萝卜 1 根 |
| `31-shopping-list-selections-dup` | 同一菜两次 | 炒蛋 1 份 + 炒蛋 1 份 | `200`，份数相加：番茄 4 个、鸡蛋 4 个 |
| `33-shopping-list-bad-servings` | 份数越界 | 炒蛋 0 份 | `400`，`selections 须为 {recipeId, servings} 数组…` |
| `34-shopping-list-both-forms` | 两种口径同上 | `recipeIds` + `selections` | `400`，`recipeIds 与 selections 只能给一个` |
| `35-recipe-import-jsonld` | 链接导入：结构完整 | `{"url":"https://cook.example.com/tomato-egg"}` | `200`，草稿含菜名、分类、2 人份、20 分钟、4 项配料、4 步 |
| `36-recipe-import-graph` | 链接导入：`@graph` + 分节步骤 | 香菇鸡丁页 | `200`，步骤带 `section`，`PT1H10M` → 70 分钟 |
| `37-recipe-import-pending` | 链接导入：用量待确认 | 青椒肉丝页 | `200`，适量/少许/2-3 勺 `quantity: null` + `pending: true`，份数「2-3 人份」进 `pendingFields` |
| `38-recipe-import-microdata` | 链接导入：微数据兜底 | 无 JSON-LD 的蒜蓉青菜页 | `200`，`source.via: microdata`，`notes` 注明来源方式 |
| `39-recipe-import-unsupported` | 链接导入：无结构化数据 | 手写推荐文 | `422`，`页面里没有可识别的菜谱结构化数据` |
| `40-recipe-import-empty-ingredients` | 链接导入：无配料表 | 只有菜名与份量的页 | `422`，`页面里的菜谱没有配料表` |
| `41-recipe-import-not-html` | 链接导入：非 HTML | `application/pdf` | `422`，`来源不是 HTML 页面` |
| `42-recipe-import-bad-url` | 链接导入：非绝对地址 | `cook.example.com/tomato-egg` | `400`，`url 不是合法的绝对地址` |
| `43-recipe-import-blocked-url` | 链接导入：本机地址 | `http://127.0.0.1:3001/recipes` | `400`，`url 须为公开地址，不能指向本机或内网地址` |
| `44-recipe-import-missing-content-type` | 链接导入：缺 Content-Type | 响应头没有 `Content-Type` | `422`，`来源不是 HTML 页面`，`contentType: null`，不读正文 |
| `45-auth-register` | 注册 | `{"username","password"}` | `201`，账号公开信息 + bearer 令牌 |
| `46-auth-register-duplicate` | 重复注册 | 同 45 | `409`，`用户名已被占用` |
| `47-auth-login` | 登录 | 同 45 | `200`，新令牌 |
| `48-auth-login-wrong-password` | 口令错 | 同 45 换错口令 | `401`，`用户名或密码不正确` |
| `49-auth-me` | 当前账号 | 带 Bearer | `200`，`{"user":{...}}` |
| `50-auth-me-no-token` | 缺令牌 | 无 Authorization | `401`，`缺少会话令牌` |
| `51-auth-me-bad-token` | 无效令牌 | `Bearer xxx…` | `401`，`会话无效或已过期` |
| `52-my-recipes-empty` | 私有列表（B 账号） | 带 B 令牌 | `200 {"recipes":[]}` |
| `53-my-recipes-create` | 保存确认后的草稿 | 带 A 令牌 + 草稿字段 | `201`，回显完整条目 |
| `54-my-recipe-get` | 读自己的条目 | `/my/recipes/<recipe-id>` | `200` |
| `55-my-recipe-patch` | 部分更新 | `{"name","servings"}` | `200`，其余字段保持 |
| `56-my-recipe-photo-post` | 上传照片 | 带 GPS 的 PNG 字节 | `201`，`photo.mime=image/png` |
| `57-my-recipe-photo-get` | 取自己的照片 | 带 Bearer | `200` 图片字节，已去元数据 |
| `58-my-recipe-photo-delete` | 删照片 | 带 Bearer | `200`，`photo` 变 `null` |
| `59-my-recipe-other-user` | 跨账号读 | B 令牌读 A 的条目 | `404`，`菜谱不存在` |
| `60-my-recipe-delete` | 删条目 | 带 A 令牌 | `204` 无响应体 |
| `61-my-recipes-large-body` | 上界内容可保存 | 60 步、每步最多 400 字 | `201`，证明 128 KiB JSON 上限够用 |
| `62-my-recipes-body-too-large` | 超上限 | 请求体约 140 KiB | `413`，`请求体超过 128 KiB` |
| `63-shopping-list-private-merge` | 公共+私有合并 | 公共 1 份 + 私有 2 份 | `200`，番茄 2+3=5、鸡蛋 2、豆腐 1 |
| `64-shopping-list-private-dup` | 私有重复 ID | 同一私有菜谱两次各 1 份 | `200`，份数相加为 2，番茄 3、豆腐 1 |
| `65-shopping-list-private-no-token` | 私有缺令牌 | 无 Authorization | `401`，`缺少会话令牌` |
| `66-shopping-list-private-pending` | 待确认用量 | 含 `pending:true` 的私有菜谱 | `400`，`…不能用于采购：含待确认配料` |
| `67-shopping-list-private-foreign` | 他人私有 ID | B 引用 A 的条目 | `404`，`菜谱不存在` |
| `68-shopping-list-private-servings-zero` | 份数下界 | `servings:0` | `400` |
| `69-shopping-list-private-servings-high` | 份数上界 | `servings:13` | `400` |
| `70-shopping-list-private-no-servings` | 无基准份数 | 私有菜谱 `servings:null` | `400`，`…没有基准份数` |
| `71-shopping-list-private-no-unit` | 缺单位 | 配料 `unit:null` | `400`，`…配料缺少数量或单位` |
| `72-shopping-list-recipeids-with-private` | 旧口径与私有混用 | `recipeIds` + `privateSelections` | `400`，`recipeIds 与 privateSelections 只能给一个` |
| `73-shopping-list-private-too-many` | 私有选择超限 | 101 条私有选择 | `400`，`privateSelections 最多 100 条` |
| `75-auth-register-no-invite` | 注册缺邀请码 | 无 `inviteCode` | `400`，`邀请码无效或已使用` |
| `76-auth-register-bad-invite` | 注册错邀请码 | `inviteCode: WRONG-CODE` | `400`，`邀请码无效或已使用` |
| `58b-my-recipe-photo-delete-again` | 重复删照片 | 带 A 令牌 | `200`，`photo` 仍为 `null`（幂等） |
| `77-recipe-detail-corn-ribs` | 当前在架玉米排骨汤详情 | `GET /recipes/corn-ribs-soup` | `200`，含原文、菜图引用与原方补充用量 |
| `78-shopping-list-corn-ribs` | 玉米排骨汤 1 份采购 | `selections` 选择 `corn-ribs-soup` | `200`，精确用量与 `ingredientNotes` 分别返回 |

每条样例都有一对同名文件：`NN-场景.request.json`（method/path/headers/body）与 `NN-场景.response.json`（status/body；二进制用 `contentType` + `bodyBase64`），共 78 组，以 `samples/index.json` 为准；编号含 `58b` 且无 `74`，末号不用于推导条数。77/78 是内置 15 道中的 `corn-ribs-soup` 测试夹具，不代表新增两道或在线发布数量。35–41 与 44 另带 `samples/fixtures/` 下的 HTML 夹具（索引里是 `fixture` 字段），自测对夹具复算而不联网。账号样例里的 `<token>`、`<token-b>`、`<username>`、`<recipe-id>`、`<invite-code>` 由 `npm test` 在回放前生成临时账号与菜谱再替换；易变字段在索引的 `mask` 里标出。旧双选的响应原文：

```json
{"items":[{"name":"番茄","quantity":3,"unit":"个"},{"name":"鸡蛋","quantity":2,"unit":"个"},{"name":"豆腐","quantity":1,"unit":"块"}]}
```

App 侧最省事的用法：直接读 `samples/02-two-dishes.request.json` 的 `body` 发请求，用 `02-two-dishes.response.json` 的 `body` 做断言。

## 五、状态码与边界行为

| 情况 | 行为 |
| --- | --- |
| `OPTIONS`（任意已注册路由） | `204`，`Allow` 与 `Allow-Methods` 为该路由的方法 + `OPTIONS`，`Allow-Headers: Content-Type, Authorization` |
| 跨域 | 所有接口都回 `Access-Control-Allow-Origin: *`，并带 `X-Content-Version` |
| 方法不符（含 `HEAD`） | `405` + `Allow` |
| 未知路径、`/recipes/` 这种带尾斜杠的路径 | `404`（路径按精确匹配，不重定向） |
| `GET /recipes/{未知 ID}` | `404 {"error":"菜谱不存在"}` |
| `GET /recipes/discover` 的 `maxMinutes` 非正整数 | `400 maxMinutes 须为正整数`；无匹配食材是 `200` 零结果 |
| `GET /recipes/discover` 的 `difficulty`/`mealSlot` 取值不认识 | `400`，分别提示 `difficulty 须为 easy、medium、hard 之一`、`mealSlot 须为 breakfast、lunch、dinner 之一`；不静默忽略 |
| 查询串（`/recipes?x=1`） | 忽略，正常 `200` |
| 请求体非 JSON、`null`、`recipeIds` 元素非字符串 | `400` |
| `selections` 非数组、元素非对象、`recipeId` 未知、`servings` 非 1–12 整数 | `400`，带中文说明 |
| `recipeIds` 与 `selections` 同时出现 | `400 recipeIds 与 selections 只能给一个` |
| `POST /recipes/import` 的 `url` 缺失/非字符串/非绝对/非 http(s)/带凭据/指向本机或内网 | `400`，抓取前就拒，不发起连接 |
| `POST /recipes/import` 页面超过 512 KiB（含解压后超限） | `413`，不读完整页 |
| `POST /recipes/import` 缺 `Content-Type` 或类型不是 HTML | `422`，`contentType` 为 `null` 或原值，不读正文、直接断开上游 |
| `POST /recipes/import` 页面里没有可识别的菜谱或无配料表 | `422`，不编造菜谱 |
| `POST /recipes/import` 上游非 2xx / DNS 或连接失败 / 跳转超过 3 次 | `502`（上游非 2xx 带 `upstreamStatus`） |
| `POST /recipes/import` 超时（绝对计时：单跳 4 秒、整体 8 秒，含 DNS 等待） | `504` |
| 私有采购字段缺令牌 / 私有 ID 不属于当前账号 / 私有菜谱不可采购 | `401` / `404 菜谱不存在` / `400 私有菜谱 <id> 不能用于采购：…` |
| 注册缺邀请码 / 邀请码不认识或已使用 | `400 邀请码无效或已使用` |
| 注册或登录请求过于频繁 | `429 尝试过于频繁，请稍后再试`，带 `Retry-After` |
| JSON 请求体 > 16 KiB（注册登录、采购清单、导入等小接口） | `413 请求体超过 16 KiB`，不落库、不部分执行 |
| JSON 请求体 > 128 KiB（`POST /my/recipes`、`PATCH /my/recipes/{id}`） | `413 请求体超过 128 KiB`；128 KiB 足够 60 项配料 + 60 步 × 400 字 |
| 受保护接口缺 `Authorization` / 令牌无效或过期 | `401`，分别 `缺少会话令牌` / `会话无效或已过期`，带 `WWW-Authenticate: Bearer` |
| 注册用户名不合规则或口令不足 8 位 / 用户名重复 | `400` / `409` |
| 跨账号访问私有条目或照片 | `404 菜谱不存在`（不暴露存在性） |
| 照片非 JPEG/PNG/WebP 或伪装扩展名 | `400 只支持 JPEG、PNG、WebP 图片` |
| 照片超过 5 MiB | `413 图片超过 5 MiB 上限` |
| 取图时条目存在但没有照片 | `404 这篇菜谱没有照片`（仅 GET；DELETE 是幂等的，回 `200` 与 `photo: null`） |
| 私有菜谱超过 500 条 | `409` |
| 已覆盖的异常输入（非法 JSON、`null`、`recipeIds` 非数组、元素非字符串、未知 ID、份数越界、超限、未知菜谱详情、越权、照片越界） | 均为 `4xx` 并带中文错误说明；本轮自测未观察到 `500` |

### 端口冲突与 App 联调

- 后端默认 `3001`，用 `PORT` 换端口；端口被占用时第二实例打印 `[EADDRINUSE] port 3001 already in use. 端口 3001 已被占用，可用 PORT=其它端口 重试` 并以退出码 1 结束，不会静默换端口。
- `verify.ps1` 默认 `39117`，开跑前先探一次 `/recipes`：已被占用会打印「端口 39117 已有服务在响应，先停掉它或换 -Port。」并退出 2，不会去杀别人的进程。
- `5555` 是模拟器/HDC 的设备通道，不是 HTTP 端口：App 调试时它由模拟器占用，不要把后端或 `verify.ps1` 指到 5555，也不要在 5555 上起服务。
- App 调试包的连法是 `hdc rport tcp:3001 tcp:3001` 把设备 3001 转到本机 3001。主机换了端口就同时改 `rport` 两侧，并在启动命令后加 `--pi mealPort <设备端口>`；离线复测加 `--pi mealOffline 1`。
- `qa/tools/verify-live.cjs` 会自己 spawn 本目录的 `server.cjs`（`PORT=0`，从启动行解析端口），设备侧默认 `39229`、可用 `MEAL_PORT` 覆盖；它与本目录 `verify.ps1` 的 `39117` 互不冲突。服务收到 `SIGTERM`/`SIGINT` 会先关空闲连接再退出，App 脚本收尾不会卡住。
- 中文日志在 Windows 默认代码页（CP936）控制台可能显示乱码，路径与错误码仍可读；需要看中文用 Windows Terminal、PowerShell 7 或先 `chcp 65001`。

## 六、文件

| 文件 | 作用 |
| --- | --- |
| `server.cjs` | 服务实现（列表、详情、发现、筛选、采购清单、错误码、CORS、信号关闭），无外部依赖 |
| `lib/discover.cjs` | 按食材发现的纯函数：已有=用户选的食材，matched/missing 按配方取交集与差集；难度/餐次筛选先缩候选；无筛选时按用时、ID 浏览；服务与样例生成共用 |
| `lib/shopping-list.cjs` | 采购清单计算：`recipeIds` 兼容口径与 `selections` 份数缩放的归一化、按份数换算、同名同单位合并；服务与样例生成共用 |
| `lib/recipe-import.cjs` | 链接导入的纯提取：Recipe JSON-LD（含 `@graph`、`HowToStep`/`HowToSection`）→ 微数据兜底；配料拆数量单位、模糊份量标待确认；服务与样例生成共用 |
| `lib/fetch-page.cjs` | 单页抓取与访问限制：协议、公开地址（IPv6 按 16 字节归一）、DNS 与连接对端校验、重定向次数、绝对超时、大小上限、只收 HTML、不带凭据 |
| `lib/store.cjs` | 账号/会话/私有菜谱/照片的 JSON 存储：目录、原子写（临时文件 + rename）、同一文件的串行锁 |
| `lib/auth.cjs` | 注册登录：scrypt 口令、随机不透明 bearer 令牌（只存 sha256）、30 天过期、timingSafeEqual 校验 |
| `lib/private-recipes.cjs` | 私有菜谱校验与增删改查、照片挂载与所有权检查；跨账号统一 404 |
| `lib/photos.cjs` | 照片：5 MiB 上限、JPEG/PNG/WebP 签名识别、去 EXIF/GPS 元数据、随机文件名 |
| `lib/invites.cjs` | 内测邀请码：文件一次性码与环境变量固定码、生成/查询/消费/撤销 |
| `lib/rate-limit.cjs` | 注册、登录、恢复口令与账号安全限流：进程内固定窗口，超限回 429 + Retry-After |
| `scripts/invite.cjs` | 邀请码命令：`new`/`list`/`status`/`revoke`（`npm run invite:*`） |
| `data/recipes.json` | 内置基线源：15 道在架 + 14 道历史兼容菜谱；离线包与固定内容样例从它派生，在线目录可在此基础上按审核策略发布 |
| `data/archive/` | 已发布内容快照，回退用（`npm run content:archive` 生成） |
| `dist/recipes.offline.json` | App 可打包的离线内容：详情字段 + 规范食材词表 + 筛选词表 + 发现/筛选规则（`npm run content:build` 生成） |
| `scripts/content.cjs` | 内容校验、离线包生成、样例重建、快照归档（`validate`/`build`/`check`/`samples`/`archive`） |
| `scripts/import-samples.cjs` | 用 `samples/fixtures/` 的 HTML 夹具重建导入样例（`npm run samples:import`），不联网 |
| `scripts/auth-samples.cjs` | 重建账号、私有菜谱与私有采购样例 45–73（`npm run samples:auth`），不联网 |
| `data/private/` | 运行时账号、会话、私有菜谱与照片（默认；可用 `MEAL_DATA_DIR` 改到临时目录） |
| `CONTRACT.md` | 接口契约、兼容硬线、发现排序与筛选、份数缩放、导入字段与访问限制、离线包格式、更新与回退流程 |
| `selftest.cjs` | 自测：样例回放 + 内容/详情一致性 + 发现与筛选规则 + 采购份数缩放 + 导入路由与访问限制 + 协议检查；`--qa <目录>` 时追加 qa 断言 |
| `verify.ps1` | 一键验收：起服务（默认 39117）→ 自测 → `qa/api-runner.ps1` → 关服务，失败清进程 |
| `package.json` | `npm start` / `test` / `test:qa` / `verify` / `content:*`，无依赖 |
| `samples/` | 78 组请求响应测试夹具与 `index.json`（含发现筛选、份数缩放、链接导入、账号与私有菜谱的固定样例） |
| `samples/fixtures/` | 导入样例用的 HTML 夹具（JSON-LD、`@graph`、微数据、无结构化数据、无配料表），自测直接对它们复算 |

## 七、内容维护、版本与离线包

内置基线只改 `data/recipes.json`，离线 JSON 与固定内容样例由脚本派生。在线目录另由 `lib/catalog-release.cjs` 和 HowToCook 审核/同步流程维护，发布在 `MEAL_CATALOG_DIR/releases/<SHA-256>.json`，不回写内置源或三端离线包；语义版本 `contentVersion` 和在线字节摘要 `version` 不可互换。默认开发目录可以含 15 道基线及已审核增量；生产/逐项审核模式会过滤没有逐项许可记录的基线，因此目录数量允许不同。

`content:build` 会同时覆盖 `backend/dist/recipes.offline.json` 和 `app/entry/src/main/resources/rawfile/recipes.offline.json`。三端并行时先在仓库外隔离镜像运行（保留相对的 `backend/` 与鸿蒙 rawfile/JPEG 路径），比较输出后由对应目录 owner 集成；它不生成 Web 或 Android 文件。`content:validate`、`content:check` 只读，且 `check` 仅核对 Backend/HarmonyOS 两份 JSON 与源数据，并检查内容引用的鸿蒙 JPEG 文件存在，不覆盖 Web/Android，也不证明图片授权、解码或设备可用。`content:samples` 只写 Backend 生成样例及其索引。

```powershell
npm run content:validate    # 校验：ID 唯一、保留字、必填、难度/餐次取值、份量/步骤、两条兼容硬线
npm run content:build       # 仅在获准写鸿蒙目录或隔离镜像时执行；同时写 Backend/HarmonyOS 离线 JSON
npm run content:samples     # 重建列表、详情、发现与采购固定样例（samples/ 下由本脚本写出的条目）
npm run content:check       # 离线包是否与内容源同步（发布前必跑）
npm run content:archive     # 把当前版本快照到 data/archive/recipes-<版本>.json
npm run samples:import      # 用 samples/fixtures 的 HTML 夹具重建导入样例（不联网）
npm run samples:auth        # 重建账号、私有菜谱与私有采购样例 45–73（不联网）
```

- 改内容同时改 `contentVersion`（语义化）和 `updatedAt`；响应头 `X-Content-Version` 会带上它，App 可据此判断是否刷新离线包。
- 回退：把 `data/archive/` 里的旧快照复制回 `data/recipes.json`，把版本号改回旧值，重跑 `content:build`、`content:samples`、`content:check`，再跑 `npm test` / `npm run verify`。
- 发布前验收顺序：`npm test` → `npm run test:qa` → `npm run verify`。三者失败都代表不能交。
- 离线包 `dist/recipes.offline.json` 是给 App 直接打包的单文件：`contentVersion`、`updatedAt`、`discoverRule`、`filterRule`、`filters`（难度与餐次取值）、`maxServings`、`ingredients`（规范食材词表）与 `recipes[]`（含 `difficulty`/`mealSlots`/`steps`），字段与 `GET /recipes/{id}` 一致。
- 份数缩放的口径：`ingredients` 是基准份数 `servings` 的用量，目标份数除以基准份数就是倍数，上限 `maxServings`；同名同单位合并后再展示。

## 八、已知边界（交接给 App 与中控）

- 公共菜谱接口读取当前发布目录；内置源 `data/recipes.json` 不接收客户端写操作，在线同步也不回写它。账号、会话、私有菜谱和照片写在 `data/private/`，重启后还在。
- 健康日志（饮水、运动、睡眠）**不进服务端**：仍只在手机本地保存与备份，接口不接收、不同步。
- 账号体系使用用户名口令：没有邮箱验证；已登录用户可以生成一次性恢复码、改密、撤销其他有效会话或删除账号。没有只凭用户名的密码重置。服务端删除仅覆盖账号与私有菜谱数据，不触碰客户端生活记录。
- 15 道在架菜谱的食材、步骤和菜图来自 [HowToCook](https://github.com/Anduin2017/HowToCook/tree/58c1b9af7900a9489c340bca39ef94a9a62314b1)（Unlicense）。每道保存固定版本原文 `sourceUrl` 和原图 `imageUrl`。`legacyRecipes` 保留 14 道旧配方，仅按 ID 回查。
- `content:build` 同时写入后端与鸿蒙的 `recipes.offline.json`；`content:check` 核对两份 JSON 并检查引用 JPEG 存在，不能替代三端产物对账。
- 份数缩放的上限是 12 份（`maxServings`），超过按 400 处理；基准份数当前都是 1，若以后某道菜改成 2 人份，缩放规则自动按 `目标份数 / 基准份数` 生效。
- 发现接口只按食材名称匹配，不识别同义词（如“西红柿”与“番茄”视为两种词）；词表以离线包 `ingredients` 为准；难度与餐次只做枚举匹配，不做模糊推荐。
- 导入只做通用提取，没有站点专用选择器：认标准 JSON-LD 与 schema.org 微数据，其余页面按 `422` 交回；需要登录、付费墙、验证码、或靠脚本异步注入结构化数据的站点多半导入不了。
- 导入不落库、不缓存、不发布，一次请求只读一个公开页面；多页配方要逐页提交，合并与去重都在 App 本地。
- 抓取限制写死在 `lib/fetch-page.cjs`：绝对计时（单跳 4 秒 / 整体 8 秒，含 DNS 等待与重定向）、512 KiB（解压后超限同样 413）、3 次跳转、只收 HTML、不带 Cookie 与凭据；IPv6 按 16 字节归一判定（`::ffff:` 的十六进制映射与点分写法同判），只放行 `2000::/3` 全局单播。要放宽先评估再改。
- 配料的数量单位靠文本规则拆：中文与常见英文单位能认，冷门写法（“一小把”“公克”）会留在名称里并标 `pending`，由用户改；`1/2` 记 0.5，区间记 `null` + `pending`。
- 导入草稿只有确认后由 `POST /my/recipes` 保存进当前账号的私有菜谱，才成为「我的菜谱」；导入接口自身不落库，服务端也不写共享食谱库、不与内置 15 道合并或去重。
- 照片只保留一份（重新上传即替换），单张 5 MiB、只认 JPEG/PNG/WebP 文件头，落盘前去元数据；数据库里只存文件名、MIME、字节数与更新时间，文件名随机，不暴露账号或菜谱 ID。
- 私有数据都在 `data/private/`：`users.json`、`sessions.json`、`my-recipes/<userId>.json`、`photos/`；`MEAL_DATA_DIR` 可改目录，自测建议指到临时目录，别把测试账号写进工作区。
- 默认只监听 `127.0.0.1`；要局域网联调显式设 `HOST`。未配置 HTTPS 或验证码；登录与账号安全限流仅为单进程内存固定窗口，不在进程间共享，仅适合本机/可信局域网开发。
- 单进程内存计算，未做并发与压力测试；默认同一时刻只服务本机 `127.0.0.1`。
- 未提供已买接口，也未有 `key` 字段；若 App 需要按行持久化，需先加契约并同步 `qa/expected-results.json` 的 `contract.variants.observed`。
- 灰度：无日志、无 HTTPS；登录、找回口令和账号安全操作只有单进程内存限流；仅用于本地联调与自测。
- 真机/模拟器联调、跨机器访问（需改监听地址）未验证，留待中控安排。
- 把 `backend/` 单独拷出去时：`npm start`、`npm test`、`npm run content:*` 可直接用（只依赖本目录），`npm run test:qa` 会因缺少 `../qa` 退出 2，`npm run verify` 会标第二轮缺失并退出 4；这不是故障，是目录边界。

## 九、零采购上线（本机 + 局域网 / 临时隧道）

不买服务器和域名的两条可用路线，都基于同一份 `server.cjs`：

### 1. 局域网（同一 Wi-Fi）

```powershell
npm run start:lan                                # = scripts/serve-lan.ps1，监听 0.0.0.0:3001
npm run start:lan -- -Port 3001 -OpenFirewall    # 需要管理员时放行入站 TCP 3001（专用网络）
```

脚本会打印本机与局域网地址：

- 本机：`http://127.0.0.1:3001`
- 同一 Wi-Fi 的手机/真机：`http://<局域网IP>:3001`（本机当前是 `172.17.30.55`，换网络会变）
- 安卓模拟器访问宿主机：`http://10.0.2.2:3001`；鸿蒙模拟器同理，不支持就用局域网 IP

Windows 防火墙默认拦入站 3001，用管理员 PowerShell 执行一次：

```powershell
New-NetFirewallRule -DisplayName 'yewuchen backend' -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private
```

### 2. 临时公网 HTTPS（Cloudflare Quick Tunnel）

```powershell
winget install --id Cloudflare.cloudflared
npm run start:tunnel                             # 端口没服务就先起一个，再开隧道；Ctrl+C 一起停
```

打印出的 `https://xxx.trycloudflare.com` 直接填进各端 base URL。注意：

- 地址每次重启都不同，电脑关机或关窗口就断，只适合联调与内测演示；
- 走 HTTPS 后客户端不用再允许明文流量；
- 暴露期间 CORS 仍是 `*`（当前契约如此），别在公共 Wi-Fi 下长期开着；
- 账号隔离、照片鉴权、私有菜谱 404 在隧道下行为不变，数据仍只写本机 `data/private/`。

### 3. 数据与备份

两条路线都不改存储：账号、会话、私有菜谱、照片与恢复码哈希都在 `backend/data/private/`。服务端不自动备份；运行方如需备份，必须手动加密并限制在 30 天内保留。用户删除账号会立即清除在线数据；备份在保留期内可能仍含删除前的数据，运行方必须维护删除记录，并在任何恢复时排除对应账号及其会话、菜谱和照片，同时沿用删除后的邀请码 `usedBy` 清理状态，避免账号复活。客户端本机生活记录不属于后端备份，也不会由服务端删除。

### 4. 邀请码内测（当前注册方式）

内测期注册要邀请码，公开注册等于关闭：

```powershell
npm run invite:new                  # 生成 1 个一次性邀请码
npm run invite:new -- 5 --note 家人  # 批量生成并备注
npm run invite:list                 # 看哪些未用、哪些已用
npm run invite:revoke -- ABCD-EFGH-JK
npm run invite:status               # 当前是否必须邀请码
```

把码单独发给测试者，App 注册页多一个「邀请码」输入框，提交时放进 `inviteCode`。用掉后该码失效。开发机想用固定码可设 `MEAL_INVITE_CODES=TEST-CODE`（可重复使用）；想连固定码也关掉就设 `MEAL_INVITE_REQUIRED=1`。

注册每 IP 每小时 20 次、登录每 IP+用户名 10 分钟 10 次，超限 `429` 并带 `Retry-After`，客户端按提示稍后再试。
