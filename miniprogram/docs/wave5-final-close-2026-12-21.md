# Item32 Wave 5 最终集成收口

日期：2026-12-21（Asia/Shanghai）。来源工作区：C 盘 `miniprogram/`。本报告按当前源码重新执行检查，独立记录目录筛选提示、窄屏 WXML/WXSS、餐食门禁与 W3-C 备份隐私修复的收口结果；不把历史报告的结果外推到当前快照。

## 本波完成项

- 目录发现页在未选择手边食材时显示“未按食材筛选”，保留“查看所需食材”；只有完成食材筛选且食材齐全时才显示“可以做”和“食材已齐”。active/legacy、额外必需食材、时间筛选与排序规则保持不变。
- 主导航、食谱、发现、选菜、餐食、采购、烹饪、完成、健康历史、生活计划、账号、设置和资料工具相关 WXML/WXSS 做了窄屏收口：标题和长文本可换行，头部/动作区可折行，按钮保持至少 44px 触控尺寸，弹性子项允许收缩，清单/筛选/操作区避免横向溢出。
- 共享 `startCooking()` 现在校验清单键、名称/单位、bought 唯一性和完整购买状态，拒绝无效步骤游标、无有效选菜卡片和未来日期；已经开始的同餐恢复原步骤。`finishMeal()` 同样拒绝未来日期；重复 mealId 完成保持幂等，失败保留表单与原餐食阶段。
- W3-C P1 恢复标记语义已修复：目标三类资料均写入并严格回读成功时，即使 `committed` 标记写入抛错也返回已提交结果；目标未完整落盘则回滚并保留可重试标记。
- W3-C P2 备份隐私已修复：个人菜谱与草稿按明确字段白名单投影，顶层/嵌套未知字段、认证字符串、照片字节和本机照片路径不进入备份。照片文件按 owner 决议排除，并由资料页明确提示。
- W3-C P2 迁移重复已修复：life-v1 内完全相同的 series/occurrence 在预览时折叠并计入 duplicates；相同标识的不同内容仍按冲突处理。本机冲突继续保留，不静默覆盖。

## P1/P2 修复记录

| 等级 | 修复 | 证据 |
| --- | --- | --- |
| P1 | `startCooking()` 的共享采购门禁与未来日期门禁，防止从采购/其他调用路径绕过未买齐直接开做 | `tests/wave5-meal-core.test.js`、`tests/wave3-core-pages.test.js`、`tests/integration.test.js` |
| P1 | W3-C 复合恢复在提交标记写失败时的成功/回滚语义与可重试标记 | `tests/v41-wave3-transfer.test.js`、`tests/transfer-hardening.test.js` |
| P2 | 未选食材时发现页不再把“可查看所需食材”误称为“可以做” | `tests/catalog-discovery.test.js`（显式执行 4 项） |
| P2 | 个人菜谱/草稿备份过滤未知字段、认证信息、照片字节和本机路径 | `tests/v41-wave3-transfer.test.js`、`tests/transfer-hardening.test.js` |
| P2 | life-v1 完全相同的 series/occurrence 重复归并并计入摘要 | `tests/v41-wave3-transfer.test.js` |

## 本轮检查

以下均为 C 盘当前源码在 Node.js v24.15.0 下新执行的结果；未复用旧报告的回执。

| 命令 | 结果 |
| --- | --- |
| `node scripts/check.js` | PASS；18 个路由资源、4 个 tab 顺序、60 个 JS、21 个 WXML、219 个直接绑定，网络调用与占位标记扫描通过 |
| `node tests/run.js` | PASS：23 passed，0 failed |
| `node tests/integration.test.js` | PASS：8 项闭环 |
| `node tests/catalog-discovery.test.js` | 命令正常结束但文件导出用例；用显式 harness 执行，PASS：4 项 |
| `node tests/catalog-share.test.js` | 命令正常结束但文件导出用例；用显式 harness 执行，PASS：9 项 |
| `node tests/catalog-share-hardening.test.js` | PASS：6 passed，0 failed |
| `node tests/wave3-core-pages.test.js` | PASS：3 项 |
| `node tests/wave3-account-ui.test.js` | PASS：账号/菜谱/照片/草稿/设置错误态聚合回归 |
| `node tests/life-hardening.test.js` | PASS：20 passed，0 failed |
| `node tests/today-health-entry.test.js` | PASS：3 项 |
| `node tests/wave5-meal-core.test.js` | PASS：2 项 |
| `node tests/v41-wave3-transfer.test.js` | PASS：15 passed，0 failed |
| `node tests/transfer.test.js` | PASS：9 passed，0 failed |
| `node tests/transfer-hardening.test.js` | PASS：8 passed，0 failed |
| `node tests/storage-lifecycle.test.js` | PASS：50 passed，0 failed |
| 相关 `account-hardening.test.js` | PASS：账号请求、会话边界、本机草稿、照片失败回退聚合回归 |
| 相关 `onboarding.test.js` | PASS：12 passed，0 failed；Node 模拟 |
| 相关 `pages/life/tests/life.test.js` | PASS：11 项；Node 模拟 |
| 相关 `pages/life/tests/review.test.js` | PASS：3 项；Node 模拟 |
| 递归全部 JS 的 `node --check` | PASS：60/60，0 failed |

明确的失败分类为：本轮上述命令没有失败，因此没有需要按“真实回归 / 旧夹具 / 无关失败”拆分的失败项。Wave 5 餐食报告中为当前门禁而调整的直接调用夹具已保留在 `shopping-cooking.test.js`、`trends-today.test.js` 和 `wave3-core-pages.test.js` 的最小校正范围内；校正后主套件及定向回归均通过。

## C/F 同步与哈希核对

同步源为 C 盘 `miniprogram/`，目标为 `F:/AI/hmDevCode/yewuchen/miniprogram`。仅按相对路径增量复制非配置文件；`project.config.json` 和 `project.private.config.json` 始终不复制、不覆盖。目标独有文件保留。

收口前全树清单为 C 159 个文件、F 159 个文件，其中各含 2 个配置文件；非配置路径 C/F 各 157 个，初始缺失 0、SHA256 差异 0、目标独有 0。最终全树核对：C 非配置 158 个路径、F 非配置 158 个路径，缺失 0、SHA256 差异 0、F 目标独有 0。两份 project 配置均跳过，未复制或覆盖；目录筛选提示、窄屏 WXML/WXSS、餐食、W3-C 和本报告均包含在对应非配置相对路径中。报告自身未纳入初始逐文件清单，避免自指哈希；本报告已单独复制并校验 C/F SHA256。旧阶段报告的哈希清单与当前快照存在已记录差异，不能混用。

## 平台边界

DevTools Service Port 保持关闭；未启动微信开发者工具，未编译、预览、上传、审核、提交或推送。未验证微信平台真实渲染、真实沙盒文件选择/导出/读回、冷启动、物理多键存储原子性、真实账号/网络、真实设备、权限、暗色/大字号的设备表现或跨端实际互导。Node 测试、静态绑定扫描和 mock 存储只证明源码逻辑与静态约束，不能记为 DevTools 或真机通过。

本波收口结论限于当前 C 盘源码、Node 自动化、静态检查及 C→F 文件同步证据；完整微信运行时与设备验收仍保持未验证。
