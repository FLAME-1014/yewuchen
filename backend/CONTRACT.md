# 接口契约（v1.9 · 内容版本 2.0.0）

面向 App 的稳定契约。字段沿用既有风格；新增字段只增不改，旧接口形状保持首轮交付时的样子。

## 固定约定

- 地址：`http://127.0.0.1:<PORT>`，默认 `3001`，可离线在 App 侧打包（见文末离线包）。
- 所有响应带 `X-Content-Version: 2.0.0`；App 可据此判断内容版本。
- `GET /recipes` 的列表字段**冻结为** `id`、`name`、`ingredients`。详情字段只出现在详情接口。
- 路由优先级：`/recipes` → `/recipes/discover` → `/recipes/import` → `/recipes/{id}`。`discover` 与 `import` 是保留字，菜谱 ID 不允许取这两个名字（内容校验会拦）。
- 首轮两道菜是兼容硬线，ID 与食材数量不得变：
  - `tomato-egg`：番茄 2 个、鸡蛋 2 个
  - `tomato-tofu-soup`：番茄 1 个、豆腐 1 块
- 请求体上限按接口分：注册登录/采购清单等小接口 `16 KiB`，`POST /my/recipes` 与 `PATCH /my/recipes/{id}` `128 KiB`，照片 `5 MiB`；超限一律 `413`，客户端按对应上限控制，不需要额外更严的截断。
- 内容共 15 道一人食，涵盖主食、蔬菜、蛋豆、肉类与汤，每道附原文与本地照片。
- 每道菜的三个浏览/份量字段：
  | 字段 | 取值 | 含义 |
  | --- | --- | --- |
  | `difficulty` | `easy`、`medium`、`hard` | 操作难度，只用于筛选与展示 |
  | `mealSlots` | `breakfast`、`lunch`、`dinner` 组成的数组，至少 1 项 | 适合的餐次，只用于筛选与展示 |
  | `servings` | 正整数，当前为 1–3 份 | 配方的**基准份数**；采购清单按 `目标份数 / 基准份数` 缩放 |

## 接口

### 手机上使用的公共目录

`GET /catalog/manifest` 返回 `{schemaVersion:1,version,updatedAt,snapshotUrl}`。`updatedAt` 为 UTC ISO 时间，`version` 是快照实际字节的 SHA-256 小写十六进制。`If-None-Match` 命中当前 ETag 时返回 304。

`GET /catalog/releases/<version>.json` 返回 `{schemaVersion:1,recipes,legacyRecipes}`，在架菜包含 `photoSha256` 与 `photoBytes`。每张照片从同一服务的 `/catalog/photos/<photoSha256>.jpg` 下载。快照最多 8 MiB，两个集合合计最多 300 道，单张 JPEG 最多 2 MiB，去重后的在架照片合计最多 64 MiB。客户端按快照声明的字节数和哈希验证图片，校验成功才启用整个版本。更新中遇到文件 404 时保留已有缓存并重新检查 manifest。允许撤回后在架菜为零。

`X-Content-Version` 标记内置基线，`X-Catalog-Revision` 标记服务当前发布的快照。定时周期、审核配置、健康探针和运维凭据见 [README.md](README.md)。

### GET /recipes

示例见下方完整响应。

样例：`samples/00-recipes.request.json` / `samples/00-recipes.response.json`（15 道）。

### GET /recipes/discover

按食材找菜，也可只按条件浏览。查询参数：

| 参数 | 说明 |
| --- | --- |
| `ingredient` | 可重复，多个食材名，视为“家里已有”；中文需 URL 编码。只按名称匹配，忽略份量与单位；同名重复只计一次 |
| `maxMinutes` | 可选，正整数；只返回 `timeMinutes` 不大于它的菜谱 |
| `difficulty` | 可选，可重复，取 `easy`/`medium`/`hard`；菜谱 `difficulty` 命中其一即可 |
| `mealSlot` | 可选，可重复，取 `breakfast`/`lunch`/`dinner`；菜谱 `mealSlots` 含其一即可 |

规则：

- 筛选先缩小候选，再做食材匹配：`difficulty` 与 `mealSlot` 之间是“且”，两个参数内部重复值是“或”，都可单独使用（不带 `ingredient` 时是纯浏览）。筛选不改变匹配口径和排序规则。
- 每道菜的 `matched` 是**配方食材里已有**的部分（按配方顺序列名），`missing` 是**配方食材里还缺**的部分（按配方顺序列名）。
- 有 `ingredient` 时，至少命中一种才进候选；无 `ingredient` 时返回全部，`matched`/`missing` 为空。
- 排序：有 `ingredient` 时食材已齐（缺 0 种）→ 缺少种数少 → 用时短 → 稳定 ID 字典序；无 `ingredient` 时按用时短 → 稳定 ID 字典序，跳过缺料数。
- 返回每道菜的 `id`、名称、分类、`difficulty`、`mealSlots`、用时、`matched`、`missing`、`ready`（有筛选且配方食材全都有）。
- 参数非法：`maxMinutes` 不是正整数 → `400 {"error":"maxMinutes 须为正整数"}`；`difficulty` 取值不认识 → `400 {"error":"difficulty 须为 easy、medium、hard 之一"}`；`mealSlot` 取值不认识 → `400 {"error":"mealSlot 须为 breakfast、lunch、dinner 之一"}`；非 GET → `405`。
- 零结果不是错误：`200` + `count: 0` + 空数组。

示例：`samples/18-discover-full-match.response.json`。

顶层 `ingredients`、`difficulties`、`mealSlots` 回显本次生效的值（空数组表示未给），方便 App 保持筛选状态。

固定样例（App 与中控对照用）：

| 文件前缀 | 场景 | 预期 |
| --- | --- | --- |
| `17-discover-browse` | 无食材浏览 | `200`，15 道，首项为洋葱炒鸡蛋 |
| `18-discover-full-match` | 番茄 + 鸡蛋 | `200`，6 道，首项为糖拌西红柿 |
| `19-discover-missing-one` | 番茄 + 豆腐 | `200`，2 道，首项为糖拌西红柿 |
| `20-discover-time-cap` | 番茄 + 鸡蛋 + `maxMinutes=10` | `200`，2 道，首项为微波炉鸡蛋羹 |
| `21-discover-zero` | 巧克力 | `200`，`count: 0`，空数组 |
| `22-discover-bad-max-minutes` | `maxMinutes=abc` | `400 maxMinutes 须为正整数` |
| `23-discover-filter-easy` | `difficulty=easy` | `200`，8 道，首项为洋葱炒鸡蛋 |
| `24-discover-filter-breakfast` | `mealSlot=breakfast` | `200`，3 道，首项为微波炉鸡蛋羹 |
| `25-discover-filter-easy-dinner` | `difficulty=easy&mealSlot=dinner` | `200`，8 道，首项为洋葱炒鸡蛋 |
| `26-discover-filter-with-terms` | 番茄 + 鸡蛋 + `mealSlot=breakfast` | `200`，2 道，首项为微波炉鸡蛋羹 |
| `27-discover-bad-difficulty` | `difficulty=简单` | `400 difficulty 须为 easy、medium、hard 之一` |
| `28-discover-bad-meal-slot` | `mealSlot=supper` | `400 mealSlot 须为 breakfast、lunch、dinner 之一` |

### GET /recipes/{id}

```
200 {"recipe":{"id":"tomato-egg","name":"番茄炒蛋","category":"炒菜","difficulty":"easy","mealSlots":["lunch","dinner"],
     "servings":1,"timeMinutes":10,
     "ingredients":[{"name":"番茄","quantity":2,"unit":"个"}],
     "steps":["番茄切滚刀块……","热锅下油……"],
     "source":"首轮交付数据（2026-12-07），食材与数量保持不变"}}
404 {"error":"菜谱不存在"}
```

- `ingredients` 是**一份基准份数（`servings`）的用量**；要几份由 App 按 `目标份数 / servings` 换算后展示，采购清单接口也按同一比例算。
- 在架 `recipes` 的详情含 `sourceUrl`（原文）、`imageUrl`（原始照片）、`cover`（鸿蒙 rawfile 中的 JPEG），可带 `ingredientNotes`（按原方份数的范围、适量或可选项）与 `extraIngredientNames`（未列入定量表的必需食材，参与匹配）。历史 `legacyRecipes` 可按 ID 查看或采购，不进入列表、发现。详见 `77-recipe-detail-corn-ribs`。
- 采购返回的 `items` 只合算精确用量；所选菜有原方补充用量时，另附 `ingredientNotes: [{recipeId,name,servings,baseServings,notes}]`，文字保留基准份数。详见 `78-shopping-list-corn-ribs`。
- 未知 ID → `404`；`/recipes/` 空 ID 仍是路由级 `404 接口不存在`；方法不符 → `405`。
- 样例：`samples/12-recipe-detail-tomato-egg.*`、`13-recipe-detail-tomato-tofu-soup.*`、`14-recipe-detail-garlic-greens.*`、`15-recipe-detail-unknown.*`。

### POST /recipes/import

把一篇公开菜谱页面转成**可编辑草稿**，供 App 展示、修改；用户确认后由 App 调用 `POST /my/recipes` 保存到**当前登录账号**。接口本身**不发布、不写入共享食谱库、不落盘、不缓存**，每次请求重新抓取。

```
请求 {"url":"https://cook.example.com/tomato-egg"}
200 {"draft":{
      "name":"番茄炒蛋","category":"家常菜","difficulty":null,"mealSlots":[],
      "servings":2,"servingsText":"2 人份","timeMinutes":20,
      "ingredients":[{"raw":"番茄 2 个","name":"番茄","quantity":2,"unit":"个","pending":false}],
      "steps":[{"text":"番茄切块，鸡蛋打散加一点盐。","section":null}],
      "source":{"url":"https://cook.example.com/tomato-egg","site":"cook.example.com","title":"番茄炒蛋","via":"json-ld","publishedAt":null},
      "pendingFields":["difficulty","mealSlots"],
      "notes":["草稿仅在本次响应里返回，确认后由 App 调用 POST /my/recipes 保存到当前账号；接口不写共享食谱库"]}}
```

草稿字段与 `GET /recipes/{id}` 的 `recipe` 对齐，另加草稿专用的三项：

| 字段 | 说明 |
| --- | --- |
| `servings` / `servingsText` | `servings` 仅在页面给出能确定的份数时是数字（"2 人份"、"4 份"）；否则 `null`，"2-3 人份"这类原文放 `servingsText` 并进 `pendingFields` |
| `ingredients[].raw` | 配料原文，原样保留，便于用户对照与回查 |
| `ingredients[].quantity` / `unit` | 能确定的照抄：`2 个`、`300 克`、`1/2 勺`→0.5、`两个`→2、`猪里脊100克`→100 克。模糊份量（适量、少许、若干、按需）与区间（2-3 勺、2~3 根）一律 `quantity: null` 且 `pending: true`，`reason` 写明原因，**不补默认数值** |
| `steps[].section` | 页面用 `HowToSection` 分节的保留小节名，普通步骤为 `null` |
| `pendingFields` | 需要用户确认的字段名：`difficulty`、`mealSlots` 恒在其中（不从页面猜）；`servings`、`timeMinutes`、`steps` 在页面缺失时加入 |
| `source` | 保留来源链接：`url`（最终地址）、`site`（主机名）、`title`、`via`（`json-ld` 或 `microdata`）、`publishedAt` |
| `notes` | 给界面看的短句：提取方式、几项用量待确认、草稿不落库 |

提取规则：

- 只做通用提取，不针对具体站点写选择器。顺序：标准 `Recipe` JSON-LD（含 `@graph`、数组、`mainEntity` 嵌套）→ 无 JSON-LD 时退回 schema.org 微数据（`itemprop`）→ 两者都没有就是 `422`。
- 步骤结构认字符串、多行字符串（去掉行首编号）、`HowToStep`、`HowToSection` 套 `HowToStep`/`HowToDirection`、以及 `itemListElement`；最多 60 步，每步 400 字符。
- 配料最多 60 项；`recipeIngredient` 元素是字符串或 `{name,text}` 对象都认。
- 用时读 `totalTime`，其次 `cookTime`、`prepTime`，支持 `PT20M`、`PT1H10M`。

访问限制（服务端强制，不可由请求放宽）：

- 只允许 `http` 与 `https`；URL 不能带用户名或密码；不发送 Cookie、`Authorization` 或任何凭据。
- 目标必须是公开地址：拒绝 `localhost`、`.local`/`.internal`/`.lan`/`.test` 等内网域名，拒绝私有与保留 IPv4/IPv6 段；域名先做 DNS 解析，**任一**解析结果落在私有段即拒；连接建立后再核对 socket 实际对端地址，防 DNS rebinding。
  IPv6 统一按 16 字节归一判定：`::ffff:` 的点分与十六进制两种写法（`::ffff:127.0.0.1` 与 `::ffff:7f00:1`）、压缩与完整展开写法结果一致；只放行 `2000::/3` 全局单播，`::`/`::1` 等 `::/96`（含 IPv4 兼容段）、`100::/64`、`fc00::/7`、`fe80::/10`、`ff00::/8`、文档段 `2001:db8::/32` 与 `3fff::/20`、`2001::/23` 特殊用途（含 Teredo、基准测试、ORCHID）、6to4 `2002::/16` 一律拒；NAT64 `64:ff9b::/96` 按内嵌 IPv4 判。
- 重定向最多 3 次，每一跳都重新做上面的公开地址校验；只跟随 HTTP 3xx 的 `Location`，不执行页面脚本、不跟随 meta refresh 或 JS 跳转。
- 超时是**绝对计时**：单跳 4 秒、整体 8 秒，覆盖 DNS 等待、连接、响应与重定向全生命周期；到点即销毁进行中的请求并清掉定时器与监听，迟到的 DNS 结果不会再发起连接。
- 响应体上限 512 KiB：读取中超过立刻停；压缩传输按解压后大小判，解压超限同样是 `413`。只接受 `text/html` 与 `application/xhtml+xml`；`Content-Type` 缺失或为其它类型一律 `422`，不把未知 MIME 的正文交给解析器。

错误码（都是 `{"error":"…"}`）：

| 情况 | 结果 |
| --- | --- |
| `url` 缺失、非字符串、空白 | `400 url 须为公开页面地址` |
| 非绝对地址 / 非 http(s) / 带凭据 / 指向本机或内网 / url 过长 | `400`，说明具体原因（抓取前就拒，不发起连接） |
| 来源页面超过 512 KiB（含解压后超限） | `413 来源页面超过 512 KiB，无法导入` |
| Content-Type 缺失或不是 HTML | `422 来源不是 HTML 页面`；缺失时 `contentType: null`，其它类型带原值。两种都不读正文、直接断开上游 |
| 页面没有可识别的菜谱结构化数据 | `422 页面里没有可识别的菜谱结构化数据` |
| 有结构化数据但没有配料表 | `422 页面里的菜谱没有配料表` |
| 上游返回非 2xx | `502 来源页面返回 <状态码>`（带 `upstreamStatus`） |
| DNS 失败、连接失败、跳转超过 3 次 | `502` |
| 超时 | `504 抓取来源页面超时` |
| 方法不是 `POST` | `405`（`Allow: POST, OPTIONS`） |

样例：`35-recipe-import-jsonld`（结构完整）、`36-recipe-import-graph`（`@graph` + 分节步骤）、`37-recipe-import-pending`（用量待确认）、`38-recipe-import-microdata`（微数据兜底）、`39-recipe-import-unsupported`（无结构化数据 422）、`40-recipe-import-empty-ingredients`（无配料表 422）、`41-recipe-import-not-html`（非 HTML 422）、`42-recipe-import-bad-url`（非绝对地址 400）、`43-recipe-import-blocked-url`（本机地址 400）、`44-recipe-import-missing-content-type`（缺 Content-Type 422，`contentType: null`）。35–41 与 44 带 HTML 夹具在 `samples/fixtures/`，`npm test` 直接对夹具复算，不联网；42、43 在抓取前就拒，走 HTTP 回放。

### POST /shopping-list

三种口径：`recipeIds`（旧兼容，独占）与 `selections`、`privateSelections`（可同时出现）。

```
旧（保留） {"recipeIds":["tomato-egg","tomato-tofu-soup"]}
公共       {"selections":[{"recipeId":"tomato-egg","servings":2},{"recipeId":"tomato-tofu-soup","servings":1}]}
混合       {"selections":[{"recipeId":"tomato-egg","servings":1}],
            "privateSelections":[{"recipeId":"<当前账号的私有菜谱 ID>","servings":2}]}
200 {"items":[{"name":"番茄","quantity":5,"unit":"个"},{"name":"鸡蛋","quantity":2,"unit":"个"},{"name":"豆腐","quantity":1,"unit":"块"}]}
```

- `recipeIds`：首轮兼容口径，ID 已知、去重后每道按**基准份数原量**计一次。旧双选仍是番茄 3 个、鸡蛋 2 个、豆腐 1 块。它**不能**与 `selections` 或 `privateSelections` 同用。
- `selections`：公共菜谱，`recipeId` 须已知，`servings` 须为 `1`–`12` 的整数（目标份数）。物料按 `配方用量 × (servings / 基准份数)` 计算；同一 `recipeId` 出现多次时份数相加后再算。
- `privateSelections`：当前账号保存的私有菜谱，形状与缩放规则同 `selections`（同样 `1`–`12` 份、同一份数相加规则）；最多 100 条。**只要请求里出现这个字段（哪怕空数组）就必须带 `Authorization: Bearer`**，服务端先认证再读私有菜谱。
- 两种来源在同一次请求里一起算：先各按份数缩放，再按同名同单位（`name+unit`）合并相加，跨单位不合计；行顺序按物料首次出现顺序（公共在前、私有追加）。缩放结果保留两位小数，整数不带小数点。
- 空 `recipeIds`、空 `selections` 或空 `privateSelections` 都返回 `200 {"items":[]}`（私有字段仍需令牌）。
- `recipeIds` 与 `selections` 同给 → `400 recipeIds 与 selections 只能给一个`；`recipeIds` 与 `privateSelections` 同给 → `400 recipeIds 与 privateSelections 只能给一个`；三种都没给 → `400 recipeIds 须为已知菜谱 ID 组成的数组`。
- `selections` 非法（非数组、元素非对象、`recipeId` 未知、`servings` 非 1–12 整数）→ `400 selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数`。
- `privateSelections` 非数组、元素非对象或 `servings` 非 1–12 整数 → `400 privateSelections 须为 {recipeId, servings} 数组，recipeId 须属于当前账号、servings 须为 1 到 12 的整数`；超过 100 条 → `400 privateSelections 最多 100 条`。
- `privateSelections` 里的 ID 不属于当前账号（含根本不存在）→ `404 菜谱不存在`，不区分两种情况、不泄漏存在性。
- 私有菜谱不能直接采购时整单 `400`，**不生成部分结果**：
  - 基准份数为空 → `400 私有菜谱 <id> 不能用于采购：没有基准份数`；
  - 含待确认配料 → `400 私有菜谱 <id> 不能用于采购：含待确认配料`；
  - 配料缺数量或单位 → `400 私有菜谱 <id> 不能用于采购：配料缺少数量或单位`；
  - 没有配料 → `400 私有菜谱 <id> 不能用于采购：没有配料`。
- 未带令牌的私有请求 → `401`（`缺少会话令牌` / `会话无效或已过期`），与其它受保护接口一致。
- 非法 JSON → `400`；超过 **16 KiB** → `413 请求体超过 16 KiB`（采购清单；私有菜谱保存见 128 KiB）。
- 样例：`01-empty`、`02-two-dishes`（旧双选，数量不变）、`03-soup-only`、`04-egg-only`、`05-duplicate-ids`、`06-unknown-id`、`07-ids-not-array`、`16-shopping-list-new-dishes`、`29-shopping-list-selections`（番茄 5、鸡蛋 4、豆腐 1）、`30-shopping-list-selections-grams`（上海青 600 克）、`31-shopping-list-selections-dup`、`33-shopping-list-bad-servings`、`34-shopping-list-both-forms`、`63-shopping-list-private-merge`（公共 1 份 + 私有 2 份，番茄 2+3=5）、`64-shopping-list-private-dup`（私有重复 ID 份数相加）、`65-shopping-list-private-no-token`（401）、`66-shopping-list-private-pending`（待确认 400）、`67-shopping-list-private-foreign`（他人条目 404）、`68`/`69-shopping-list-private-servings-*`（0 与 13 的边界 400）、`70-shopping-list-private-no-servings`、`71-shopping-list-private-no-unit`、`72-shopping-list-recipeids-with-private`（旧口径与私有同给 400）、`73-shopping-list-private-too-many`（超过 100 项，400）。

## 账号与会话（Bearer）

用标准库 scrypt 存口令（每账号随机盐），会话是 32 字节随机不透明令牌，服务端只存令牌的 sha256 与过期时间，**30 天**过期。

| 接口 | 方法 | 请求 | 成功响应 |
| --- | --- | --- | --- |
| `/auth/register` | `POST` | `{"username":"demo_a","password":"长度 8–128","inviteCode":"内测邀请码（需要时）"}` | `201 {"user":{"id","username","createdAt"},"token":"<opaque>","expiresAt":"ISO"}`；缺码/错码 `400`，限流 `429` |
| `/auth/login` | `POST` | 同上 | `200`，同上形状，新令牌 |
| `/auth/logout` | `POST` | 无（带令牌） | `200 {"ok":true}`，当前令牌立即失效 |
| `/auth/me` | `GET` | 无（带令牌） | `200 {"user":{"id","username","createdAt"}}` |
| `/auth/recovery-codes` | `POST` | 带当前令牌，`{"currentPassword":"当前密码"}` | `200 {"ok":true,"codes":[8 个恢复码]}`；当前密码错 `403` |
| `/auth/password/recover` | `POST` | 无令牌，`{"username":"demo_a","recoveryCode":"恢复码","newPassword":"8–128 位"}` | `200 {"ok":true}`；未知用户或恢复码无效/已用均返回同一 `401`，不返回令牌 |
| `/auth/password/change` | `POST` | `currentPassword`、`newPassword`（带当前令牌） | `200 {"ok":true,"revokedSessions":<数量>}`；保留当前令牌，撤销该账号其他会话 |
| `/auth/sessions/revoke-others` | `POST` | `currentPassword`（带当前令牌） | `200 {"ok":true,"revokedSessions":<数量>}`；仅保留发起请求的当前会话 |
| `/auth/account` | `DELETE` | 带当前令牌，`{"currentPassword":"当前密码","confirmUsername":"账号原样用户名"}` | `204` 空响应体；口令错 `403`，确认名不完全匹配 `400` |

- 用户名：3–32 位字母、数字、`_`、`.`、`-`，**大小写不敏感**唯一；重复注册 `409 用户名已被占用`。
- 邀请制（内测期）：存在邀请码（文件 `data/private/invite-codes.json` 或环境变量 `MEAL_INVITE_CODES`）或设了 `MEAL_INVITE_REQUIRED=1` 时，注册必须带 `inviteCode`；缺码、错码、码已使用都回 `400 邀请码无效或已使用`。文件里的码一次性，环境变量的码可重复用；`npm run invite:new/list/revoke` 管理。
- 注册限流：同一 IP 每小时 20 次，超出 `429 尝试过于频繁，请稍后再试` 并带 `Retry-After`；登录同一 IP+用户名 10 分钟 10 次，同样 `429`。进程内计数，重启清零。
- 口令长度 8–128；登录失败与账号不存在都给 `401 用户名或密码不正确`，不探测用户名是否存在。
- `POST /auth/recovery-codes` 需要有效 bearer 与正确 `currentPassword`。每次成功生成 8 个新的 128 位随机恢复码，格式为 8 组大写十六进制字符（`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`）；响应是唯一能看到明文的地方。服务端只保存 SHA-256 哈希。再次生成会整体替换之前尚未使用的集合。
- `POST /auth/password/recover` 仅凭用户名、恢复码与新口令找回；不接受只有用户名的重置。用户名按大小写不敏感规则查找，恢复码转大写并去掉空格和连字符后校验。成功只消耗匹配的一个码，设置新 scrypt 盐/哈希、撤销该用户全部会话，并仅回 `200 {"ok":true}`；其余未用恢复码仍有效。新口令须为 8–128 位。未知用户名、无效码和已用码均返回相同 `401 {"error":"用户名、恢复码或密码不正确"}`。
- 找回口令每个来源 IP 与规范化用户名分别限 10 分钟 5 次，使用固定窗口；第 6 次及之后返回 `429` 与 `Retry-After`。进程重启清零；单进程部署，多实例各自计数。
- 改密、撤销其他会话、生成恢复码和删除账号均须再次提供当前口令；新口令长度 8–128。错误当前口令回 `403 当前密码不正确`，未认证仍回标准 `401`，避免客户端把口令错误当成会话失效清除登录。四接口按来源 IP 与账号共用限流，每 10 分钟最多 5 次，超限 `429` 带 `Retry-After`。
- 修改口令以 scrypt 新盐/新哈希保存，同时撤销该账号其他有效会话；本请求 bearer 会话保留且原过期时间不变。`revokedSessions` 只表示本次撤销的有效其他会话数，不返回设备、令牌或会话标识。
- `POST /auth/sessions/revoke-others` 复用当前口令校验并保留当前 bearer，撤销同账号所有其他有效会话；重复请求幂等，第二次 `revokedSessions` 为 0。服务端不声称识别设备，也不提供会话列表或指定设备撤销。
- `DELETE /auth/account` 要求当前 bearer、正确 `currentPassword` 和与账号用户名大小写及字符均完全一致的 `confirmUsername`。成功前删除在线用户、其全部会话、私有菜谱文档及其引用照片，并将文件邀请码的 `usedBy` 置空、保留 `usedAt` 历史；只有全部在线删除成功才回 `204`。必要文件操作失败返回通用 `500`，不回 `204`；服务端之外的本机生活记录不在此删除范围。
- 后端不自动备份私有账号数据。运行方自行负责手动加密备份，备份保留不超过 30 天；账号在线删除立即生效。恢复备份时，运行方必须排除备份之后已删除的账号及其会话、菜谱和照片，并沿用删除后的邀请码 `usedBy` 清理状态，不能因还原旧快照复活账号。
- 所有受保护接口都要 `Authorization: Bearer <token>`；缺头 `401 缺少会话令牌`，令牌未知或过期 `401 会话无效或已过期`（同时带 `WWW-Authenticate: Bearer`）。
- 响应里**不会**出现盐、口令哈希、恢复码哈希或明文口令；恢复码明文只在生成它们的 `POST /auth/recovery-codes` 响应里出现。
- 样例：`45-auth-register`（带 `inviteCode`）、`46-auth-register-duplicate`、`47-auth-login`、`48-auth-login-wrong-password`、`49-auth-me`、`50-auth-me-no-token`、`51-auth-me-bad-token`、`75-auth-register-no-invite`（缺码 400）、`76-auth-register-bad-invite`（错码 400）。样例中的 `<token>`、`<username>`、`<invite-code>` 由 `npm test` 在回放前换成真实临时值。

## 私有菜谱

每个账号只看到自己的条目；跨账号访问一律 `404 菜谱不存在`，不区分「不存在」与「别人的」。

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/my/recipes` | `GET` | `200 {"recipes":[...]}`，按创建时间倒序 |
| `/my/recipes` | `POST` | 保存用户确认过的草稿，`201 {"recipe":{...}}`；最多 500 条，超出 `409` |
| `/my/recipes/{id}` | `GET` | `200 {"recipe":{...}}`；不存在或非本人 `404` |
| `/my/recipes/{id}` | `PATCH` | 部分更新（只给要改的键），`200 {"recipe":{...}}`；校验同创建 |
| `/my/recipes/{id}` | `DELETE` | `204` 无响应体；连同照片一起删 |

条目字段（与导入草稿对齐）：

```
{"recipe":{"id":"uuid","name":"番茄炒蛋（我的）","category":"家常菜",
  "difficulty":"easy","mealSlots":["lunch","dinner"],"servings":2,"timeMinutes":10,
  "ingredients":[{"name":"番茄","quantity":2,"unit":"个","pending":false,"raw":"番茄 2 个"}],
  "steps":[{"text":"番茄切块，鸡蛋打散。","section":null}],
  "source":{"url":"https://…","site":"…","title":"页面标题","via":"json-ld","publishedAt":null},
  "photo":{"mime":"image/png","bytes":123} | null,
  "createdAt":"ISO","updatedAt":"ISO"}}
```

- 校验：`name` 必填（≤120），`category` ≤60，`difficulty` 取 `easy/medium/hard/null`，`mealSlots` 取 `breakfast/lunch/dinner`，`servings` 1–12 整数或 null，`timeMinutes` 1–600 整数或 null，`ingredients` 1–60 项且同名同单位不重复，`quantity` 正数或 null（`pending:true` 时必须为 null），`steps` 最多 60 步（`text` ≤400）。
- 保存的是用户确认后的内容：导入接口只回草稿，确认、改名、补用量都由 App 完成后再 `POST /my/recipes`。
- 健康日志（饮水、运动、睡眠）**不在这里**：仍只存手机本地，服务端不接收、不同步。
- 请求体上限 **128 KiB**（`POST /my/recipes` 与 `PATCH /my/recipes/{id}`），足够放下契约允许的最大内容（60 项配料、60 步、每步 400 字）；超过回 `413 请求体超过 128 KiB`，客户端按这个上限控制即可，不需要更严的截断。
- `source` 的 `url`、`site`、`title`、`via`、`publishedAt` 都原样保存，导入草稿里的来源信息保存后仍完整可读。
- 样例：`52-my-recipes-empty`、`53-my-recipes-create`、`54-my-recipe-get`、`55-my-recipe-patch`、`59-my-recipe-other-user`、`60-my-recipe-delete`、`61-my-recipes-large-body`（60 步上界）、`62-my-recipes-body-too-large`（超 128 KiB）。

## 私有菜谱照片

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/my/recipes/{id}/photo` | `POST` | 请求体是图片字节（`Content-Type: image/jpeg`、`image/png` 或 `image/webp` 均可，实际按文件头判定），也接受 multipart/form-data（取第一个 image/* 部件），`201 {"recipe":{...}}`，替换旧图 |
| `/my/recipes/{id}/photo` | `GET` | `200` 图片字节，响应头带真实 `Content-Type` 与 `Cache-Control: private`；没有照片 `404 这篇菜谱没有照片` |
| `/my/recipes/{id}/photo` | `DELETE` | `200 {"recipe":{...}}`，`photo` 为 `null`；**幂等**，本来没有照片也回 `200` |

- 单张上限 **5 MiB**（multipart 按请求体总大小算），超过 `413 图片超过 5 MiB 上限`；非 JPEG/PNG/WebP 内容 `400 只支持 JPEG、PNG、WebP 图片`。multipart 里没有 `image/*` 部件时 `400 multipart 请求里没有图片部件`。
- 落盘前去掉元数据：JPEG 丢弃 APP0–APP15 与 COM 段，PNG 丢弃 `eXIf`/`tEXt`/`zTXt`/`iTXt`/`tIME` 块，WebP 丢弃 `EXIF`/`XMP ` 块；GPS 定位信息随之清除。
- 文件名是 16 字节随机串 + 扩展名，不含账号或菜谱 ID；取图、上传、删图都先校验会话与菜谱所有权，跨账号 `404`；删除照片是幂等的，重复删除仍回 `200` 与 `photo: null`。
- 样例：`56-my-recipe-photo-post`（上传带 GPS 的 PNG）、`57-my-recipe-photo-get`（取回已清洗的字节）、`58-my-recipe-photo-delete`。

## 运行与访问

- 监听地址：`HOST`（默认 `127.0.0.1`，只本机）、`PORT`（默认 `3001`）。做局域网联调时显式设 `HOST=0.0.0.0` 或本机网卡地址；**默认不会**监听公网。
- CORS：所有响应带 `Access-Control-Allow-Origin: *`，允许的头为 `Content-Type, Authorization`，`OPTIONS` 预检回 `204` 并带该路由的 `Allow-Methods` 与 `Allow`。
- 私有路由要求 `Authorization`；公开内容接口不需要令牌。

## 数据目录

- 默认 `backend/data/private/`（可用 `MEAL_DATA_DIR` 指到别处，测试建议指到临时目录）：
  - `users.json`：账号，含 scrypt 盐与哈希；
  - sessions.json：会话，只存令牌的 sha256 与过期时间；
  - `my-recipes/<userId>.json`：每个账号一份私有菜谱；
  - `photos/<random>.<ext>`：照片文件。
- 写入用「临时文件 + rename」原子替换，同一文件的读改写有进程内串行锁，避免并发互相覆盖；照片写入与条目更新在同一把锁里，替换旧图后再删旧文件。

## 离线包（App 打包用）

`dist/recipes.offline.json`，由 `data/recipes.json` 生成：

```
{"contentVersion":"2.0.0","updatedAt":"2026-12-11",
 "discoverRule":{"match":"…","dedupe":"…","filter":"…","sort":"…","maxMinutes":"…"},
 "filterRule":{"difficulty":"…","mealSlot":"…","combine":"…"},
 "filters":{"difficulty":["easy","medium","hard"],"mealSlots":["breakfast","lunch","dinner"]},
 "maxServings":12,
 "ingredients":[…],           // 规范食材名，已排序，供“按食材找”选择
 "recipes":[{"id","name","category","difficulty","mealSlots","servings","timeMinutes","ingredients","steps","source","sourceUrl","imageUrl","cover",…}],
 "legacyRecipes":[…]}
```

App 本地按 `discoverRule`、`filterRule` 的同一套规则实现离线匹配与筛选；`ingredients` 是唯一候选词表，`filters` 是筛选按钮的取值来源，别在客户端另造词。

## 内容更新与回退

1. 只改 `data/recipes.json`，跑 `npm run content:validate` 校验（含两条兼容硬线、保留 ID、必备字段、`difficulty`/`mealSlots` 取值）。
2. `npm run content:build` 重新生成离线包；`npm run content:samples` 重建列表、详情、发现与采购固定样例；`npm run content:check` 确认离线包同步。
3. 改 `contentVersion` 和 `updatedAt`，`npm run content:archive` 存快照到 `data/archive/recipes-<版本>.json`。
4. 回退：把快照复制回 `data/recipes.json`，版本号改回旧值，重跑 `content:build`、`content:samples`、`content:check`。
5. 发布前由用户跑 `npm test`、`npm run test:qa`、`npm run verify`。

## 兼容性检查（自动）

`npm test` 会断言：列表字段只有 `id/name/ingredients`；两道首轮菜的食材数量未变；每道菜详情与数据源一致（含 `difficulty`/`mealSlots`）；`difficulty`/`mealSlots` 取值在枚举内；离线包与内容源一致且含规范食材词表与筛选词表；发现接口按配方取 matched/差集 missing、排序（无筛选时只按用时和 ID）、时间上限、难度与餐次筛选、零结果、参数校验与路由优先级；采购清单旧口径双选 3/2/1 与 `selections` 按份数缩放、重复 ID 份数相加、缩放后同名同单位合并、份数边界与两种口径冲突；私有采购：公共+私有同名食材合并、私有重复 ID 份数相加、缺 Bearer 401、待确认/无份数/缺单位 400、他人私有 ID 404、私有份数 0 与 13 边界 400；导入接口的路由与 405、入参缺失或类型错误、非 http(s)/带凭据/相对地址/本机/内网地址一律抓取前 400、`/recipes/imports` 不被当成导入路由、草稿字段与详情对齐，并对带夹具的导入样例复算（35–41、44，不联网）；账号与私有接口：两个临时账号注册、重复注册 409、登录/错误口令、`/auth/me` 的三种令牌状态、私有菜谱的增删改查、跨账号读改删取图一律 404、照片伪装成 PNG 400、超过 5 MiB 413、上传带 GPS 的 PNG 后取回字节里已无 `GPSLatitude`、删照片与删条目、登出后旧令牌立即 401；来源 url/site/title/via 往返、60 步上界内容可保存（POST 与 PATCH 各一次）、超 128 KiB 返回 413；未知 ID 详情 404；详情路径方法 405。
账号生命周期自测还覆盖恢复码哈希持久化、换码作废旧集合、格式归一、单码消费、所有会话撤销、IP/用户名固定窗口，以及级联删除和邀请码使用历史保留。
