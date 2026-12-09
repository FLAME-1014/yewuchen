# 生活 App · UI 设计研发与评审规范

- 版本：v1.1
- 日期：2026-12-08
- 状态：四页设计冻结；账号/设置 V2 已认可；真实 ArkTS 工程迁移中
- 应用正式名：贪狼化忌（开发代号 Oneday；bundle 暂为 `com.example.oneday`）
- 适用对象：任何接手本项目 UI 设计、迁移、评审的会话/Agent
- 主工作区：`D:\orca\projects\yewuchen`（以 `AGENTS.md` 为准）
- 本文档位置：`D:\orca\projects\yewuchen\design\UI设计研发与评审规范.md`

> 新会话进入时先读：`AGENTS.md` → 本文档 → `design/设计项目计划.md` → `长线开发计划.md`。
> 本文档记录“已经定过的设计、用过的技能链、评审规则、当前分数与低分项、未完成项”，避免重复试错。

---

## 1. 产品与设计基线

### 1.1 产品
- 个人生活/做饭 App，单人使用，中文，鸿蒙 App 为主端。
- 主线：食谱 → 采购 → 自炊打卡 → 统计；另有饮水、睡眠、运动。
- 数据：真实 `Journal` 模型、本地持久化、备份导出/恢复、周计划；后端与契约在 `backend/`。
- 真实工程已有能力：真编辑（不是假编辑）、持久化、备份、周报；不要重复实现。

### 1.2 应用名

- 正式名：**贪狼化忌**；开发代号 Oneday。
- 语义：紫微斗数四化之一。贪狼主欲望、交际、享受与口腹；化忌把欲望转成执念/求而不得。用在一人食 App 上，读作“对日常的一点执念”，私人、自嘲、有辨识度。
- 代价：不直白、偏玄学，“忌”有负面联想；对外传播时需配副标题。当前定位为个人长期工具，可接受。
- 展示：桌面名 4 字；商店/启动描述用“一人食与日常记录”。bundle 暂不改名，避免签名与安装迁移；如要改单独开任务。
- 图标：定稿为暗底骨白「缺口四芒星」；旧 A/A2/B/C 全部弃用。资源与判据见 2.6。

### 1.3 设计基线决策
- 用户已确认：**切到 V3 四页结构**（今日 / 食谱 / 采购 / 统计），保留真实数据层。
- 迁移期：App 入口已切到 V3 四页壳；旧的 `Today/Index/Weekly` 暂保留为记录编辑与餐食流程页，仍是 B 暖色视觉，属于已知混合态。
- 旧的 B 方向资料仍在 `design/directions/daily/`，仅作历史参考，不再是新页面的视觉基线。

---

## 2. 当前 UI 设计（V3 冻结稿）

### 2.1 稿子与证据位置
- 可交互高保真稿：`design/v3-mock/today-v3-native.html`
- 页面/状态证据：`design/v3-mock/evidence/`（今日、食谱、采购、统计、暗色、空、错误、完成）
- 设计系统：`design/v3-mock/design-system/MASTER.md`、`tokens.json`
- 图片与字体资源：`design/v3-mock/assets/`
- 在线预览（本机私有）：`http://127.0.0.1:3425/a/pzpclhmqaa44tuxab64fggngke/`（仅本机有效，以文件为准）

### 2.2 信息架构
- 四页签：今日 / 食谱 / 采购 / 统计；底部常驻。
- 今日：连续自炊与三餐格 → 今晚推荐（真实菜品图）→ 采购进度与未买项 → 身体（饮水/睡眠/运动）→ 记录入口。
- 食谱：搜索（菜名+食材）、四个轻筛选、2 张实拍快菜 + 文字菜单；不再大图网格与重复菜品图。
- 采购：待买单卡、已买折叠、全部买齐、勾选后 8 秒撤销；不再用文本 ✓/○。
- 统计：周切换、自炊柱状主卡、四指标一行、一行洞察；不再默认按钮堆叠与四张小卡。
- 浮层：快记抽屉、5 步烹饪半屏、设置与帮助半屏。

### 2.3 关键交互规则
- 未买齐时主 CTA 显示“去采购”，点击跳采购页；买齐后变“开始做”。
- 快记默认预选 250ml，保存按钮直接写“记下 +250 ml”；保存后抽屉顶部内联确认。
- 睡眠“同昨晚”，覆盖需二次确认；自炊按早/午/晚去重。
- 记录可编辑、可删除；撤销/重做有栈；采购勾选保留刚勾项并可撤销。
- 状态预览（稿内工具栏）是评审夹具，不是产品 UI。

### 2.4 设计 tokens（V3）

亮色：
- 页面 `#F1F3F5`，表面 `#FFFFFF`，正文 `#1A1A1A`，次要 `#5B6470`
- 品牌/交互 `#0A59F7`，白字 `#FFFFFF`
- 分隔 `#E2E5EA`，填充 `#F3F4F6`
- 成功文字 `#1F7A45`，成功底 `#E7F5EE`，信息底 `#EAF1FF`
- 语义点色：水 `#4A90E2`、睡眠 `#8B7CF6`、运动 `#34C759`

暗色：
- 页面 `#0C1016`，表面 `#151C24`，正文 `#F2F5F8`，次要 `#A0A8B3`
- 品牌 `#1F5FCC`，文字强调 `#8EC5FF`
- 分隔 `#2A3340`，填充 `#1F2832`
- 成功文字 `#6EE7A0`，成功底 `#173425`，信息底 `#152A45`

真实工程资源：
- 亮色：`app/entry/src/main/resources/base/element/color.json` 的 `v3_*`
- 暗色：`app/entry/src/main/resources/dark/element/color.json` 的 `v3_*`
- Tab 图标：`resources/base/media/tab_today.svg`、`tab_recipes.svg`、`tab_shopping.svg`、`tab_stats.svg`
- 菜品图：`resources/base/media/dish_tomato.jpg`、`dish_potato.jpg`、`dish_broccoli.jpg`

### 2.5 平台与无障碍
- 状态栏/底栏参考 HarmonyOS 模板：`C:\Users\Administrator\.qoder-cn\skills\hmos-design-visual-mobile\references\`（`2.theme/harmony-tokens.css`、`4.template/statusbar-tem.html`、`bottomtab-tem.html`）。
- 触控目标 ≥44vp；正文对比 ≥4.5:1，非文本 ≥3:1。
- 三个浮层必须有 inert/焦点陷阱/还焦/Esc；状态层出现时内容区不可聚焦。
- 暗色是第二套主题，不是反色；不得残留浅色卡片。

### 2.6 App 图标（定稿：缺口四芒星）

- 方向：纯黑满幅底 `#000000` + 骨白 `#F1EBE4` 四芒星；下臂做一处轮廓级斜切缺口；无文字、无阴影、无渐变。
- 语义：四芒=贪狼的欲望/才艺；缺一口=化忌的受制/留白；不画狼、星盘、锅碗。
- 母版：`design/v3-icons/final/icon-final-1254.png`（用户 2026-12-08 选定）。
- 分层资源：`design/v3-icons/final/foreground-1024.png`（RGBA 透明前景）、`background-1024.png`（纯黑底）、`startIcon-1024.png`（圆角启动图）；生成脚本同目录 `build-icon-assets.ps1`。
- 已接入：
  - `app/AppScope/resources/base/media/foreground.png` / `background.png`
  - `app/entry/src/main/resources/base/media/foreground.png` / `background.png`
  - `app/entry/src/main/resources/base/media/startIcon.png`（`startWindowIcon`）
- 旧 A/A2/B/C 图标与旧工程资源已备份到 `design/v3-icons/legacy/`，不再使用。
- 验收：48/62px 仍能读出“缺一角的星”，不依赖内侧细节；证据 `design/v3-icons/final/size-check-final.png`。
- 约束：前景透明、图形约占 60% 画布、不加文字、1024 导出；黑底与深色壁纸合并是已知且接受的效果。

### 2.7 账号与设置（设置沿用 Apple 克制 V2；登录/注册改 Linear）

- 设置页视觉基线：`design/v3-settings/settings-v3-4.html`；旧 Apple V2 仅作历史。V3.4 已接入 HarmonyOS、Android 与 Web。
- 登录/注册：用户 2026-12-08 选定 Linear 作为参考方向（纯白/近黑、细线、单一主操作、零装饰）；手机端稿与首版实现已出，不再沿用 Apple V2 的登录页布局。视觉稿 `design/v3-settings/linear/account.html`；参考截图见 `design/v3-settings/login-styles/evidence/`，画廊 `design/v3-settings/login-styles/gallery.html`。
- 设置页设计原则：Apple HIG 的清晰/退让/层次；大标题、分组列表（行 + 值 + 箭头）、少文案、单一主操作；品牌蓝只给交互；无渐变、无重阴影；暗色跟随系统。
- 覆盖界面：登录、注册、设置（已登录/未登录）、从备份恢复浮层、隐私与数据浮层、重置密码浮层。
- 明确砍掉：页面说明段、字段下的永久提示、登录页的服务地址编辑器、重复标题、内联规则长文、双列状态夹具作为产品 UI。
- 契约：`backend/CONTRACT.md`；登录可选，记录始终只存本机；登录只同步自建菜谱与照片；30 天会话；错误文案沿用契约。
- 数据口径：密码至少 8 位；备份导出名「贪狼化忌备份.json」；恢复必须“选文件 → 摘要 → 确认”两步。
- 正式《用户协议》《隐私政策》仍需要真实法务文本，不在设计稿中伪造；上架或开放前单独补齐。
- 历史稿：`design/v3-settings/auth-v3-native.html`、`settings-v3-native.html` 仅作过程参考，不再作为基线。
- 实现状态：账号页与设置页均已落 ArkTS；目标字段已进 Journal（`sleepGoalMinutes` / `workoutGoalMinutes`）；账号 token 持久化仍未做。
  - `app/entry/src/main/ets/pages/Account.ets`：登录/注册切换、401/409/网络错误、提交中、已登录/退出、浅色/深色。
  - `app/entry/src/main/ets/data/AccountService.ets`：共享 `AccountRepository` 单例，沿用默认 `http://127.0.0.1:3001` 与现有契约；未做 token 持久化，杀进程后需重新登录。
  - 入口：`Main.ets` 今日页右上角人像按钮；登录后图标变为品牌蓝。路由已加入 `main_pages.json`。
  - 新增认证 tokens：`v3_on_ink`、`v3_danger`、`v3_focus`、`v3_outline`（base + dark）。
  - 构建与真机验证由用户执行。

### 2.8 食谱 / 采购 / 统计（V3.1 减负，2026-12-09 确认）

- 设计基线：`design/v3-mock/tabs-v3-1.html`；截图 `design/v3-mock/tabs-v3-1.png`。
- 问题判断：实际 ArkTS 是早期占位——食谱无搜索/筛选的 15 条白卡、采购用文本 ✓/○、统计用默认按钮和四张卡；不是 V3 稿的落地。
- 食谱：搜索（菜名 + 食材）、四个轻筛选（全部/快手/新手/早餐）、两张能对上的实拍快菜（番茄炒蛋/清炒土豆丝）+ 文字菜单；不再用重复的番茄图。
- 采购：进度线、待买单卡、已买折叠、勾圆圈形图标、全部买齐、勾选后 8 秒撤销；不再用文本 ✓/○。
- 统计：chevron 周切换、自炊柱状主卡、四指标共用一行、一行真实洞察；不再用默认按钮和四张小卡。
- 统一规则：每页只留一个主容器；强调蓝只给选中、勾选、今日柱与链接；44vp 触控；空态保留。
- 实现（2026-12-09）：`Main.ets` 的 `recipesTab` / `shoppingTab` / `statsTab` 已重写；新增资源 `search.svg`、`chevron_left.svg`、`chevron_right.svg`、`check.svg`；采购撤销计时器在 `aboutToDisappear` 清理。
- 状态：食谱空结果、采购空清单/全部买齐/已买展开、统计无数据、周切换已覆盖；加载/网络错误不适用于本地菜谱目录。构建与真机验收由用户执行。
- 边界：只有番茄炒蛋、清炒土豆丝有可对上的实拍；其余保持文字菜单，不伪造菜品图。

### 2.9 返回键与步进器（2026-12-09 修正）

- 返回统一为 `components/PageBack.ets`：44×44 圆形按钮，`chevron_left` 20px，固定在页面左上；不再用文字 `‹ 返回`。
- 已替换：Settings（含根页与子页）、Today、Index、Weekly、Life；Account 仍按 Linear 稿不放顶部返回，保留“稍后再说 / 返回今日”。
- Settings 目标与采购份数的 `−/＋` 改为 `minus.svg` / `plus.svg` 图标按钮（44×44，图标 16px）；达到上下限时禁用并降到 35% 不透明度；不再使用字体字符 `−/＋`。
- 根因：字符 `−`（U+2212）与全角 `＋` 字宽/字面不同，叠加 Button 默认内边距后不在圆内居中；文字返回键放在默认居中的 Column 里，且设置根页没有返回。
- 构建与真机验收由用户执行。

### 2.10 设置页 V3.4（去 AI 味候选，2026-12-09）

- 稿：`design/v3-settings/settings-v3-4.html`；截图 `settings-v3-4.png`；在线预览以 magpie 发布为准。
- 结构：设置根页改为“一个 30px 标题 + 系统式分组 + 细线行”；账号下写隐私承诺；每日目标内联步进并显示范围/步长；购物清单、数据与关于回到根页或下滚状态；提醒/健康/备份进子页或浮层；根页无大色块 CTA。
- 风险：恢复浮层改为“备份 vs 本机”双侧数字、文件时间、差异、不可撤销勾选、危险色主按钮、同级“先导出”；默认目标加省略号与重置结果；开关 44×26 轨道 + 44 命中区；返回键用 PageBack。
- 评审：双代理；V3.2 25/40 → V3.4 26/40（Acceptable 上限）。A 指出仍未过 36 的原因不是视觉，而是风险/信任/状态：不可撤销勾选预勾选、差异只算记录、重置无真正确认、提醒双 affordance、未登录“我的菜谱”死行、04 不是真下滚态、折叠边缘 4px 残片。
- 检测器：V3.4 3 条（2 条 11px、1 条嵌套卡误报）；11px 信任文案在 DOM 中实际有 22 处。
- 实现状态：V3.4 根页与子页结构、未登录菜谱登录入口、备份恢复确认、默认目标重置确认、提醒行和注册邀请码已接入 HarmonyOS、Android 与 Web；Android 增加设备健康记录的迁移预览入口。三端完成源码级核对，Web 严格 TypeScript 检查通过，ArkTS 修改文件使用 SDK ETS 解析配置检查通过。应用构建、通知授权、恢复往返、窄屏和辅助功能体验待用户验证。
- 评审提出的四项状态问题已在三端修正：恢复默认未勾选并按完整类别比较、目标重置有确认、提醒采用单一编辑入口和独立开关、设置根页可滚动且游客可从「我的菜谱」进入登录。最终产品评分仍需用实际运行截图复评，不沿用原稿 26/40 分数。

#### 三端接入时的四项验收

1. **完整恢复。** 用户每次打开预览都要重新勾选「我已了解恢复后不可撤销」，方可点「覆盖并恢复」。重新选文件、取消或本机数据发生变化时重新确认。预览逐类列出「备份文件 → 当前本机」，另列恢复结果。例如备份 42 条、本机 118 条，明确写「恢复后 42 条，减少 76 条」。目标显示数值和单位。旧备份缺少的类别按该版本真实的恢复规则写「保留本机」或「恢复为空」。浮层提供「先导出当前数据」。
2. **恢复默认目标。** 将入口放到低频设置区。点开确认浮层后展示饮水 2 L、睡眠 8 小时、运动 30 分钟；点取消保留自定义目标，点确认才保存。
3. **提醒。** 名称、时间和重复日共用一个编辑入口，开关独立点击，最小命中区 44 × 44，Android 使用 48 dp。当系统通知关闭时显示实际权限状态和可用操作，规则的启停状态单独呈现。
4. **滚动与游客入口。** 用户从同一个设置根页滑到「数据」「关于」，列表末项计入安全区。未登录时「我的菜谱」显示「去登录」并打开账号页，返回后可继续使用本机设置。

注册页沿用现有账号布局。邀请码仅在注册时输入，填写后随 `POST /auth/register` 发送 `inviteCode`。后端按部署配置决定是否必填，输入为空时省略该字段。


---

## 3. 技能链与命令

### 3.1 技能分工
- `ui-ux-pro-max`：生成产品设计系统（品类/配色/字体/风格/反模式），产物 `MASTER.md` + `tokens.json`。
- `hmos-design-visual-mobile`：HarmonyOS 设计真值（canvas、间距、圆角、状态栏/底栏模板、HMSymbol 字典）。
- `apple-hig`：只取 Clarity / Deference / Depth 与“强调色只给交互”；不搬 iOS 组件。
- `impeccable`：设计评审与打磨（双代理 A/B、检测器、截图、评分、快照/趋势）。
- `hmos-arkui-develop-skill`：写 `.ets` 前必读；Tabs/状态/Builder/路由约束。
- `design-taste-frontend`：反 AI 味参考，但面向营销站，只借“真实素材/等边距/少模板”原则。

### 3.2 常用命令（Windows）

ui-ux-pro-max 生成/持久化设计系统：
```powershell
& "C:/Users/Administrator/.local/bin/python3.12.exe" "C:/Users/Administrator/.agents/skills/ui-ux-pro-max/scripts/search.py" "<品类与关键词>" --design-system --persist --tokens dtcg -p "<项目名>" --output-dir "<项目根>"
```

impeccable 上下文/检测/截图：
```powershell
C:\Users\Administrator\.qoder-cn\skills\impeccable\scripts\impeccable context
C:\Users\Administrator\.qoder-cn\skills\impeccable\scripts\impeccable detect --json "<html>"
C:\Users\Administrator\.qoder-cn\skills\impeccable\scripts\impeccable shot "<html>" --viewport 1440x900,390x844,1440x1100
```

评审快照与趋势：
```powershell
C:\Users\Administrator\.qoder-cn\skills\impeccable\scripts\impeccable critique-storage write "<target>" "<body.md>"
C:\Users\Administrator\.qoder-cn\skills\impeccable\scripts\impeccable critique-storage trend "<target>" 10
```

ArkUI 参考：
- API 卡：`C:\Users\Administrator\.qoder-cn\skills\hmos-arkui-develop-skill\references\quick-apis\`
- 规则：`...\references\quick-rules\`
- 写 Tabs/List/Grid 必查 `01-layout` + `12-layout` + `06-rendering`。

---

## 4. UI 研发流程（固定）

### 4.1 波次
- **W0 冻结**：定位/功能地图、数据契约、设计 tokens、组件规格、环境（域名/签名）。
- **W1 并行**：UI / 鸿蒙 / 后端按契约并行；Mock 服务解耦。
- **W2 集成**：真机联调、验收、修复。
- 用户偏好：功能广度先开满；拒绝逐功能小迭代；多代理并行必须文件互斥、共享文件单 owner、单一集成 owner。

### 4.2 UI 具体链路
1. 参照物：选 2-3 个真实产品（本项目：华为运动健康、下厨房、Apple HIG 原则），截图存档。
2. 设计系统：`ui-ux-pro-max` 生成，人工按平台收敛（不照搬营销页骨架）。
3. 高保真稿：真实图片 + 原生壳 + 真实文案；状态必须画出来。
4. 截图：1440×1100（完整）、1440×900、390×844；状态/页面各一张。
5. 评审：impeccable 双代理 A（设计）+ B（检测证据），互相隔离；A 不先看检测结果。
6. 修复：只修评审列出的 P0/P1；小修不重新跑分，里程碑再测。
7. 冻结：设计稿不再追分；真实应用按 36 门槛验收。

### 4.3 协作红线（来自 AGENTS）
- 团队只做源码交付与静态检查；构建、签名、安装、真机测试由用户执行。
- 不默认提交/推送；哪些入库由用户定。
- 只有用户明确要求时才写文档；本文件是用户明确要求的例外。
- 修改共享文件（主题、路由、模块配置）先说明；一次一个 owner。

---

## 5. 去 AI 味规则（硬性）

### 5.1 必须做
- **真实素材**：真实菜品照片、真实数量/单位、真实步骤；禁止用图标占位代替内容。
- **原生壳**：状态栏/底栏用鸿蒙模板与资源；不确定的组件回查 tokens 与模板。
- **强调色只给交互**：品牌蓝只用于按钮、激活 Tab、选中 chip；静态数字用文字色。
- **语义分色**：水/睡眠/运动只用 6px 点色，不做大面积彩色卡片。
- **层级**：大数字 + 小标签；首屏只留一个主 CTA；主指标（连续自炊）比次要指标更重。
- **真实承诺**：有“编辑”就必须真改；有“撤销”就必须跨页可用；有“离线”就必须真能记。
- **状态互斥**：空/完成/错误状态必须关闭浮层并同步数据，不能一边“今天无记录”一边抽屉写“已记 1.2L”。

### 5.2 禁止
- Emoji 当图标；AI 紫渐变、Inter 综合症、玻璃拟态装饰。
- 四张同尺寸圆角卡片当页面结构；卡片套卡片。
- 假数据凑出的“完美整数”；写死的统计/时间/计数。
- 用形容词代替数值规格（“间距舒服一点”）。
- 先做 UI 再补契约；多代理各自发明字段/颜色。

### 5.3 去 AI 味检查单
- [ ] 有至少一张真实产品/菜品照片，而不是纯图标。
- [ ] 页面文字来自真实产品语言（菜名、单位、采购项）。
- [ ] 品牌色只出现在可交互元素。
- [ ] 首屏只有一个主 CTA。
- [ ] 状态、空态、暗色至少各有一张证据图。
- [ ] 没有“说得漂亮但做不到”的文案（编辑/撤销/离线）。
- [ ] 数值、单位、时间在同一页只有一种口径。

---

## 6. 评分标准（impeccable）

### 6.1 分档
- 36–40 Excellent：接近可发布，只有轻微打磨。
- 28–35 Good：基础扎实，仍有弱项。
- 20–27 Acceptable：能用，但需要显著改进。
- 12–19 Poor：核心体验破损。
- 0–11 Critical：需要重设计。

用户标准：**36 分才算达标**；稿子未达 36 时，真机不允许宣称达标。

### 6.2 Nielsen 10 项（0–4）
1. 系统状态可见性
2. 系统与真实世界匹配
3. 用户控制与自由
4. 一致性与标准
5. 错误预防
6. 识别而非回忆
7. 灵活与效率
8. 美学与极简
9. 错误识别与恢复
10. 帮助与文档

4 分 = 真正优秀；3 分 = 合格；2 分 = 明显缺口。

### 6.3 严重度
- P0 阻断：任务无法完成，立即修。
- P1 重大：显著困扰，发布前修。
- P2 次要：有绕行方案，下一轮修。
- P3 打磨：无实际影响，时间允许再修。

### 6.4 评审方法
- 双代理：A 设计评审（不跑检测、不看历史分）；B 检测+证据（不评设计）。
- B 必须先排除“空跑”：用对照文件验证检测器确实解析。
- 静态检测 0 条 ≠ 合规：检测器不做 rgba 合成、触控尺寸、焦点检查，必须人工补测。
- 证据：截图 + 源码 + 可复现行号；没有截图/点击证据的结论不得写“已验证”。

---

## 7. 当前评分与低分项（截至 2026-12-08）

### 7.1 最新实测
- V3 稿：**29/40（Good 低位）**。
- 历史趋势（入档）：27 → 27 → 29 → 26；中间轮次到过 30、28，震荡说明“加页面/加状态会暴露新矛盾”。
- 真实 ArkTS 应用：**未评分**（首批迁移未完成，未构建）。

### 7.2 低于 4 分的项
- **帮助与文档 2**：只有设置里的三条规则；无首次提示、不可搜索；门控与默认量无解释。
- **状态可见 3**：采购 8/8 买齐后今日页采购卡空白；撤销仅 8 秒；重试无过程。
- **贴近真实 3**：8h00m 与“目标 8 小时”两套单位；9:41 与 12:30/19:00 冲突；统计写死与完成态冲突。
- **用户控制 3**：重做仅 8 秒；烹饪中途退出丢进度。
- **一致性 3**：达标覆盖目标值；描边 .12/.1 不统一；暗色 seg 无底色；“电磁炉”筛选恒真。
- **错误预防 3**：饮水 2000ml 无二次确认。
- **识别 3**：假筛选项；齿轮无文字。
- **效率 3**：+250ml 只在今日页。
- **美学 3**：首屏 streak 折行；身体卡四层挤压。
- **错误恢复 3**：错误整屏覆盖缓存，与“离线可看”矛盾；重试无过程。

### 7.3 技术硬证据
- “已备齐”绿字 `#34C759` on `#F1F3F5` = 2.0:1；
- 未选餐钮描边 `.12` = 1.32:1；
- 暗色 `.seg-btn` 无底色；
- 统计页写死，完成态 3 餐仍显示“日=1、7 餐”；“跑步 3 次”与“4 天都跑”冲突；
- 完成态“连续自炊 2 天”断行。

---

## 8. 设计冻结与实现状态

### 8.1 设计稿
- 已冻结，不再以稿子分数作为验收；稿子只作为视觉/交互参照。
- 最后一轮稿上修复包含：真编辑、错误态离线入口、streak 层级、暗色对比、食谱门控、空/完成态数据自洽。
- 冻结稿与证据在 `design/v3-mock/`。

### 8.2 真实工程迁移进度
- 新增 `app/entry/src/main/ets/pages/Main.ets`：四 Tab 壳 + Today（真实数据）。
- `EntryAbility` 启动页改为 `pages/Main`；`main_pages.json` 加入 Main。
- Today 已接：连续自炊、三餐格、饮水/睡眠/运动、采购待买、记录入口；`+250ml`、餐格打卡、采购勾选写 `saveJournal`。
- 食谱/采购/统计已接真实数据入口，但仍是第一版简洁实现。
- 已知混合态：`Today/Index/Weekly` 仍是 B 暖色视觉；下一批迁移。
- 未构建、未真机验证；按规则由用户执行。

### 8.3 未完成（36 缺口）
- 六态在真实应用的完整落地（空/加载/错误/离线/完成/暗色审计）。
- 设置与帮助入口、目标编辑。
- Index 餐食流程的 V3 视觉、采购真相、烹饪食材/选餐、离线/错误态。
- 统计与食谱页的完整 V3 规格（搜索空态、筛选、图表口径）。
- 无障碍：对比度、触控、焦点、读屏、200% 缩放。
- 真机截图与双代理 36 验收。

---

## 9. 其他会话的接手规则

1. 先读 `D:\orca\projects\yewuchen\AGENTS.md` 和本文件；主工作区以 AGENTS 为准。
2. 不运行构建/签名/安装/真机测试；由用户执行。只按改动阅读源码、核对类型/资源/契约。
3. 不改设计基线：V3 四页 + 真实数据；不擅自切回 B。
4. 不重复实现已有能力：真编辑、持久化、备份、周报已在老代码里。
5. 改共享文件（主题/路由/模块配置）先说明；一个文件一个 owner。
6. 不默认提交/推送；不清理未跟踪文件。
7. 交付格式：改了什么、入口在哪、预期表现、需要用户跑的命令/步骤、已知风险。
8. 评审必须双代理 + 截图证据；不得用“看起来对”代替验证；不得宣称未测过的 36。

### 接手 Prompt 模板

```text
先读 D:\orca\projects\yewuchen\AGENTS.md 和 design\UI设计研发与评审规范.md。
本轮目标：<一句话>
只改：<目录/文件>
约束：保留真实数据层；不构建/不提交；共享文件先说明；交付源码 + 静态检查 + 用户测试步骤。
验收：<具体行为/截图/数据>
```

---

## 10. 文件索引

真实工程：
- `D:\orca\projects\yewuchen\AGENTS.md`
- `D:\orca\projects\yewuchen\design\UI设计研发与评审规范.md`（本文）
- `D:\orca\projects\yewuchen\design\v3-mock\today-v3-native.html`
- `D:\orca\projects\yewuchen\design\v3-mock\evidence\`
- `D:\orca\projects\yewuchen\design\v3-mock\design-system\`
- `D:\orca\projects\yewuchen\app\entry\src\main\ets\pages\Main.ets`
- `D:\orca\projects\yewuchen\app\entry\src\main\ets\pages\Today.ets`（旧编辑页）
- `D:\orca\projects\yewuchen\app\entry\src\main\ets\pages\Index.ets`（餐食流程）
- `D:\orca\projects\yewuchen\app\entry\src\main\ets\pages\Weekly.ets`
- `D:\orca\projects\yewuchen\backend\CONTRACT.md`

技能与参考：
- `C:\Users\Administrator\.qoder-cn\skills\impeccable\`
- `C:\Users\Administrator\.qoder-cn\skills\hmos-arkui-develop-skill\`
- `C:\Users\Administrator\.qoder-cn\skills\hmos-design-visual-mobile\references\`
- `C:\Users\Administrator\.qoder-cn\skills\apple-hig\`
- `C:\Users\Administrator\.agents\skills\ui-ux-pro-max\`

设计工作区（历史）：
- `C:\Users\Administrator\Documents\Qoder\2026-12-08\fbc5cb20\design\mockups\today-v3-native.html`
- 该路径与 `design/v3-mock/` 同源；以工程内归档为准。

---

## 11. 变更记录

- 2026-12-08：建立 V3 四页设计系统与稿；完成 Today/Recipes/Shopping/Stats、六态、暗色、设置帮助、真编辑、撤销重做。
- 2026-12-08：多轮双代理复审；稿分 27 → 27 → 29 → 26 → 29；确认“加页面/状态会暴露新矛盾”。
- 2026-12-08：定稿切 V3 四页到真实工程；Main 壳 + Today 首批迁移完成，旧三页保留。
- 2026-12-08：账号/设置按 Apple 克制 V2 重做并获用户认可；图标审美未通过，待重做。
- 2026-12-08：图标定稿为“缺口四芒星”，接入 AppScope/entry 分层图标与 startIcon；登录/注册方向改 Linear（设置仍用 Apple V2），Linear 手机稿待出。
- 2026-12-08：Linear 账号页首版落 ArkTS（登录/注册/错误/加载/已登录/深色），今日页右上角加入口；设置页与 token 持久化仍未做。
- 2026-12-09：食谱/采购/统计按 V3.1 减负重写并落 ArkTS：文字菜单 + 两张实拍、待买单卡 + 已买折叠/撤销、周切换 + 一个主卡 + 一列指标。
- 2026-12-09：统一 44px 左上返回键（PageBack），替换 Settings/Today/Index/Weekly/Life 的文字返回；Settings 的 +/− 改为 SVG 图标步进器并加边界禁用。
- 2026-12-09：设置页去 AI 味重做 V3.2→V3.4；双代理评审 25→26/40，未过 36；剩余风险/状态问题见 2.10。
- 2026-12-08：本文档建立，作为跨会话交接的唯一规则入口。
