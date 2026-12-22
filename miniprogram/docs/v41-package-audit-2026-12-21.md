# 小程序离线目录与包体只读审计（2026-12-21）

## 结论

当前 miniprogram/ 内有 15 张 JPG 菜谱图，原始磁盘总字节为 **1,359,833 B**；最大单文件为 pages/recipes/photos/butter-shrimp.jpg，**199,579 B，900×675**。15 张图各被一条 active 菜谱引用，14 条 legacy 菜谱没有本地图片引用；未发现漏引用资源或重复 SHA-256。

按审计开始时的目录快照，miniprogram/ 共 151 个文件、**2,187,979 B**；按 app 运行目录粗分（保留根 app 文件、pages/、utils/、custom-tab-bar/，排除 docs、tests、scripts、README 与 IDE 配置）为 118 个文件、**1,865,812 B**。这两个数都是磁盘源码/资源字节，不是微信编译、压缩或上传包体大小；本报告文件不计入该快照。

app.json 没有 subPackages/subpackages 配置；project.config.json 的 packOptions.ignore 和 packOptions.include 均为空数组。当前没有显式分包或包选项排除项。完全离线且要浏览全部 active 菜谱封面时，15 张图都需要可本地读取；只显示今日页骨架时不必同时解码全部图片。legacy 侧没有图片资源，但 14 条 legacy 菜谱记录与 active 记录同在 catalog-data.js，且 utils/catalog.js 当前按 active 与 legacy 一起查找 ID，因而不能在不改变现有历史查找行为的前提下断言 legacy 数据可以从首包去掉。

目录字段可追溯性为**部分**：29 条记录都有 source；15 条 active 记录有 sourceUrl 与 imageUrl，来源文字称为 HowToCook 社区配方及原文成品图，URL 指向固定提交版本下的配方 Markdown 和图片路径。14 条 legacy 记录没有 sourceUrl 或 imageUrl。目录中没有照片专用的作者、版权、许可或授权字段。以上只核对了本地数据，没有访问上游页面，也没有核实照片许可；授权状态仍未确认，不据此作版权许可结论。

**包体风险结论：**可见的主要体积项是 1.36 MB 的离线菜谱图，最大单图约 195 KiB。当前配置没有分包，故没有把这些图配置到独立分包的证据；但本轮没有微信开发者工具编译包，也没有实时核验微信官方包体上限，不能判断是否触线。官方上限：**未核实官方上限**。

## 本地图片清单

字节数为文件系统实际长度；宽高是从 JPEG SOF 标记读取的编码像素尺寸。格式按文件签名和扩展名核对，均为 JPEG/JPG。完整 SHA-256 已逐文件计算并用于重复检测，表中省略 hash 值以保持清单可读。

| 文件（pages/recipes/photos/） | 字节 | 宽×高 | 格式 | active 引用 | legacy 引用 |
| --- | ---: | ---: | --- | ---: | ---: |
| blanched-choy.jpg | 31,029 | 320×180 | JPG | 1 | 0 |
| braised-melon.jpg | 63,187 | 900×675 | JPG | 1 | 0 |
| butter-shrimp.jpg | 199,579 | 900×675 | JPG | 1 | 0 |
| corn-ribs-soup.jpg | 163,344 | 675×900 | JPG | 1 | 0 |
| ham-onigiri.jpg | 82,100 | 602×564 | JPG | 1 | 0 |
| mapo-duck-egg.jpg | 106,169 | 675×900 | JPG | 1 | 0 |
| microwave-egg-custard.jpg | 105,022 | 900×675 | JPG | 1 | 0 |
| onion-egg.jpg | 88,379 | 900×675 | JPG | 1 | 0 |
| pepper-lotus.jpg | 98,560 | 900×675 | JPG | 1 | 0 |
| shredded-cabbage.jpg | 84,969 | 900×675 | JPG | 1 | 0 |
| snow-peas-sausage.jpg | 24,940 | 376×335 | JPG | 1 | 0 |
| spinach-egg.jpg | 110,741 | 900×728 | JPG | 1 | 0 |
| sweet-tomato.jpg | 67,600 | 650×469 | JPG | 1 | 0 |
| tomato-noodle.jpg | 90,222 | 900×675 | JPG | 1 | 0 |
| zucchini-egg.jpg | 43,992 | 400×400 | JPG | 1 | 0 |
| **合计** | **1,359,833** | — | **15 个 JPG** | **15** | **0** |

全目录按常见图片/音频/视频扩展名扫描，只发现以上 15 个 JPG，没有其他媒体文件。active 封面路径在运行时由 utils/catalog.js 按菜谱 ID 映射到 /pages/recipes/photos/<id>.jpg；15 个映射目标全部存在。未引用图片/媒体：**0**。重复内容：**0 组**（以完整 SHA-256 比较）。

## 配置与完全离线启动依赖

- app.json 登记 18 个页面，前四个 tab 对应今日、食谱、采购和统计；tabBar.custom 为 true，故首屏导航还依赖 custom-tab-bar/index.js|json|wxml|wxss。
- app.js 启动时载入 utils/state.js。今日首 tab 的 pages/today/index.js 载入 journal、state、catalog、cooking、today、life 模块，并在刷新时调用 catalogApi.loadCatalog()。utils/catalog.js 顶层载入 pages/recipes/catalog-data.js；目录运行时将 cover 映射为本地 /pages/recipes/photos/ 路径。
- 因此离线启动需要 app 配置、首 tab 的 JS/JSON/WXML/WXSS、上述模块的本地依赖，以及自定义 tab 组件。要让离线 active 菜谱列表和详情的封面都可用，15 张 active 图片都需随本地代码可访问。实际首屏按数据仅显示当前 hero 封面，不代表同时解码 15 张。
- legacy 菜谱记录没有封面字段，不存在 legacy 图片需首包携带的问题。legacy 的 14 条菜谱文本仍放在同一 catalog-data.js 中；findRecipe() 连接 active 与 legacy 两组数据，当前可支持旧 ID 的历史详情查找。若要减少 legacy 数据的首包占用，需要另行确认历史回看行为并设计兼容方式，本轮不调整结构。
- project.private.config.json 中 setting.bigPackageSizeSupport 为 false。这是本地项目配置现状，不作为编译结果或平台限制的证据。

## 照片来源与授权字段

字段计数基于 pages/recipes/catalog-data.js 中 15 条 active 与 14 条 legacy 记录：

| 字段/内容 | active | legacy | 观察 |
| --- | ---: | ---: | --- |
| source 非空 | 15/15 | 14/14 | active 文本标为 HowToCook 社区配方/原文成品图；legacy 文本为历史交付数据或本线原创整理描述 |
| sourceUrl 非空 | 15/15 | 0/14 | active URL 指向固定提交版本下的配方 Markdown |
| imageUrl 非空 | 15/15 | 0/14 | active URL 指向对应上游图片路径；本轮未请求这些 URL |
| cover 非空 | 15/15 | 0/14 | 仅 active 映射到 15 张随包 JPG |
| 照片许可/授权字段 | 0 | 0 | 未发现 license/licence、photoLicense/imageLicense、版权/作者/授权等字段 |

配方来源 URL 与图片 URL 提供了路径级线索，但它们本身不能证明本地文件与上游文件完全一致、作者身份、授权链或许可条件。legacy 菜谱没有图片字段，本次对照片来源/授权的状态不适用；不对其文本来源真实性作外推。

## 体积口径与建议

| 口径 | 文件数 | 磁盘字节 | 包含范围 |
| --- | ---: | ---: | --- |
| miniprogram 全目录快照 | 151 | 2,187,979 | 源码、资源、docs、tests、脚本及 IDE 项目配置；不含本报告 |
| app 运行目录粗分 | 118 | 1,865,812 | 根 app 文件、pages/（排除嵌套 tests）、utils/、custom-tab-bar/；排除文档、tests、脚本和 IDE 配置 |
| 图片/媒体 | 15 | 1,359,833 | 全部为 active 菜谱 JPG，已包含在上两项内 |
| 最大单文件 | 1 | 199,579 | pages/recipes/photos/butter-shrimp.jpg |

两种目录合计都不能代替微信构建器的包体测量；运行目录粗分也包含未确认是否进入构建产物的源文件。可进一步评估 JPG 尺寸/质量与 legacy 文本加载策略，再由实际开发者工具编译结果评估拆分必要性。本轮只给出分析建议，没有调整包结构、图片或目录数据。没有用记忆中的数值代替官方限制，也没有访问官方网页核验标题、URL 或适用平台/基础库边界。

## 命令与检查记录

审计使用 Windows PowerShell 与 Node.js 内置模块，无新增依赖。命令均在本地执行，未访问服务、未启动 DevTools、未构建/上传，也未运行单元测试。文件总字节是在创建本报告前测得，避免报告自身改变统计值。

在仓库根目录只读确认当前文件状态：

~~~powershell
git status --short
~~~

观察到 ?? miniprogram/（该 worktree 中整个小程序目录为未跟踪目录）。审计前确认目标报告不存在；本次唯一写入路径为本报告。

在 miniprogram/ 下读取配置和关键调用链，并检查来源字段：

~~~powershell
Get-Content app.json
Get-Content project.config.json
Get-Content project.private.config.json
Get-Content app.js
Get-Content pages/today/index.js
Get-Content utils/catalog.js
rg -n 'subPackages|packOptions|bigPackageSizeSupport' app.json project.config.json project.private.config.json
rg -n 'BUNDLED_CATALOG|bundledCatalog|findRecipe|legacyRecipes|catalog-data|catalogApi|require' app.js pages/today/index.js utils/catalog.js pages/recipes/catalog-data.js
rg -n 'sourceUrl|imageUrl|legacyRecipes|photoLicense|imageLicense|license|licence|copyright|author|permission|授权|许可|版权' pages/recipes/catalog-data.js
~~~

文件数量、扩展名和字节使用 Get-ChildItem -LiteralPath . -Recurse -File 与 Group-Object Extension 汇总；媒体逐文件由 Node.js fs 读取，JPEG SOF 解析宽高，Node.js crypto 计算完整 SHA-256。目录计数由 require('./pages/recipes/catalog-data.js') 分别读取 recipes、legacyRecipes，并按 utils/catalog.js 的 ID→本地文件映射核对文件存在性。统计发现 151 个文件、2,187,979 B；媒体 15 个 JPG、1,359,833 B；active/legacy 分别为 15/14；本地封面引用 15/0；缺失映射 0、未引用媒体 0、重复 hash 0 组。上述 Node 检查通过 PowerShell here-string 输给 node - 运行，没有写出脚本或临时文件。

现有无依赖静态检查：

~~~powershell
node scripts/check.js
~~~

退出码 0，全部检查通过：18 个登记路由及资源齐全、4 个 tab 合法、57 个 JS 语法通过、未发现 wx 网络 API 或占位标记、216 个直接 WXML 绑定均能在 JS 中找到对应方法。该脚本结果是静态源码检查，不是小程序编译或运行结果。

另运行 Node 内联路径检查（内置 fs、path；以 PowerShell here-string 输给 node -，未生成文件）：检查 18 个页面的 JS/JSON/WXML/WXSS、4 个自定义 tab 文件、全目录 161 个字面量相对 require 目标、WXML/WXSS 字面量 src/url 路径，以及 active/legacy 封面映射。结果：缺失页面/模块/静态资源路径 0，未解析引用 0，WXML/WXSS 静态 src/url 引用 0，媒体未引用 0。JS 动态拼接路径以目录封面映射规则单独核对。

## 证据文件

- 目录及字段：pages/recipes/catalog-data.js
- 目录加载、封面映射、legacy 查找：utils/catalog.js
- 启动依赖：app.js、pages/today/index.js、app.json、custom-tab-bar/
- 包选项：project.config.json、project.private.config.json
- 媒体：pages/recipes/photos/
- 静态检查：scripts/check.js
