# V41-WEB-02 离线回退提示 P2 修复

状态：**已修复并定向复测通过；本报告只覆盖该 P2 及其直接影响面。** 在线目录请求失败、离线 bundle 成功加载 15 道菜时，回退说明现在显示在当前可见的公共菜谱区域内，列表筛选、详情与收藏仍可操作，1280/420/390/360 浅深色无横向溢出；`#recipes-status` 恢复为只承载本机私有菜谱、采购与生活数据说明的原语义。

## 缺陷与修复范围

已确认 P2（见 `qa/v41-web-acceptance-followup-2026-12-17.md` 第 30 行）：`ensureCatalog()` 把“在线菜谱暂不可用，当前显示随页面提供的离线版本。”写入 `#recipes-status`，而该节点嵌在隐藏的 `#private-recipes-panel` 内，用户停留在可见的 `#public-recipes-panel` 时看不到回退告知。提示文案本身正确，离线菜单也可用，故属可绕行的信息反馈缺陷。

修复方式是把回退说明的承载位置移到公共菜谱视图，而不是删掉提示或改变文案：

| 文件 | 改动 |
|---|---|
| `web/index.html` | 在 `#public-recipes-panel` 内、筛选器之前新增 `<p class="banner banner-info catalog-notice" id="catalog-status" role="status" aria-live="polite" hidden>`；`#recipes-status` 保持在 `#private-recipes-panel` 原位不动。 |
| `web/src/main.ts` | 新增 `renderCatalogNotice()`，在 `ensureCatalog()` 完成时与 `loadRecipeData()` 中渲染 `#catalog-status`；删除 `loadRecipeData()` 里把 `catalogLoadError` 写入 `#recipes-status` 的那一行。 |
| `web/src/catalog-notice.ts`（新增） | `catalogNoticeState(error, recipeCount)` 纯函数，给出 `{ text, hidden, tone }`：有回退但有菜谱时 `info`，在线与离线都失败（0 道）时 `error`。 |
| `web/src/v41.css` | `.catalog-notice` 对齐公共菜谱 780px 栏宽、10px 圆角、`overflow-wrap: anywhere`；`.banner-error` 变体用于完全失败态。 |

保留的原语义：`#recipes-status` 仍承载私有菜谱读取/保存、账号切换、采购与导入草稿等本机数据说明（`loadPrivateRecipes()`、编辑器与导入路径均未改动）；回退文案逐字未变。今日页 `#today-feature-description` 的“同步目录暂不可用，当前使用随页面提供的离线菜谱。”分支也未改动。

## 候选输入与构建哈希

工作区 `HEAD` 仍为 `ebdece60a42bf8898b679efbe20715c6373936e0`，本轮未 commit/push。修改后的 Web 输入 git 对象（`git ls-tree` 于临时索引上写入当前工作区内容后读取）：

| 输入 | git 对象 |
|---|---|
| `web/src` | `eee8dbbb9390267f8a350313aec3289768bc421c`（tree，修改前 `cb6eb253f40a2be98787548a33dfb0875981d297`） |
| `web/tests` | `53ec961b44336fceaaf76f1ebea7640465ed55b6`（tree，修改前 `55dce65e5a48c5c03fdfe115fd1378e42ccdfed0`） |
| `web/index.html` | `ac2e722ca795b27cec3cc81d260895c999f5c624`（blob，修改前 `6c1ad797436893af861f84e6d55440dfefb2add5`） |
| `web/package.json` | `79a4e43e5eb796a7a02dc7fd48b65872fcdae471`（未变） |
| `web/package-lock.json` | `1e5be448283def82ab471d1368a2bf9d593bd108`（未变） |

源变化后重新构建的 `web/dist/`（Vite 7.3.8，`tsc --noEmit && vite build --base=./`，19 modules transformed）SHA-256：

| 资源 | SHA-256 | 对比上一轮候选 |
|---|---|---|
| `index.html` | `667AEDC3F6C83C18B346A18F55C91DF6FD903041DC77F5CBC428F5CE376DADBE` | 变化（原 `E548C9CE…`） |
| `assets/index-DFvn6T8x.js` | `95454512138BCCC6B3E9793CFA1B8131989F6CD962C35205B8716361B4CB2D03` | 变化（原 `index-KTg9uets.js` / `C0BB4666…`） |
| `assets/index-Bowoaenl.css` | `CA51C9D0F5DE9767F8AB8DA2B886D059D23D320C9ACB4E025383FA6343871D46` | 变化（原 `index-C7n3LuZ8.css` / `BC8EEE0D…`） |
| `assets/recipes.offline-sf36xZO2.js` | `DEFBCCAB1E72A407116054F71A95D0088EB8FA66C5C230803C763C9DBE4D8469` | 未变 |

两次独立 `npm run build` 产出上述同一组哈希，可作为当前候选依据。`web/dist/` 在 `.gitignore` 中，不作为提交内容。

## 命令与结果

环境：Windows 本机，Node `24.15.0`，npm `11.12.1`，Chromium `159.0.8154.6`（Playwright，headless）。日志在 `qa/v41-web-fallback-evidence-2026-12-18/`。

| 命令 | 结果 |
|---|---|
| `cd web && npm test`（`tsx --test`） | **35/35 通过**，0 失败。含本轮新增 5 项，原 30 项未回归。日志 `test.log`。 |
| `cd web && npm run build` | **成功**，`tsc --noEmit` 无错，`19 modules transformed`，Vite 7.3.8。日志 `build.log`。 |
| `node <temp>/fallback.mjs`（真实浏览器定向复测） | **全部通过**，9 张截图，无 page error。日志 `run.log`、`metrics.json`、`requests.json`。 |

### 新增自动化回归（`web/tests/catalog-notice.test.ts`，随 `npm test` 运行）

1. 离线回退态：`catalogNoticeState(回退文案, 15)` 返回可见、`info`、文案逐字等于“在线菜谱暂不可用，当前显示随页面提供的离线版本。”。
2. 在线与离线都失败：0 道时返回可见、`error`。
3. 在线目录成功：返回 `hidden: true`、空文案，不会误报回退。
4. 结构断言：`#catalog-status` 在 `#public-recipes-panel` 内、不在 `#private-recipes-panel` 内，带 `role="status"`、`aria-live="polite"`、初始 `hidden`；`#recipes-status` 仍在私有面板内。
5. 源码断言：`web/src/main.ts` 中任何含 `#recipes-status` 的行都不得出现 `catalogLoadError`；`renderCatalogNotice()` 与 `#catalog-status` 必须存在。

### 真实浏览器定向复测（单一视口主场景，未重跑整套脆弱 flows）

夹具：`dist/` 经临时本机静态端口提供，浏览器预置 `yirenshi.web.api-base-url` 指向未监听端口 `127.0.0.1:30199`，因此 `/catalog/manifest` 真实连接被拒，页面回退到随包离线 bundle。全程只用虚构数据，未连接生产服务或 `backend/data/private`。

阶段 A（在线目录失败 + 离线 15 菜成功）：

- 15 张 `#public-recipes .public-recipe-card` 出现，`#public-recipe-count` 为“15 道”；`/catalog/manifest` 记录 `net::ERR_CONNECTION_REFUSED`，`assets/recipes.offline-sf36xZO2.js` 返回 200。
- 回退提示实测：`text` 为原回退文案、`hidden: false`、`checkVisibility()` 为真、`insidePublicPanel: true`、`insidePrivatePanel: false`、`publicPanelHidden: false`、`privatePanelHidden: true`、`role="status"`、`aria-live="polite"`；同时 `#recipes-status` 的 `textContent` 为**空字符串**，证明私有面板提示未被占用。
- 列表可操作性：搜索“洋葱”收敛为 1 张卡；打开“洋葱炒鸡蛋”详情，`#public-detail-title` 为“洋葱炒鸡蛋”且含“所需食材”；收藏按钮 `aria-pressed` 变为 `true`；清空筛选回到 15 道。整个过程中 `#catalog-status` 始终可见。
- 布局：1280/420/390/360 与浅/深色共 8 组，`documentElement.scrollWidth === innerWidth`（无横向溢出），提示左右边界均在视口内（1280 时 250–1030，360 时 14–346）。截图 `fallback-<width>-<theme>.png`。

阶段 B（在线目录成功，反向确认无误报）：本机临时目录服务按契约返回合法 manifest 与快照（`schemaVersion: 1`、SHA-256 与 `version` 一致）。页面显示 1 道在线菜谱，`#catalog-status` 为 `hidden: true`、空文案、不可见，`#recipes-status` 为空。截图 `catalog-online-1280-light.png`。

### 前后行为对比

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 在线目录失败、离线 bundle 成功 | 15 道菜可见可操作；回退文案在 `#recipes-status`，其祖先 `#private-recipes-panel` 隐藏，用户在公共菜谱页看不到 | 回退文案在 `#public-recipes-panel` 顶部以 `role="status"` 横幅可见；15 道菜与筛选/详情/收藏照常 |
| 在线目录成功 | `#recipes-status` 无目录文案（`catalogLoadError` 为 null） | 不变；`#catalog-status` 隐藏，不误报 |
| 在线与离线都失败 | 文案写入隐藏面板，用户同样看不到 | 文案显示在公共面板，并以 `banner-error` 红色样式区分 |
| `#recipes-status` 原语义 | 被目录文案复用，与私有菜谱/采购/本机数据说明混用 | 仅保留原语义，不再写入目录文案 |

## 未覆盖项

- **仅单一真实视口主场景**：本轮按任务要求只复测“在线目录失败 + 离线 15 菜”这一条，未重跑 `web/tests/private-flow.browser.mjs` 的整套 flows（照片、导入、会话到期、账号隔离、设置登录来源等）。这些范围仍按 `qa/v41-web-acceptance-followup-2026-12-17.md` 与 `qa/v41-web-2026-12-14.md` 各自记录的范围引用，本报告不为它们背书。
- 阶段 B 的在线目录是**本机合成固定夹具**，只用于验证“成功路径不出现回退提示”，不代表真实 Backend 目录内容、真实账号或线上服务验收。
- 未验证：真实设备手感、读屏软件播报时序（仅确认 `role="status"`/`aria-live="polite"` 属性存在）、键盘焦点顺序矩阵、通知实际送达、浏览器原生文件选择与分享。
- 未覆盖其他入口的同类回退提示：今日页 `#today-feature-description` 的回退文案位置本轮未改也未复测（该处本就在可见区域内）。
- 采购页 `loadShoppingData()` 走 `ensureCatalog()` 但不渲染 `#catalog-status`（该提示属菜谱页）；采购页在离线回退下的提示表现未在本轮改动，也未复测。
- 未 commit、未 push、未部署、未发布；`web/dist/` 不随仓库提交。

## 证据文件

`qa/v41-web-fallback-evidence-2026-12-18/`（14 个文件，`manifest.json` 记录各文件字节数与 SHA-256，manifest 自身不计入）：

- `fallback-1280-light.png`、`fallback-1280-dark.png`、`fallback-420-light.png`、`fallback-420-dark.png`、`fallback-390-light.png`、`fallback-390-dark.png`、`fallback-360-light.png`、`fallback-360-dark.png`：阶段 A 回退提示与 15 菜布局。
- `catalog-online-1280-light.png`：阶段 B 在线目录成功、无回退提示。
- `metrics.json`：8 组视口的 `docWidth`/`innerWidth`/提示左右边界/宽度/可见性。
- `requests.json`：静态资源与目录请求记录（含 `ERR_CONNECTION_REFUSED`）。
- `run.log`：复测逐项 PASS 日志与 `OUT`/`STATIC`/`CHROMIUM`/`CLOSED browser`/`CLOSED static` 事实。
- `build.log`、`test.log`：本轮 `npm run build` 与 `npm test` 输出。

复测脚本位于系统 Temp（`v41-fallback-retest/fallback.mjs`，运行目录 `v41-web-fallback-26IhUp`），未复制进仓库：它依赖机器上既有的 Playwright 安装（`node_cache/_npx/.../playwright`），不属于本仓库依赖，复制会引入不可复现的路径。复现方式见下节。

## 复现入口

```sh
cd web
npm test          # 35/35，含 catalog-notice 5 项
npm run build     # tsc --noEmit && vite build --base=./，19 modules
```

浏览器定向复测需机器上有 Playwright（本机为 `node_cache/_npx/3f0d83ed9516ba80/node_modules/playwright`）。脚本要点：以临时静态端口服务 `web/dist`，`localStorage['yirenshi.web.api-base-url']` 指向未监听端口触发真实 `ERR_CONNECTION_REFUSED`；断言 `#catalog-status` 在 `#public-recipes-panel` 内可见、`#recipes-status` 为空、15 张卡、筛选/详情/收藏可用、四个视口浅深色 `scrollWidth === innerWidth`；再以合成合法 manifest 反向确认成功路径不显示提示。临时服务与浏览器均在 `finally` 中关闭（`run.log` 记录 `CLOSED browser`、`CLOSED static`）。
