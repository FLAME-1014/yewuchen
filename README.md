# 贪狼化忌

一款面向个人的生活记录应用，包含 HarmonyOS、Android 和 Web 三端。从饮水、睡眠、运动记录，到生活计划、习惯打卡、心情短记与周月回顾，也支持选菜、采购和完成一餐。

主导航采用「今日 / 食谱 / 采购 / 统计」四页结构。登录可选，日常记录保存在本机，账号用于保存个人菜谱与照片。

## 功能

| 方向 | 已接入的功能 |
| --- | --- |
| 健康记录 | 饮水快记、睡眠与运动记录、每日目标、按日期补录和编辑、删除与撤销、自然周汇总 |
| 生活计划 | 单次待办、每日或指定星期重复事项、自定义习惯、完成与跳过、单次改期、周月历 |
| 状态与复盘 | 心情、精力、简短笔记、周月回顾和日期明细 |
| 日常提醒 | 喝水、活动和睡前提醒，自选时间与重复日，启停、稍后 10 分钟、进入记录 |
| 食谱与做菜 | 内置 15 道离线菜谱，按已有食材、用时、难度和餐次筛选，收藏、查看步骤、续做与完成记餐 |
| 采购 | 按份数合并公共与个人菜谱的食材，同名同单位合计，勾选已买并保存进度 |
| 个人菜谱 | 链接导入为可编辑草稿，确认保存、增删改查、照片管理和分享 |
| 资料管理 | 本机完整备份、恢复预览与确认、按类别导出和接收跨端迁移文件 |
| 账号 | 注册、登录、退出、服务地址设置、可配置的邀请码注册和登录注册限流 |

功能表表示源码已有页面与处理流程。当前版本仍在开发，最新改动的构建、通知送达、系统健康授权、恢复往返和真机体验需按对应版本验证。详细进度见[产品功能地图与生活功能开发计划](产品功能地图与生活功能开发计划.md)。

### 平台能力

| 能力 | HarmonyOS | Android | Web |
| --- | --- | --- | --- |
| 本机提醒 | 系统提醒与页内处理，需设备支持和授权 | 本机通知与页内处理，需通知授权，可能受省电策略影响 | 页面打开时处理提醒，可选浏览器通知 |
| 系统健康读取 | Health Service 只读睡眠与运动，需应用资质、配置及用户授权 | Android 14 及以上且 U 扩展版本至少为 7、系统服务可用时，通过 Health Connect 只读睡眠与运动 | 通过兼容文件导入 |
| 分类迁移 | 读写共用 `life-v1` 文件 | 读写共用 `life-v1` 文件 | 读写共用 `life-v1` 文件 |

系统健康数据先预览、去重并处理冲突，确认后才写入本机。设备运动导入会保留手工运动记录。跨夜睡眠按起床日归档，周回顾从周一开始。

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| [`app/`](app/) | HarmonyOS DevEco Studio 工程，ArkTS / ArkUI |
| [`android/`](android/) | Android Studio 工程，Kotlin / Jetpack Compose |
| [`web/`](web/) | TypeScript / Vite Web 客户端 |
| [`backend/`](backend/) | Node.js 服务、接口契约、请求响应样例、菜谱数据与管理脚本 |
| [`shared/transfer/`](shared/transfer/) | 三端生活资料迁移的 JSON Schema 与样例 |
| [`design/`](design/) | 设计规范、页面源稿、图标与资源 |
| [`qa/`](qa/) | 验收清单、已有证据和验证报告，需核对各报告对应版本 |
| [`prototype/`](prototype/) | 早期可点击原型 |

## 本地开发

以下命令供开发者自行运行。各子项目从自己的目录启动。

### 后端

需要 Node.js 18 或更高版本，仅使用 Node.js 标准库，无需安装第三方依赖。从仓库根目录运行

```sh
node backend/server.cjs
```

默认地址为 `http://127.0.0.1:3001`。手机与电脑在同一局域网联调时，可在 PowerShell 中运行

```powershell
cd backend
npm run start:lan
```

然后将客户端「设置 → 数据与同步」中的服务地址设为后端电脑的局域网地址与端口。Android 模拟器通常通过 `http://10.0.2.2:3001` 访问宿主机。监听地址、端口、临时 HTTPS 隧道和后端验证命令见[后端说明](backend/README.md)。

### Web

需要符合 `web/package.json` 要求的 Node.js 版本，支持 `20.19.x` 或 `22.12.0` 及以上版本。

```sh
cd web
npm install
npm run dev
```

访问终端输出的开发地址。默认按页面所在主机连接 `3001` 端口的后端，也可在设置中修改，或参考 [`web/.env.example`](web/.env.example) 配置 `VITE_API_BASE_URL`。

```sh
npx tsc --noEmit -p tsconfig.json
npm run build
npm run preview
```

第一条只做 TypeScript 静态检查，后两条生成并预览 Web 产物。公共菜谱和本机记录可离线使用，个人菜谱、照片与链接导入需要连接账号服务。

### Android

使用 Android Studio 打开 `android/`。工程使用 JDK 17、Android SDK 35、Kotlin 2.1.10 和 Jetpack Compose，最低支持 Android 6.0（API 23）。在本机配置 SDK 路径并同步 Gradle 后，由 Android Studio 构建和运行。

Windows 命令行构建入口为

```powershell
cd android
.\gradlew.bat assembleDebug
```

系统健康读取需要满足上表中的设备条件，其余设备可使用兼容文件导入。

### HarmonyOS

使用 DevEco Studio 打开 `app/`，入口为 `entry/src/main/ets/pages/Main.ets`。当前开发 SDK 配置以目标版本 `26.0.0`、兼容版本 `6.1.1(24)` 为基准。

`app/build-profile.json5` 包含本机 SDK 与签名配置，已从 Git 排除。首次导入需在 DevEco Studio 中配置产品、SDK 和自己的调试签名，再构建、安装到设备。系统健康读取还需完成对应的应用资质与授权配置。

## 账号、邀请码与接口

内置菜谱和本机生活记录支持游客使用。注册页提供邀请码输入，后端在设置 `MEAL_INVITE_REQUIRED=1` 或存在配置的邀请码时启用邀请制。管理员可在 `backend/` 目录管理邀请码

```sh
npm run invite:status
npm run invite:new
npm run invite:list
```

脚本生成的邀请码一次性使用。注册限制为每 IP 每小时 20 次，登录限制为每 IP 与用户名组合每 10 分钟 10 次，超限返回 `429` 和 `Retry-After`。会话有效期为 30 天。

账号、菜谱、导入和采购接口的字段及错误码，以[接口契约](backend/CONTRACT.md)和[请求响应样例](backend/samples/index.json)为准。

## 数据保存与迁移

| 数据 | 保存位置 |
| --- | --- |
| 健康记录、目标、计划、习惯、心情与短记 | 当前设备或浏览器本机存储 |
| 收藏、餐次、采购与做菜进度、提醒规则 | 各端本机存储，按本端备份格式导出 |
| 账号、会话、个人菜谱与照片 | 配置的后端服务，默认使用 `backend/data/private/`，可通过 `MEAL_DATA_DIR` 指定目录 |

`backend/data/private/` 和 Android/HarmonyOS 的签名与 SDK 配置都不会随 Git 克隆。换电脑时，若要继续使用原账号和个人菜谱，需在旧电脑关闭服务后单独、安全地备份并迁移后端私有数据目录；客户端本机生活记录应使用应用内完整备份或 `life-v1` 迁移文件带走。新电脑上的 SDK、签名和本地服务地址需要按本机环境重新设置。

本机完整备份用于相应客户端恢复。恢复前展示文件、本机资料和逐类恢复结果，需主动勾选不可撤销确认，并提供先导出当前资料的入口。

三端之间使用 `life-v1` JSON 文件迁移，可选择目标、健康记录、单次计划、重复计划与习惯及其完成情况、每日状态短记。接收前校验并预览重复和冲突，同 ID 不同内容保留本机，目标覆盖需单独确认。格式见[字段定义](shared/transfer/life-v1.schema.json)和[完整样例](shared/transfer/life-v1.example.json)。

迁移文件排除口令、账号令牌、服务地址和系统权限。提醒规则、系统排程及烹饪中间状态由各端完整备份管理。清理浏览器站点数据会移除 Web 本机记录，请先导出需要保留的资料。

## 设计与开发资料

- [产品功能地图与生活功能开发计划](产品功能地图与生活功能开发计划.md)记录三端能力、实施批次和待验证事项。
- [UI 设计研发与评审规范](design/UI设计研发与评审规范.md)记录视觉基线、组件、状态和交互约定。
- [V3.2 四页设计](design/v3-mock/tabs-v3-2.html)、[V3.5 设置设计](design/v3-settings/settings-v3-5.html)、[账号设计](design/v3-settings/linear/account-v2.html)和[欢迎页设计](design/v3-settings/welcome-v3-2.html)记录最新的评审稿。
- [长线开发计划](长线开发计划.md)保留前期里程碑与历史交付记录。
- [验收资料](qa/README.md)包含购物清单场景、操作步骤及已有证据。

项目协作与验证分工见 [`AGENTS.md`](AGENTS.md)。源码交付与静态检查分别记录，构建、服务运行、测试和真机验证由项目负责人执行。

## 换机接续

1. 在旧电脑先停止后端服务，再单独备份 `backend/data/private/`。该目录保存账号、会话、邀请码、个人菜谱和照片，已在 Git 中排除，不能通过克隆恢复。
2. 在各客户端导出需要保留的本机完整备份，并使用 `life-v1` 迁移文件带走目标、健康记录、计划、习惯和状态短记。
3. 在新电脑安装 Git、GitHub CLI、Orca、开发工具和运行时，登录相同账号，从 `https://github.com/FLAME-1014/yewuchen.git` 重新克隆 `main`。仓库内的 `AGENTS.md`、本说明、[产品功能地图与生活功能开发计划](产品功能地图与生活功能开发计划.md)和[设计规范](design/UI设计研发与评审规范.md)用于恢复工作上下文。
4. 在 Orca 中将新克隆目录添加为项目。旧机器的 Orca 项目 ID、Run ID、worktree ID、会话记录和绝对路径均属于本机状态，不能作为跨机恢复依据。
5. 按本机环境重新配置 `app/build-profile.json5`、Android 与 HarmonyOS SDK 路径、后端服务地址和必要的环境变量。签名、证书口令和私有数据不要提交到 Git。

仓库中的 `design/` 是正式交付的一部分。页面源稿、预览图、设计系统、图标、参考图和评审说明应随功能一起提交，便于新电脑直接恢复视觉基线。`.impeccable/` 等工具运行缓存不纳入版本控制。
