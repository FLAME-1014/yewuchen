# V4.1 账号与资料迁移：试用前决策（2026-12-17）

依据当前工作区源码、根 README、`backend/CONTRACT.md`、V4.1 推进计划及对应 QA 报告。下列“已有”指源码/契约实现；不等同于生产服务或真实账号已验收。当前产品决定与账号生命周期实现以本文 2026-12-19 条目为准。

## 当前能力与明确缺口

| 能力 | 当前状态与边界 | 依据 |
| --- | --- | --- |
| 注册、登录、登出、当前账号 | 已有用户名/密码注册登录；邀请码可由后端配置为必填。会话 30 天；登出只撤销当前令牌；`/auth/me` 查询账号 ID、用户名、创建时间。 | [契约](../backend/CONTRACT.md)、[认证实现](../backend/lib/auth.cjs)、[鸿蒙账号页](../app/entry/src/main/ets/pages/Account.ets)、[Android 账号仓库](../android/app/src/main/java/com/yirenshi/meals/AccountRepository.kt)、[Web API](../web/src/api.ts) |
| 个人菜谱、照片 | 已有账号隔离的菜谱增删改查、导入草稿后确认保存，以及照片上传/查看/替换/删除。最多 500 道；照片限 5 MiB，去除受支持图片元数据。导入草稿本身不落库。 | [契约：私有菜谱与照片](../backend/CONTRACT.md)、[推进计划 F/G](../design/v4/推进计划.md) |
| 忘记/重置密码 | 已实现一次性恢复码找回；没有邮箱/手机号渠道，也不允许仅凭用户名重置。登录后重新验证当前密码可生成 8 个 128 位恢复码；明文只显示一次，服务端只存哈希。找回消耗一个码并撤销账号全部会话。 | `POST /auth/recovery-codes`、`POST /auth/password/recover`；格式为 32 位大写十六进制、8 组 × 4 位。见[契约](../backend/CONTRACT.md)和本轮定向回归。 |
| 已登录后的修改密码 | 已实现：当前会话再次验证现有口令后可设 8–128 位新口令；不代表忘记密码恢复。服务端更新 scrypt 盐/哈希、保留当前会话及原过期时间并撤销同账号其他有效会话；错误当前口令回 403。 | `/auth/password/change`；Backend 自测 247 项、Android JVM 45 项、Web Node 43 项、HarmonyOS Node 6 项通过；Android 与 HarmonyOS 本机包构建通过，Web TypeScript/生产构建通过。未做线上服务或设备验收。 |
| 退出其他会话 | 已实现：重新验证当前口令，保留发起请求的 bearer，仅返回撤销数量。客户端显示“退出其他会话”，不显示设备身份、设备列表或会话清单。 | `/auth/sessions/revoke-others`；与改密共享后端双 key 限流；各端针对性回归通过。服务端不识别设备，也不提供逐台撤销。 |
| 删除账号及其资料 | 已实现在线删除：重新验证当前密码并精确输入用户名，成功后删除账号、全部会话、账号私有菜谱及其引用照片；邀请码保留 `usedAt`、解除 `usedBy`。客户端本机生活记录不受影响。 | `DELETE /auth/account`；线上成功响应为空 `204`。运行方备份最多保留 30 天，恢复前必须排除删除账号。见[契约](../backend/CONTRACT.md)。 |
| 多设备/会话管理 | **部分支持**：可保留当前会话并撤销所有其他有效会话；仍无查看会话/设备、识别设备或指定会话撤销能力。 | [认证实现](../backend/lib/auth.cjs)、[契约](../backend/CONTRACT.md) |
| 账号资料维护 | **缺失**：无用户名变更或账号资料编辑接口；`/auth/me` 仅查询公开账号字段。 | [契约](../backend/CONTRACT.md)、[路由表](../backend/server.cjs) |

会话在客户端的保存方式也不同：Android 使用加密且排除系统备份的令牌文件；Web 使用标签页级 `sessionStorage`；HarmonyOS 当前仓库令牌在 `AccountRepository` 内存状态中。更换服务地址不会沿用旧服务会话。依据：[Android `SessionSecurity`](../android/app/src/main/java/com/yirenshi/meals/SessionSecurity.kt)、[Web `session.ts`](../web/src/session.ts)、[HarmonyOS `AccountRepository`](../app/entry/src/main/ets/data/AccountRepository.ets)。

账号只服务于个人菜谱和照片。健康、计划、状态短记等生活资料留在设备/浏览器本机，不上传账号服务；服务端私有资料位于配置的数据目录，默认 `backend/data/private/`。账号删除只处理服务端账号资料，不承诺清理用户客户端本机数据。依据：[README 数据边界](../README.md)、[后端存储实现](../backend/lib/store.cjs)。

## 完整备份与 `life-v1` 的类别边界

**完整备份不是跨端账号迁移。** 各端快照都是不同格式，类别也不完全相同：

| 端与格式 | 完整备份源码包含的本机类别 |
| --- | --- |
| HarmonyOS Journal v3 | 健康记录/目标、餐食与当前选菜/采购/烹饪进度、收藏、单次及重复计划/打卡、每日状态、本机菜谱/做菜记录、提醒规则。恢复会重置提醒排程及处理状态。 |
| Android v3/v4 | 健康记录/目标、`LifeData` 中的收藏、采购选择/清单、烹饪快照/餐食、单次与重复计划/打卡、每日状态；v4 另带提醒规则，恢复后提醒须重新启用。 |
| Web local-backup v4 | 健康记录/目标、主题与欢迎状态、收藏 ID、餐食、本机生活资料（计划/习惯/状态/提醒）和采购状态。若采购含私有菜谱选择，清空采购行与已购键并标记待重算。 |

依据：[HarmonyOS Journal/恢复](../app/entry/src/main/ets/model/Journal.ets)、[Android 备份模型](../android/app/src/main/java/com/yirenshi/meals/HealthStorage.kt) 与 [LifeData](../android/app/src/main/java/com/yirenshi/meals/LifeData.kt)、[Web 备份模型](../web/src/local-data.ts)。

完整备份不包含账号口令、令牌、服务端账号库，也不导出账号下完整的个人菜谱库或服务端原始照片。端内快照仍可能包含菜谱 ID、菜名、步骤或采购快照等本机引用/状态；不能把“没有同步整个菜谱库”误读为备份完全不含菜谱相关文字。Android 登录令牌明确保存在备份排除目录。换电脑要继续使用同一账号及个人菜谱，README 所述做法是由服务维护者另行备份/迁移私有数据目录；不能从客户端备份或 `life-v1` 恢复账号与照片。

三端共用的 `life-v1` 只迁移可选的五类：**每日目标、健康记录、单次计划、重复计划/习惯及其完成/跳过记录、每日状态（心情/精力/短记）**。它不包含提醒、收藏、餐食/采购/烹饪进度、菜谱正文/照片、账号/令牌/服务地址。目标覆盖需单独确认；重复系列与发生记录成对迁移；接收时预览去重和冲突并保留冲突的本机记录。依据：[Schema](../shared/transfer/life-v1.schema.json)、[HarmonyOS](../app/entry/src/main/ets/data/LifeTransfer.ets)、[Android](../android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt)、[Web](../web/src/life-transfer.ts)。

| 端 | 当前实现/证据 | 尚不能据此宣称 |
| --- | --- | --- |
| HarmonyOS | Journal v3 完整本机备份与 `life-v1` 类别导入/导出有源码；推进计划记录 2026-12-13 HAP 构建成功、Hypium 18/18。 | `qa/v41-harmony-2026-12-14.md` 记录无兼容在线设备；没有本次源码对应的真机、真实账号/服务或备份文件往返结论。 |
| Android | 当前源码有本机备份/恢复预览和五类 `life-v1`。`qa/v41-android-visual-runtime-2026-12-14.md` 记录隔离 AVD 对完整恢复预览和迁移冲突流程的 UI 检查；同报告 F/G 使用 loopback 契约夹具完成注册、登录、退出重登和私有菜谱/照片主流程。AND-05 最终包 SHA `c5263ec…f14b`，完整离线构建、24 项 JVM 断言和迁移过期预览拦截/刷新/取消及长文件名场景通过。 | 这些是虚构资料和隔离夹具，不是线上账号联调；真实文件导出落盘未完成。Android AND-06 尚待实施、07 尚待同包集成验收，用户试用候选仍需继续冻结和设备冒烟。 |
| Web | 本机备份与 `life-v1` 在源码中；`qa/v41-web-2026-12-14.md` 记录备份/迁移相关单测 30/30、TS 检查和生产构建通过；推进计划记录隔离 Chromium 私有流程 10 组通过，覆盖注册来源返回、401/过期与照片草稿。 | 浏览器使用截获接口，不访问真实账号/后端；真实服务和浏览器文件选择/分享尚未验收。 |

## 小范围运行约定

用户已选择仅自己和少量受邀用户使用，由用户自行运行服务。建议首批控制在 10 名以内，通过一次性邀请码注册；该数量是运营范围，不是后端强制限制。开发服务默认仅监听本机，不等于公网部署。远程试用前应由运行方提供受控服务地址并配置 HTTPS；本轮没有部署服务。

多设备身份识别/逐台管理、生活记录云同步、账号内容导入 `life-v1` 和自动迁移私有照片仍不在范围内。

## 2026-12-18 服务端责任核对（历史状态）

按当前 `backend/lib/auth.cjs`、`private-recipes.cjs`、`photos.cjs`、`store.cjs` 与 `invites.cjs` 复核，默认 `backend/data/private/`（可由 `MEAL_DATA_DIR` 改址）保存：

- `users.json`：用户 ID、用户名、小写唯一键、scrypt 盐与密码哈希、创建时间；不保存明文密码，也没有邮箱/手机号或验证凭据。
- `sessions.json`：令牌 SHA-256、用户 ID、创建/过期时间；原始 Bearer 只在客户端会话中。当前每次登录新建独立 30 天会话，退出只删除当前令牌。
- `my-recipes/<userId>.json`：每账号独立菜谱文档，照片元数据引用随机照片名。
- `photos/<random>.<ext>`：跨账号共用目录中的随机文件名；菜谱/照片删除入口会根据其引用删除关联文件。
- `invite-codes.json`：文件邀请码会记录 `usedBy` 用户 ID 和使用时间；环境变量邀请码不落在该文件中。

该段保留 2026-12-18 决策前的责任核对结论。用户于 2026-12-19 决定恢复码、账号删除与备份保留方案，当前规则及实现范围见下一节。

## 2026-12-19 用户决定与账号生命周期实现

用户选择：**A 用户范围（自己与少量受邀用户）、A 运行方（用户自行运行）、B 密码找回（一次性恢复码）、A 账号删除（在线数据即时删除）、A 备份（手动加密且最多保留 30 天）**。该方案面向小范围邀请试用，不意味着服务已具备公网生产部署能力。

- 恢复码生成要求有效当前会话和当前密码，返回 8 个独立 128 位随机码，显示为 32 位大写十六进制字符、8 组 × 4 位。客户端只在本次成功响应展示明文；服务端 `users.json` 仅保存 SHA-256 哈希。重新生成会使旧集合全部失效。
- 忘记密码时提交用户名、恢复码和新密码；用户名不区分大小写，恢复码忽略大小写、空格和连字符。成功只消耗一个恢复码，设置新 scrypt 盐/哈希、撤销该账号全部会话，且不自动登录。未知用户、无效码与已用码使用相同 401。没有仅凭用户名的重置，也没有邮箱/短信服务。
- 删除账号要求当前 bearer、正确当前密码与完全匹配（区分大小写）的用户名，并由客户端再做一次显式确认。成功仅在在线清理完成后回 204 空响应；删除用户、全部会话、账号菜谱文档和其引用照片。文件邀请码保留一次性使用时间并将 `usedBy` 解除关联。
- 饮水、健康、生活计划、习惯、心情、短记、餐次、提醒和其他客户端本机资料不属于后端账号数据，不会因账号删除而删除。客户端删除成功只清理账号会话与内存中的账号私有资料。
- 服务端不自动备份。运行方对备份文件手动加密，最长保留 30 天；在线删除立即生效，但仍在保留期内的备份可能含删除前资料。运行方需维护独立的删除记录；恢复较早备份时，先排除已删除账号、会话、菜谱和照片，并保留删除后的邀请码 `usedBy` 状态，避免账号复活。代码尚未自动实现备份、删除台账或备份恢复过滤，生产恢复流程未验证。

实现证据：Backend `node selftest.cjs` 263 项通过；HarmonyOS `app/scripts/account-security-regression.test.cjs` 13 项通过并构建 signed HAP；Android `AccountLifecycleCheck` 56 项、原 `AccountSecurityCheck` 45 项通过，owner 报告 Kotlin 主码/测试码编译通过，debug APK 构建在此前实现批次通过；Web `npm test` 54 项通过、`npm run build` 成功。集成者另一次 Gradle 依赖解析尝试未取得 Kotlin serialization 2.1.10 插件，但未影响 owner 针对性检查。真实设备、真实账号服务、手动加密备份和生产恢复流程仍未验。
