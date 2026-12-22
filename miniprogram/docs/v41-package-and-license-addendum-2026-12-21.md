# 小程序包体与图片许可补充核查（2026-12-21）

本文件只补充 [上一轮离线目录与包体报告](v41-package-audit-2026-12-21.md)，未访问任何菜谱图片站点或图片 URL，未下载图片，也未编译、预览或上传小程序。以下文件字节均指本地磁盘原始字节；没有 DevTools 实际打包输出时，不称为微信包体大小。

## 结论

微信当前官方文档写明：主包/单个分包各不超过 2M；全部分包合计不超过 30M，服务商代开发的小程序合计不超过 20M。当前 app.json 未声明 subPackages，故源码配置没有分包；项目包选项的 packOptions.ignore/include 均为空。上一轮报告的 15 张 active 菜谱 JPEG 原始总量为 1,359,833 B，按官方上限的十进制名义换算，相当于单包 2M 的 68.0%、普通总包 30M 的 4.53%，服务商总包 20M 的 6.80%。

官方页面使用 M/MB 文案，但所查页面未给出 M 与字节的换算口径，也未说明 DevTools 统计值的逐字节计算公式；若用 1 MiB=1,048,576 B 作为另一种参照，以上分别约为 64.8%、4.32%、6.48%。这些只是素材原始字节与名义阈值的算术比值，不能证明编译后的主包或全包达标。上一轮测得的运行目录粗分为 1,865,812 B（118 个文件），按十进制 2M 是 93.3%；它同样只是源码/资源目录估算，不包括微信实际打包选择、转换及压缩结果。

目前不建议把这 15 张封面移到分包：食谱列表 pages/recipes/index 是 tabBar 页面，列表、推荐及筛选会使用随包封面；官方打包原则要求 tabBar 页面在主包，且一个分包不能使用另一个分包的资源。若要维持当前目录离线浏览能力，封面需要留在主包可访问范围。运行目录估算已接近单包名义上限，因此实际是否需要分包只能由 DevTools 编译结果判断；若主包超限，优先评估可独立隔离的低频非 tab 页面和依赖，不把封面单独挪包当作已验证方案。

## 官方文档实时核对

2026-12-21 通过 PowerShell Invoke-WebRequest 直接读取微信官方域名页面，响应均为 HTTP 200。Context7 对“微信小程序开发文档”未返回可用文档库，因此按要求直接读取 developers.weixin.qq.com 官方页面。以下“查询日期”均为本次实时查询日；“页面编辑日期”取页面可见的最后编辑日期。

| 官方页面标题 | 页面编辑日期 | URL | 查询日期 |
| --- | --- | --- | --- |
| 分包加载 | 2026-06-16 | https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html | 2026-12-21 |
| 使用分包 | 2026-07-28 | https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages/basic.html | 2026-12-21 |
| 独立分包 | 2026-07-28 | https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages/independent.html | 2026-12-21 |
| 代码包体积优化 | 2026-06-16 | https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/start_optimizeA.html | 2026-12-21 |
| 项目配置文件 | 2026-11-11 | https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html | 2026-12-21 |

核对到的规则与本项目影响：

- 分包加载页给出的总量是常规项目 30M、服务商代开发项目 20M；单个分包和主包各不超过 2M。当前账号/项目是否落入服务商代开发类别，不能从这些源码配置推断。
- 使用分包页说明主包放默认启动页、TabBar 页及各分包共用资源/JS；tabBar 页面必须在主包。subPackages 配置路径外的目录会打进主包。packageA 不能 require packageB 的 JS、不能引用 packageB 的模板或资源，但可使用主包和自身资源。
- 代码包体积优化页说明代码包下载时使用 ZSTD 压缩；图片、音频、视频和字体等资源占包体较多且通常较难进一步压缩。除工具默认忽略或显式忽略的文件外，工程目录文件会进入代码包；packOptions.ignore 可排除文件，packOptions.include 强制带入且优先级高于 ignore。该页未给出把本地磁盘字节直接换算为 DevTools 包体的公式。
- 项目配置文件页说明 packOptions.include/ignore 的作用，并说明 setting.bigPackageSizeSupport 只把开发者工具预览及真机调试时主包/分包的体积上限调整到 4M（小程序）。当前 project.private.config.json 中该值为 false；即使开启也不能当作正式上传上限。

## 15 张 active 图片逐项核对

catalog-data.js 中 15 条 active 记录的 cover 均按 recipe-photos/<id>.jpg 命名；utils/catalog.js 将其映射为 /pages/recipes/photos/<id>.jpg。表中列出仓库相对文件路径、两个目录 URL 字段、逐文件字节及 SHA-256。source 字段取值为 S0 或 S1：S0 是“HowToCook 社区 · 配方整理及原文成品图；用时为估计值。”；S1 是 S0 后追加“人份按整锅分食估算。”。所有记录均没有 license/licence、照片作者或授权字段，逐图许可状态记为“未确认”。

| 菜谱 ID | 本地文件 | 字节 | source | sourceUrl | imageUrl | license | SHA-256 |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| tomato-noodle | pages/recipes/photos/tomato-noodle.jpg | 90,222 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2/tomatoNoodle.jpg | 未确认 | 61196d298dbf7341227f8e545404d95f326ed4d4ec022841e1636fda2c664ddd |
| spinach-egg | pages/recipes/photos/spinach-egg.jpg | 110,741 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B.jpg | 未确认 | 46fa43f8b644b5879ca2ff46e713747ba0248fb948e7967abf2e9e92373ca9cd |
| microwave-egg-custard | pages/recipes/photos/microwave-egg-custard.jpg | 105,022 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E9%B8%A1%E8%9B%8B%E7%BE%B9/%E5%BE%AE%E6%B3%A2%E7%82%89%E9%B8%A1%E8%9B%8B%E7%BE%B9.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E9%B8%A1%E8%9B%8B%E7%BE%B9/%E5%BE%AE%E6%B3%A2%E7%82%89%E9%B8%A1%E8%9B%8B%E7%BE%B9.jpg | 未确认 | 129f4c652ed3c92d2709660eef533d2179a90935264a3cb9ef26a56099489037 |
| mapo-duck-egg | pages/recipes/photos/mapo-duck-egg.jpg | 106,169 | S1 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90/1.jpeg | 未确认 | 9116a586be7518b30b1dc698b6af727558b706961f2396410892376e174160a1 |
| onion-egg | pages/recipes/photos/onion-egg.jpg | 88,379 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B/1.jpeg | 未确认 | 53bfd424f142085c91a70e4f8291d77839b834dd20a131b4c7c1d305baba4f18 |
| zucchini-egg | pages/recipes/photos/zucchini-egg.jpg | 43,992 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B.jpeg | 未确认 | 65c260e319c1d2d79dc633bf5740945d7f3a98f3f0431537c10346e5c67e97e5 |
| braised-melon | pages/recipes/photos/braised-melon.jpg | 63,187 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C/2.jpeg | 未确认 | 99f987879ab5081a5ba7b63f64828e09f7277634f44fdf12aa92f6a8c15ddb72 |
| snow-peas-sausage | pages/recipes/photos/snow-peas-sausage.jpg | 24,940 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0/1.png | 未确认 | f0c7abe729d1b8f8934c33e2dce2dbca52fd0e476e9d365a439fa569f7061c46 |
| butter-shrimp | pages/recipes/photos/butter-shrimp.jpg | 199,579 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/aquatic/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/aquatic/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE.jpg | 未确认 | b6d71eb98f20a7cae551a23809e3dba7bb6e51269284ae8dfb7a2013bae42c26 |
| sweet-tomato | pages/recipes/photos/sweet-tomato.jpg | 67,600 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF/%E7%81%AB%E5%B1%B1%E9%A3%98%E9%9B%AA.jpg | 未确认 | ff115a05e04604efaabbb95bca1df99cc962424e778464e6874573be1664bec8 |
| pepper-lotus | pages/recipes/photos/pepper-lotus.jpg | 98,560 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81.jpg | 未确认 | b4d788c43bfaf6fc61ccd462a4d3b76c817b3861760172f9574cfe6d4c688d24 |
| blanched-choy | pages/recipes/photos/blanched-choy.jpg | 31,029 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83.jpg | 未确认 | a46fa23f4c1003ace7dc9f8df4ef85e2dcf0e1ac1fc63e76a4a9f323f327c7da |
| ham-onigiri | pages/recipes/photos/ham-onigiri.jpg | 82,100 | S0 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2/%E9%A5%AD%E5%9B%A2.png | 未确认 | 49cad3eee1c6576ebad8120ae88a9026acc524614f0e7d4f513cd4301090af1e |
| corn-ribs-soup | pages/recipes/photos/corn-ribs-soup.jpg | 163,344 | S1 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/soup/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/soup/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4.jpeg | 未确认 | a37eb6513bc6ccba61fa01c4d45e16cbab76fc22f34c68eb38a85ad07f371f35 |
| shredded-cabbage | pages/recipes/photos/shredded-cabbage.jpg | 84,969 | S1 | https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C.md | https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C/4.jpeg | 未确认 | 3a041cb08b2fc9e173b92e146ba87636fa18023ee3cca5db4aa83470bf4ab39a |

逐项复核结果：15/15 local cover 路径存在、source/sourceUrl/imageUrl 均非空；目录没有 photoLicense、imageLicense、license/licence 或等价照片授权字段；15 个 SHA-256 互不重复。所有 active 图片在当前仓库的 miniprogram、HarmonyOS、Android 与 Web 目录副本的 SHA-256 相同，这证明仓库内副本字节相同，不证明它们与 imageUrl 指向的上游原图相同。本次未请求 imageUrl 或 sourceUrl。

## 仓库内来源与授权证据边界

可追溯线索：每条 active 记录的 source 字段把内容描述为 HowToCook 社区配方及原文成品图；sourceUrl 和 imageUrl 都固定到提交 58c1b9af7900a9489c340bca39ef94a9a62314b1。backend/data/recipes.json 的 note 与 backend/README.md 另有“15 道在架菜谱及其成品照片来自同一 HowToCook 原文、仓库许可 Unlicense”的整体书面陈述。因此来源路径和仓库对整体来源/许可的陈述存在，不能说仓库完全没有相关文字。

逐图授权仍记为未确认：上述是仓库级陈述和路径声明，不含这 15 张本地 JPEG 对应的上游 Git blob/SHA 对照、每位照片贡献者的许可记录或逐图审核结论；catalog-data.js 也没有相应字段。backend/config/howtocook-rights.json 只有一条 approved 记录，针对西红柿豆腐汤羹及其 1.jpeg，并引用 PR #947；它不是这 15 张图片的逐图授权记录。backend/config/howtocook-rights.example.json 的模板要求 recipePath/recipeBlob、imagePath/imageBlob、reviewer/reviewedAt，并分别记录 recipeRights 与 imageRights 的 license、basis、attribution、reference，许可文件还可用 licensePath/licenseBlob 固定。

需要 owner 提供或书面确认：对这 15 个 sourceUrl/imageUrl 对应条目逐张给出适用许可、照片作者/贡献者、授权依据与可核对的永久凭据；提供对应的原图路径及 Git blob/SHA-256，并确认本地文件哈希与上游图像字节的关系；若依赖仓库 LICENSE，提供该固定提交下 LICENSE 的 blob 及其对这些照片贡献者的适用依据。owner 也需确认 backend README 和 recipes.json 的整体 Unlicense 陈述是否被视为足以覆盖这 15 张照片的正式分发依据。完成这些核对前，逐图 license 仍为未确认。

## 分包判断与未能由静态值推出的事项

1. 当前没有 subPackages；因此源配置中的 18 个路由都在主包范围。食谱列表是 tabBar 页，封面由本地目录提供并用于列表/推荐展示。把封面挪入分包会与官方 tabBar 主包和跨分包资源规则冲突，无法据此保证当前离线浏览不变。
2. 1,359,833 B 是 JPG 文件字节总和，约占名义单包上限的三分之二。即使只看图片也不能判断主包总量；运行代码、页面模板、样式、共享模块、配置和工具最终决定的文件集合都未由实际 DevTools 编译统计。
3. 不能从这些比值判断正式上传是否超过单包 2M，不能判断所有分包合计是否低于 20M/30M，也不能把 ZSTD 下载压缩、磁盘文件字节或 project.private.config.json 的调试开关互相替代。当前服务商分类也未知。
4. 按任务给定环境，DevTools Service Port 关闭且 GUI bridge unavailable；没有尝试启动 DevTools，没有编译、预览或上传。实际包体测量仍待具备可用 DevTools 工程的 owner 在工具内执行并记录主包、各分包和总量。

## 本次命令与检查范围

- 读取 miniprogram/docs/v41-package-audit-2026-12-21.md，复用其中明确标为磁盘源码/资源的目录与 15 图字节统计；读取 miniprogram/app.json、project.config.json、project.private.config.json、utils/catalog.js 与 pages/recipes/catalog-data.js，确认当前路由、分包、打包选项及 cover 映射。
- 用 rg 在当前仓库查找 HowToCook、rights/license、照片作者/来源及授权记录；读取 backend/config/howtocook-rights.json、backend/config/howtocook-rights.example.json、backend/data/recipes.json、backend/README.md，区分仓库整体陈述与逐图记录。
- 用 Node.js 内置 fs/path/crypto 逐条读取 15 张本地图片并计算 SHA-256；对照 app/entry/src/main/resources/rawfile/recipe-photos、android/app/src/main/assets/recipe-photos、web/src/assets 的同名文件哈希。未访问任何上述 imageUrl/sourceUrl。
- 用 PowerShell Invoke-WebRequest -UseBasicParsing 实时读取本文件所列 developers.weixin.qq.com 页面，读取页面标题、编辑日期、限制和打包规则。Context7 resolve 返回 “No libraries found for 微信小程序开发文档”，随后直接核查微信官方页面。
- 没有运行 DevTools 编译、源码测试或构建。写入范围仅为本补充报告；未修改 package audit 主报告、源码、图片、配置或其它文件。
