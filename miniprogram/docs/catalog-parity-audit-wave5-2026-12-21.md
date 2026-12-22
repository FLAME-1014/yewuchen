# 微信小程序与 HarmonyOS V4.1 公共菜谱目录静态对照（Wave 5）

- 审计日期：2026-12-21（Asia/Shanghai）
- 范围：当前仓库中的配方记录、字段与调用路径；本报告只新增，不修改实现、目录数据、图片、测试、F 盘或运行服务。
- 结论状态：**记录内容 parity 已由静态数据比较确认；整体目录/运行时 parity 未宣称完成。**

## 事实

### 版本与记录内容

当前 5 份本机数据中，后端源 data/recipes.json、Web 离线包 web/src/data/recipes.offline.json、小程序 pages/recipes/catalog-data.js、HarmonyOS rawfile/recipes.offline.json、后端 dist/recipes.offline.json 均声明 contentVersion 2.0.0、updatedAt 2026-12-11。后端、Web、小程序、HarmonyOS 和 dist 的 recipes、legacyRecipes 两个数组各有 15 与 14 条，ID 唯一且分组和顺序一致。

逐条解析后，对 29 条记录按 ID 对齐并比较完整对象（含数组顺序和所有嵌套字段），backend/data/recipes.json 与上述四份离线副本的 recipes、legacyRecipes 均无字段差异。比较范围实际包含 id、name、category、difficulty、mealSlots、servings、timeMinutes、ingredients 的 name/quantity/unit、steps、source、sourceUrl、imageUrl、cover、ingredientNotes、extraIngredientNames，以及各条实际存在的可选字段；这不是只按菜名判断等价。discoverRule 和 filterRule 也与后端源相同。

下面用 B=breakfast、L=lunch、D=dinner 表示餐次；份数是记录原值。JSON 路径使用后端及小程序公共包相同的数组索引；行号是 ID 所在行，可直接定位对象。

| 分组 / 索引 | ID / 名称 | 分类 | 餐次 | 原方份数 | 食材 / 步骤数 | JSON 路径；backend 行 / miniprogram 行 |
|---|---|---|---|---:|---:|---|---|
| active 0 | tomato-noodle / 西红柿鸡蛋挂面 | 主食 | B/L/D | 1 | 5 / 5 | $.recipes[0]；19 / 89 |
| active 1 | spinach-egg / 菠菜炒鸡蛋 | 炒菜 | L/D | 1 | 5 / 4 | $.recipes[1]；80 / 150 |
| active 2 | microwave-egg-custard / 微波炉鸡蛋羹 | 蒸菜 | B/L/D | 1 | 3 / 4 | $.recipes[2]；129 / 199 |
| active 3 | mapo-duck-egg / 麻婆豆腐（咸鸭蛋版） | 烧菜 | L/D | 1 | 8 / 5 | $.recipes[3]；172 / 242 |
| active 4 | onion-egg / 洋葱炒鸡蛋 | 炒菜 | L/D | 1 | 6 / 3 | $.recipes[4]；245 / 315 |
| active 5 | zucchini-egg / 西葫芦炒鸡蛋 | 炒菜 | L/D | 2 | 3 / 4 | $.recipes[5]；298 / 368 |
| active 6 | braised-melon / 红烧冬瓜 | 烧菜 | L/D | 1 | 10 / 5 | $.recipes[6]；343 / 413 |
| active 7 | snow-peas-sausage / 荷兰豆炒腊肠 | 炒菜 | L/D | 1 | 4 / 4 | $.recipes[7]；424 / 494 |
| active 8 | butter-shrimp / 黄油煎虾 | 海鲜 | L/D | 1 | 7 / 4 | $.recipes[8]；471 / 541 |
| active 9 | sweet-tomato / 糖拌西红柿 | 凉菜 | L/D | 2 | 2 / 3 | $.recipes[9]；536 / 606 |
| active 10 | pepper-lotus / 小炒藕丁 | 炒菜 | L/D | 2 | 5 / 4 | $.recipes[10]；572 / 642 |
| active 11 | blanched-choy / 白灼菜心 | 蔬菜 | L/D | 2 | 6 / 4 | $.recipes[11]；628 / 698 |
| active 12 | ham-onigiri / 火腿饭团 | 主食 | B/L/D | 2 | 4 / 4 | $.recipes[12]；691 / 761 |
| active 13 | corn-ribs-soup / 玉米排骨汤 | 汤 | L/D | 3 | 8 / 5 | $.recipes[13]；742 / 812 |
| active 14 | shredded-cabbage / 手撕包菜 | 炒菜 | L/D | 2 | 12 / 4 | $.recipes[14]；816 / 886 |
| legacy 0 | tomato-egg / 番茄炒蛋 | 炒菜 | L/D | 1 | 2 / 4 | $.legacyRecipes[0]；902 / 972 |
| legacy 1 | tomato-tofu-soup / 番茄豆腐汤 | 汤 | L/D | 1 | 2 / 4 | $.legacyRecipes[1]；933 / 1003 |
| legacy 2 | garlic-greens / 蒜蓉青菜 | 素菜 | L/D | 1 | 2 / 4 | $.legacyRecipes[2]；964 / 1034 |
| legacy 3 | egg-fried-rice / 蛋炒饭 | 主食 | B/L | 1 | 3 / 4 | $.legacyRecipes[3]；995 / 1065 |
| legacy 4 | steamed-egg / 蒸水蛋 | 蒸菜 | B/D | 1 | 2 / 4 | $.legacyRecipes[4]；1031 / 1101 |
| legacy 5 | cucumber-salad / 拍黄瓜 | 凉菜 | L/D | 1 | 2 / 4 | $.legacyRecipes[5]；1062 / 1132 |
| legacy 6 | potato-shreds / 清炒土豆丝 | 素菜 | L/D | 1 | 3 / 4 | $.legacyRecipes[6]；1093 / 1163 |
| legacy 7 | mushroom-greens / 香菇油菜 | 素菜 | L/D | 1 | 3 / 4 | $.legacyRecipes[7]；1129 / 1199 |
| legacy 8 | tofu-braise / 家常豆腐 | 家常菜 | L/D | 1 | 3 / 4 | $.legacyRecipes[8]；1165 / 1235 |
| legacy 9 | chicken-mushroom / 香菇鸡丁 | 肉类 | L/D | 1 | 3 / 4 | $.legacyRecipes[9]；1201 / 1271 |
| legacy 10 | pork-pepper / 青椒肉丝 | 肉类 | L/D | 1 | 3 / 4 | $.legacyRecipes[10]；1237 / 1307 |
| legacy 11 | beef-noodle / 番茄牛肉面 | 主食 | B/L/D | 1 | 4 / 4 | $.legacyRecipes[11]；1273 / 1343 |
| legacy 12 | shrimp-egg / 虾仁蒸蛋 | 蒸菜 | B/D | 1 | 3 / 4 | $.legacyRecipes[12]；1315 / 1385 |
| legacy 13 | corn-peas / 玉米炒豌豆 | 素菜 | L/D | 1 | 3 / 4 | $.legacyRecipes[13]；1351 / 1421 |

### 分类、单位、来源注记与配方语义

- active 配方共 88 个定量 ingredient、62 步；legacy 共 38 个定量 ingredient、56 步。ingredient 对象的名称、数量、单位和次序，以及 step 文本和次序，均逐对象相同。active 当前单位集合为 把、个、克、毫升、盒、枚、瓣、片、颗、根、粒、段；legacy 单位集合为 个、块、克、瓣、碗、根、朵。未把名称相似或单位换算当作等价。
- 15/15 active 有 source、sourceUrl、imageUrl、cover；sourceUrl 和 imageUrl 均是配方记录的字段值，cover 字符串为 recipe-photos/<id>.jpg。14/14 legacy 有 source，但无 sourceUrl、imageUrl、cover。各自每条 source 原文在四个包中一致；active 的 ingredientNotes 为 12/15 条、extraIngredientNames 为 9/15 条，legacy 两字段均无值，字段和值也都逐条相同。
- 例：tomato-noodle 的 $.recipes[0].ingredients 是定量采购配方；$.recipes[0].ingredientNotes[0] 保留挂面范围、鸡蛋数量及可选调味；$.recipes[0].extraIngredientNames 含 鸡蛋、酱油、葱、大蒜、青椒。corn-ribs-soup 的 $.recipes[13].extraIngredientNames 含 排骨，ingredientNotes 保留 500–800 克原方范围。两类附注不是同义字段：extraIngredientNames 参与必需食材匹配，ingredientNotes 用于展示范围/适量/可选说明；比较中两者分别核验。
- backend/data/recipes.json:4 的根 note 称 active 食谱和成品照片来自固定 HowToCook 原文并提到仓库 Unlicense；Web/小程序/Harmony 的根 note 是离线包说明，故根 note 字符串并不相同。这是包级描述差异，不是任一菜谱 source 注记差异。

### 同源、同版本、运行时与旧报告

- 就当前静态记录而言，结论为**相同版本、相同记录内容、相同排序**；不是仅仅名称或大致字段相似。backend/scripts/content.cjs:129–143 把 backend source 的 discoverRule、filterRule、recipes、legacyRecipes 写入离线包；:301–310 中 build/check 明确写入或检查 backend/dist 与 Harmony rawfile。Web、小程序离线文件声明 generatedBy 为该脚本，并精确匹配源内容，但脚本当前 build/check 路径没有覆盖 web/src/data 或 miniprogram/pages/recipes/catalog-data.js，所以这些副本的历史生成过程不能由当前脚本单独证明。
- HarmonyOS Catalog.ets:9–27 从 rawfile/recipes.offline.json 读取，校验 active 和 legacy、字段及 ID 唯一性；Recipes.ets:26–36 定义两组记录共用字段。CatalogSync.ets:282–310 会先返回已安装目录，否则回退随包内容；之后可向设置的 endpoint 请求 manifest。故本报告确认 Harmony 随包基线与小程序离线包相同，不确认某台设备当下展示的是内置包还是另一个服务版本。
- backend/CONTRACT.md:1,25–31 区分固定的内容版本 2.0.0 与按 snapshot 字节计算的 catalog revision。backend/server.cjs:160–182 对当前 active snapshot 做列表/发现；:194–200 按 ID 查详情。backend/lib/catalog-release.cjs:38–49,77–110 显示运行时发布会受授权记录、撤回与私有发布指针影响。因此 backend/data/recipes.json 和本地 offline packs 一样，不足以证明运行中的公共发布快照也刚好有同样 15+14 条；本次没有读取 API/私有发布状态。
- 微信侧 miniprogram/utils/catalog.js:6–110 仍声明一份 4 条 synthetic fixture，但它不是当前默认公共目录：:170–180 的 bundledCatalog() 读取 pages/recipes/catalog-data.js；:183–191 的 loadCatalog() 先取该正式随包目录，旧合成缓存不符合 catalog-release 条件时会被正式包替换。miniprogram/docs/v41-parity-2026-12-21.md:25 和 v41-phase-close-2026-12-22.md:219 把当前目录称作 4 条合成菜/少量本地合成菜，与当前源码事实冲突；feature-map.md:3,13 已写成 2.0.0、15 active+14 legacy。旧结论需要后续文档 owner 复核和修订，不能据旧句否定当前数据。

## 发现、影响与建议

最高的内容核对结果是：**29 道记录没有发现 ID、分类、餐次、份数、ingredient/unit、步骤、source 或注记的跨包缺项。** 小程序菜单目录也不会把 14 条 legacy 混入 active 发现：miniprogram/utils/discovery.js:10–20 对 catalog object 只取 recipes；Harmony 的 RecipeDiscovery.ets:12–35 和 backend/lib/discover.cjs:60–98 也只接收 active recipes。detail/按 ID 查询才包括 legacy，符合旧菜回看方向。

发现一个较小、但实际可见的“可做状态”歧义（P2）：当小程序未选择任何已有食材时，utils/discovery.js:18–29 给每条匹配的 missing 都返回空数组；pages/discovery/index.js:31–34 因而把它们全放进 canMake。模板 pages/discovery/index.wxml:9 把分组标题显示为“可以做”，但单条仍显示“查看所需食材”（由 hasIngredients 控制）。这和 backend discover 的 ready（无食材时为 false，CONTRACT.md:50–56）以及 Harmony Index.ets:1045–1050 的单一“匹配食谱/查看所需食材”表达不完全一致，可能让用户把“尚未核对食材”误读成“已经备齐”。有选中食材时，三个实现都把 extraIngredientNames 纳入匹配；按当前源码静态口径，没有发现遗漏 extra 的跨端差异。

建议的新 task spec：修正食材发现未选任何食材时的状态分组，使列表不把结果标题成“可以做/已备齐”，并保持已选择食材时对 missing、extraIngredientNames 和时间限制的行为。唯一写入边界：miniprogram/pages/discovery/index.js、miniprogram/pages/discovery/index.wxml、miniprogram/tests/catalog-discovery.test.js。验收要求：零已选食材时所有结果表达为待查看所需食材；有食材且全部命中时才标“食材已齐”；部分命中继续列出缺料；时间上限、active/legacy 范围不变；相应 Node 回归通过。此次审计未实施该修复。

维护建议：为减少下一轮再出现旧目录判断，协调 miniprogram/docs/v41-parity-2026-12-21.md:25 与 v41-phase-close-2026-12-22.md:219 的 owner 核查更新；给 backend/scripts/content.cjs:301–310 的离线包一致性检查补充 Web/小程序目标，或在报告中持续区分“字段内容相同”和“当前生成链已检查”。本轮不会扩改这些既有文件。

## 无法验证与证据层级

- **本机静态文件证据**：证明被读取的 source/pack 字节中实际字段和值及其相互关系；无法代表生产服务、手机已安装缓存或微信运行时当前状态。
- **backend public runtime**：没有启动网络服务、调用 API 或读取运行中发布指针/审核状态；线上/实际公共快照的数量、revision、撤回与审核后字段是否恰为当前源包，无法验证。
- **HarmonyOS runtime**：只静态检查内置 pack 与同步源码，没有 DevEco 构建、设备或真实 endpoint 体验；当前设备实际选择的 catalog 版本无法验证。
- **小程序平台**：只读源码，不运行 DevTools、服务或 GUI；页面实际渲染、微信运行时状态及平台交互未验证。当前报告不把源码比较写成测试/真机通过。
- **图片与授权**：本轮没有读取、下载或比较任何图片字节。按 owner 说明，本机菜谱图片已获授权；这属于 owner 层级说明。仓库 source/sourceUrl/imageUrl 和整体 Unlicense 注记属于来源/仓库陈述；上一份 miniprogram/docs/v41-package-and-license-addendum-2026-12-21.md:54,58–62 记录了仓库副本哈希一致及其局限，并指出目录没有逐图授权字段，缺少逐图作者/许可链证据。它们不互相替代；本报告不能对 15 张图逐张给出许可结论，也不推断没有授权。

## 本轮检查与文件边界

审计阶段用本机 Node.js 内置 fs 解析指定 JSON 和 CommonJS 数据文件，按数组及 ID 逐字段比较并统计上表；辅以源码行定位和只读检索。当时没有运行测试、构建、网络服务或 DevTools，也没有请求图片 URL；以下 P2 跟进属于之后的独立工作。

## 2026-12-21 P2 修复跟进

### 复现与处理

通过 Node 加载发现页的真实 findRecipes 方法，在无食材选择、不限用时时复现：4 道随包 active 样例全部进入 canMake，missing 为 0，所有结果的 hasIngredients 都为 false；模板却无条件把该组标题显示为“可以做”，行内显示“查看所需食材”。这确认了分组标题会暗示未核实的备料状态。契约中 ready 要求存在筛选且食材全部命中；HarmonyOS 对未选食材的结果只表述为可查看所需食材。

修复只让发现页分组标题反映当前食材筛选状态：选了食材时继续显示“可以做”并保留“食材已齐”；未选食材时显示“未按食材筛选”，每道菜仍提示“查看所需食材”。食材匹配、缺料计算、时间过滤和只查 active 菜谱的规则没有改变。

### 验证与同步

新增的定向回归通过页面真实分类方法检查无选择、选中后齐料/缺料、额外食材、15 分钟上限及不混入 legacy；并检查 WXML 对应状态文案。已逐项执行 tests/catalog-discovery.test.js 导出的回归用例，并运行 node tests/run.js 与 node scripts/check.js，结果见本次交付说明。未运行微信开发者工具或真实设备，因此页面真实渲染及设备行为仍未验证。

四个受影响文件（发现页 JS/WXML、定向测试和本报告）已同步至 F:/AI/hmDevCode/yewuchen/miniprogram 对应路径并逐文件校验 SHA256；未覆盖目标目录独有文件，也未改动两份 project.config.json。
