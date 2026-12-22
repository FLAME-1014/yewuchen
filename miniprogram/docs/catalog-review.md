# 食谱发现与分享独立复查

- 日期：2026-12-21（Asia/Shanghai）
- 范围：utils/catalog.js、utils/share.js、pages/recipes/**、pages/recipe/**、pages/shopping/**。
- 数据边界：仅读取随包目录和本机 wx Storage；本轮未调用线上数据服务，没有预览、上传或发布。

## 复查结论

本轮收口了搜索与筛选、空态、收藏、历史下架、近期记录、份数缩放、来源展示和分享白名单。目录查询统一按菜名、分类和食材（含额外必需食材）匹配，收藏只从在架目录返回；近期记录只显示已完成且仍在架的菜，未来记录和 legacy 菜不进入发现列表。

历史下架菜谱仍可回看原方、来源、步骤和份数缩放，但详情不再显示收藏、分享或「选它来记餐」写入口，页面逻辑也拒绝绕过 UI 的收藏/选餐调用。份数输入限制为 1–12 的整数，异常步进不会把用量写成 NaN。来源信息保留公开 source 和 sourceUrl，本机缓存或异常读取时仍可浏览离线目录。

分享 API 只编码公开菜谱 ID、目标份数、待买食材的名称/数量/单位、菜谱名称/份数说明和原方说明；已买食材、账号、令牌、生活记录、私有菜谱字段和外部照片 URL 均不会进入分享 payload。超过 4 个来源或过长路径会明确拒绝，避免生成无法由接收页回读的链接。分享采购页是只读视图，损坏参数不会写入本机记录。

## Impeccable 复查

已按 Impeccable Operate/native 复查口径和 craft-floor.md 检查狭屏、放大字号、触控与状态可读性：

- 狭屏：详情标题允许换行并与操作按钮换行布局；采购数量允许换行；列表和筛选使用流式布局；滚动内容为固定底部操作栏预留空间。
- 放大字号：状态文字提升到可读层级；标题、来源 URL、原方说明和长食材名均允许换行；空态与错误态保留下一步操作。
- 触控：页面内操作按钮和步进按钮使用至少 88rpx（约 44px）的高度；采购行使用 96rpx；减号、加号、已买勾选使用 CSS 图标，避免字符图标在字号变化时漂移。
- 状态：覆盖真实列表、搜索无结果、无收藏、无在架目录、存储警告、分享只读、损坏分享参数、已买折叠、历史下架和图片失败回退。
- 主题：新增样式只引用现有 --v4-* tokens，没有新增硬编码颜色、阴影或网络资源。

Impeccable context 已运行；detect --json 对本轮六个食谱/详情/采购 WXML/WXSS 文件返回 []。安装的 Impeccable launcher 不提供 audit 命令（调用结果为 Unknown command: "audit"），因此本轮没有伪造渲染评分；未能在本机获得开发者工具渲染截图时，响应式结论以源代码检查为限。

## 本地验证证据

- node --check：miniprogram/ 下全部 52 个 JavaScript 文件通过。
- node miniprogram/scripts/check.js：路由、页面资源、绑定、无网络调用和占位扫描全部通过；扫描 52 个 JS、21 个 WXML。
- node miniprogram/tests/run.js：22 passed，0 failed。
- node miniprogram/tests/catalog-share-hardening.test.js：6 passed，0 failed。
- 全部导出测试集合：48 passed，0 failed。
- 集成链路：8 项通过；账号 hardening：通过；transfer hardening：8 项通过；transfer：9 项通过。

微信开发者工具 CLI 位于 D:\微信web开发者工具\cli.bat，--help 返回成功。尝试 open --project ... --disable-gpu 时 IDE 报告服务端口关闭，要求在 IDE 的安全设置手动开启；本机 CUA 原生管道也不可用。因此本轮没有 IDE 编译、受限预览、真机或发布证据，且没有上传任何内容。
