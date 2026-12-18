# V41-WEB-02 Web 候选验收（部分完成）

状态：**部分完成；Web 试用准入仍未关闭。** 受检源码对应已推送基线 `ebdece60a42bf8898b679efbe20715c6373936e0`，本轮未修改 `web/` 产品源码。实际离线公共流程从 15 道菜加载、采购、刷新持久化、烹饪中断恢复到完成并统计 1 餐已取得浏览器证据；隔离真实 Backend 的账号、菜谱与照片请求也部分通过。浏览器认证来源返回未验，测试脚本的尾部 guard 报错，且确认一个 P2 离线状态提示不可见。

## 候选与环境

- Git HEAD：`ebdece60a42bf8898b679efbe20715c6373936e0`。Web tracked 输入对象：`web/src` `cb6eb253f40a2be98787548a33dfb0875981d297`；`web/tests` `55dce65e5a48c5c03fdfe115fd1378e42ccdfed0`；`web/package.json` `79a4e43e5eb796a7a02dc7fd48b65872fcdae471`；`web/package-lock.json` `1e5be448283def82ab471d1368a2bf9d593bd108`；`web/index.html` `6c1ad797436893af861f84e6d55440dfefb2add5`。本轮工作区 `web/` 无变更。
- 浏览器：Chromium `159.0.8154.6`，Node `24.15.0`；静态文件通过临时本机端口运行，真实 Backend 验收服务监听 `127.0.0.1:30182`、使用独立临时目录并关闭 Catalog 同步；全程只用虚构账号和内容，没有连接生产服务或 `backend/data/private`。
- 本轮生产构建日志 `v41-web-evidence-2026-12-17/build.log` 记录 `tsc --noEmit && vite build --base=./` 与 Vite 7.3.8，构建成功，18 modules transformed。受检 `web/dist/` 资源 SHA-256：

| 资源 | SHA-256 |
|---|---|
| `index.html` | `E548C9CE9FA5754A306303DDFAB39E7F7899656D981036693A23BE48944B02C3` |
| `assets/index-KTg9uets.js` | `C0BB4666931FE7B93A6781DD44B6E2BF736DBAD33A175094C40A2523C8FDEB7D` |
| `assets/index-C7n3LuZ8.css` | `BC8EEE0D759C91F6334A3837A1F4FB23679B87631847E38CF20C2181586951A9` |
| `assets/recipes.offline-sf36xZO2.js` | `DEFBCCAB1E72A407116054F71A95D0088EB8FA66C5C230803C763C9DBE4D8469` |

历史 `npm test` 30/30 和本机 TypeScript/build 结果仅按 `qa/v41-web-2026-12-14.md` 与本轮 `build.log` 的各自范围引用。已有隔离浏览器 F/G 回归 10 场景在本轮日志中全部通过（照片取消、暂存/放弃、上传失败重试、移除暂存、导入两阶段、会话到期与账号隔离、360/390/420 和深色无横向溢出、取消登录不污染设置来源）；其余到期错误为预期注入。它们不能替代此次真实后端流程或公共烹饪流程。

## 已验证场景

| 场景 | 结果与边界 | 证据 |
|---|---|---|
| 隔离真实 Backend 注册与菜谱 | 虚构注册返回 201；`POST /my/recipes` 返回 201；页面刷新/重开后读取到菜谱元数据、晚餐餐次、份量换算食材和步骤分节。照片上传/读取、替换请求分别观察到成功响应。Backend 登出返回成功并清除了浏览器会话。 | `backend-6Qe4yo/requests.json`、`run.log`、`register-390-light.png`、`reopened-recipe-390-light.png`、`photo-added-390-light.png`、`logout-390-light.png`。删除照片的端点 UI 等待条件不符合实际客户端流程；另有 fixture/操作记录，未据此宣称端到端移除通过。 |
| 无 Backend 时的离线公共主链路 | 真实浏览器实际加载页面随附的 15 道离线菜。选择两道菜后生成 7 行合并清单；一个已买项在刷新后保留。开始烹饪、关闭/重开同源后恢复到整餐第 2/7 步；完成页刷新仍保留待记餐状态；确认晚餐后返回、刷新统计，结果恰为 1 餐。隔离服务只收到预期的目录清单连接失败。 | `offline-dQkitS/run.log`、`metrics.json`，`offline-final9.log`；截图含 `offline-fallback-1280-light.png`、`shopping-1280-light.png`、`cook-resumed-1280-dark.png`、`cook-complete-1280-dark.png`、`stats-one-meal-1280-dark.png`。 |
| 采购/统计浅深布局 | 360、390、420px 的采购与统计页浅色/深色截图已产出；视口文档宽度与视口一致，指标中无溢出节点。当前截图为测试流程末尾的统计状态，不等于所有页面和交互完成完整响应式验收。 | `offline-dQkitS/metrics.json` 与对应 `shopping-grid-*`、`stats-grid-*` PNG。 |

## 已确认 P2 缺陷

当在线目录请求失败、应用成功回退离线束包时，15 道菜仍正常显示且可操作，但“在线菜谱暂不可用，当前显示随页面提供的离线版本。”提示被写入 `#recipes-status`。浏览器记录它自身 `hidden=false`，但其父级 `#private-recipes-panel` 是隐藏状态、`#public-recipes-panel` 可见，因此用户在当前公共菜谱页看不到回退告知。这是可绕行的信息反馈 P2，不是离线菜单不可用。代码位置：`web/src/main.ts` 的 `ensureCatalog()` 回退分支、`web/index.html` 的 `#recipes-status`（当前嵌在 private panel 内）。由 Web owner 调整提示的可见承载位置，并以“在线目录不可用、离线 bundle 加载成功”原场景定向复测；在复测通过前不要关闭此 P2。复现数据在 `offline-dQkitS/run.log` 和 `metrics.json`。

## 未通过或未验证

- 完整自动化脚本并非全绿。`offline-final9.log` 中主流程上述断言已通过后，request guard 在检查跨文档 `localStorage` 时触发浏览器 SecurityError；这是测试框架尾部错误，不推翻之前逐项主流程通过，也不能将整条脚本记全绿。此前详情定位器等待超时及一次临时脚本重复声明 `waitDetail` 是自动化问题，不作为产品缺陷结论。
- 设置页登录来源返回未验。隔离真实服务下注册和个人菜谱入口曾成功，后续从设置流程发起重新登录时自动化在设置页/`#auth-enter` 可见性等待超时，没有确认登录后回到“我的菜谱”或取消后回到设置根页；不推断为产品错误或通过。
- 通知实际送达、浏览器原生文件选择/分享、移动真机手感和读屏设备环境未验证。已查看的有限 360/390/420 视图不等于全页/键盘/焦点矩阵通过。
- 不涉及 Backend/API/共享迁移契约改动；未发现本轮新的服务端缺陷证据。

## 清理与后续

隔离服务 `30182` 的运行脚本在每轮退出时会关闭浏览器、静态服务和后端；最终共享主机检查未发现 30182 listener。浏览器 worker 的最终 task 因模型响应流错误结束，未返回完整 worker_done；本地 curated evidence 已由中控从临时目录整理到 `qa/v41-web-evidence-2026-12-17/`。目录含 28 张 PNG 截图及 metrics、脱敏日志、错误摘要和 `manifest.json`（列出归档文件大小/SHA-256；manifest 自身不计入文件数）。未将临时目录的私有数据、账号/会话文件、Backend requests 原始 JSON 或照片上传缓存复制进仓库。服务/浏览器关闭事实在运行日志中分别记录（`CLOSED browser`、`STOPPED backend`、`CLOSED static`）；临时运行目录仍留在系统 Temp，作为临时工具输入保留。

后续由唯一 Web owner 修复并定向复测离线回退提示 P2；另以可靠的同源浏览器检查器补测登录来源返回。只有在该 P2 关闭、未验项按本轮试用范围作出接受/补验决定、候选输入与构建哈希重新绑定后，才重新评估 Web 准入。该报告是部分验收，不代表一周参与者试用或线上服务验收。
