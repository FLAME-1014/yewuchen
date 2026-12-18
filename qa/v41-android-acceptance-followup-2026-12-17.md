# V41-AND-08 Android 候选包设备验收（部分完成）

状态：**部分完成，不满足 Android 试用准入。** 本轮核验了当前 APK 在专用 API 35 AVD 上的来源与安装回读，观察个人菜谱列表、旧字段详情和编辑表单，并检查 360dp 深色 1.3 倍字号下表单滚动。UI 保存和重开、真实导入与照片失败重试、登录来源返回、数据恢复以及完整响应式矩阵均未完成。本报告不把未执行项目列为通过。

## 候选与设备

- 基线 HEAD：`ebdece60a42bf8898b679efbe20715c6373936e0`。工作树同时有中控对推进计划、试用卡、QA 索引和候选索引的未提交修改；本轮未触碰这些共享文件。
- APK：`android/app/build/outputs/apk/debug/app-debug.apk`，12,635,542 bytes，SHA-256 `4d85516f4c6bfb511aa74c610c05ab9ea64e9b77d361ee150da2463440b76f97`。专用 AVD `v41_g_refine`、API 35、serial `emulator-5554` 上安装后回读 SHA 与磁盘包一致（`android/.gradle/v41-and08/installed.apk`）。启动时确认该专用身份后清理 app data 并安装候选。
- 来源脚本逐项核对 `android/app/src` 的 103 个来源清单文件与 5 个 Gradle 构建输入的路径、大小、SHA-256，均匹配；实际 app/src 文件集合恰为该 103 项。清单 SHA-256 为 `d4dab5672a8f7e79d9960fa9ee310c3f7f4ad5b327e9f42c83abef93763384c3`，安装记录在忽略目录 `android/.gradle/v41-and08/install.json`。本轮未因候选输入未变而重复完整构建和 JVM 检查；引用 [07 报告](v41-android-next-integration-2026-12-17.md)仅限其记录范围。
- 新设备证据位于忽略目录 `android/.gradle/v41-and08/shots/`；扩展名统计为 23 PNG、23 XML、23 JSON，另有 `evidence-index.json` 为每屏列出 PNG/XML/JSON SHA-256。该证据集绑定上述 APK。所有检查脚本和服务只位于相同忽略目录。

## 已有实测与问题

隔离联调服务使用真实只读 backend 代码 `backend/server.cjs`，只绑定 `127.0.0.1:30181`；私有数据和目录分别隔离于 `android/.gradle/v41-and08/isolated/private`、`isolated/catalog`，上游同步关闭。不访问 `backend/data/private`、真实账号或真实照片。接口 seed 行与 app UI 请求在 `requests.log` 中分开标为 seed/app；真实 UI 注册请求曾返回 201，随后列表请求返回 200。原 QA 账号密码仅在首次服务进程的内存随机生成，进程重启后无法恢复，所以未继续使用原账号凭证。之后一次成功的虚构注册结果没有可确定回收的明文密码；设备和隔离数据的清理状态见下文。

| 场景 | 结论与证据 |
|---|---|
| G03 旧字段私有菜谱详情 | **观察到 P2 候选体验差异。** UI 展示缺失餐次/难度，步骤详情可读。底部“加入采购”呈实心主按钮，“编辑菜谱”是次级文字操作；批准稿 `design/v4/quiet/personal-recipes-flow.js` 的 `detailView()` 将 `编辑菜谱` 用 primary 样式、删除用 secondary 样式。当前 Android `AppScreens.kt` 的 `PrivateRecipeDetailScreen`（约 1261 行）反而把采购设为 PrimaryAction、编辑设为 TextAction。修改私有菜谱入口层级因此低于正式 G 稿；可绕行点击编辑，不阻断流程。由原 Android owner 决定并修复。证据 `G03.png/xml/json`、`G04.png/xml/json`。 |
| 列表和手动编辑表单 | 已查看虚构服务账户内列表及新建编辑表单；证据 `G11-list`、`G12-manual`。仅手动新增表单和字段布局，不代表保存成功。 |
| G20–G24，360dp / 深色 / 字号 1.3 | **局部检查完成。** AVD 设为 720x1560 px、320 dpi、font_scale 1.3、night yes，逻辑宽约 360dp。`G20–G23` 检查菜名/分类、份数/时间、难度/餐次、照片、食材和向下滚动；`G24` 点击添加步骤后显示步骤字段及“小节名（可选）”；`G24C` 显示两步、小节输入提示和保存/取消动作。实图观察可继续纵向滚动，保存和取消在可滚页面末段可达。此范围未发现明确遮挡，但非完整布局验收，也未保存表单。 |
| IME、表单焦点和 TalkBack | 注册页 `R01-register` 实图/XML 显示确认密码框获得窗口焦点且软键盘出现。TalkBack 服务曾成功启用，`dumpsys accessibility` 报告 Bound service 为 `Service[label=TalkBack, feedbackType[FEEDBACK_SPOKEN,...]`；这是服务可运行证据。**没有实际录听 TalkBack 播报或实测辅助焦点顺序**，所以读屏没有通过结论。XML 标签和 EditText focused 状态只作附证，不能替代语音验收。 |

## 未完成矩阵

| 范围 | 状态 |
|---|---|
| 元数据/小节 UI 编辑 → 保存 → 返回列表/重开验证；旧无字段数据经 UI 保存；未保存取消/返回保护 | 未测闭环。旧字段记录仅由隔离接口 seed 后作为详情只读观察；新手动草稿未提交。 |
| 真实 Backend 导入流程与分节往返 | 未测。隔离服务内有导入 fixture 路由，但没有完成 app UI 请求/草稿核对/确认写入链路；不得写作真实后端导入通过。 |
| 照片候选取消、选择器、照片失败重试不重复创建 | 未测。代理的 503 注入逻辑没有被已提交菜谱的 UI 上传请求触发；未进入系统相册。 |
| 401 后重新登录及来源页面返回 | 未测。代理 401 路由未触发，没有来源返回结果。 |
| 390dp 常规字号、420dp，深浅主题完整矩阵；长文本详情/IME 遮挡与返回焦点；TalkBack 实际朗读 | 未完成。390dp 页面只在任务执行需要的较大设备覆盖宽和 320dpi 下局部查看；非基线常规密度场景。长文本准备项未打开检查。 |
| 强停重启续做、完成幂等、D 状态删除/草稿重建/日历弹层；E v1/v2 恢复、写入失败重试和提醒实例竞争 | 未测。07 匿名烹饪冒烟不包含中断恢复；不引用旧包结果关闭当前候选场景。 |
| Health Connect、真实通知送达、实体设备 | 当前环境不覆盖；保留独立设备验收。 |

准确报告的当前确认问题只有上述 P2 候选详情主次层级差异；未确认 P0/P1。任务仍未达到设备验收准入，Web、HarmonyOS、Backend 和候选共享索引由各自 owner/中控回报，不从本 Android 结果推断跨端完成。

## 证据与清理

主要图像与机器可读节点留在 `android/.gradle/v41-and08/shots/`；`evidence-index.json` 对 23 屏逐项记录证据 hash。当前 APK SHA、安装回读 hash、manifest hash、AVD serial/API 和开工显示配置在 `install.json`；当前矩阵配置记录在每张 PNG 对应的 JSON。服务访问记录为 `requests.log`。Backend 注册、候选 fixture 路由与照片 503 注入分别有代码及请求日志证据；没有观察到的注入结果不视为通过。

清理前逐项确认 `emulator-5554` 对应专用 `v41_g_refine`、包名为 `com.yirenshi.meals`；PID 564 的命令行为本轮忽略目录启动的 `node.exe server.cjs`，且它是 30181 的唯一监听进程。依次执行并核验：专用设备 `pm clear com.yirenshi.meals` 返回 **Success**；`adb -s emulator-5554 reverse --remove tcp:30181` 退出码 **0**；删除前将精确目标解析为 `F:\AI\hmDevCode\yewuchen\android\.gradle\v41-and08\isolated\private` 并确认它位于本轮忽略证据目录内，然后从隔离服务数据中清除 QA 用户和直接 seed 的虚构菜谱；仅停止经核验的 PID 564；最后 `adb -s emulator-5554 emu kill` 返回 **OK: killing emulator, bye bye / OK**。收尾复核为：isolated/private **不存在**，PID 564 **不存在**，30181 listener 数 **0**，Android emulator 进程数 **0**，ADB 输出 **List of devices attached** 且无目标。reverse 移除命令成功发生于关机前；关机后对该 serial 查询 reverse 返回 `error: device 'emulator-5554' not found`，这是 AVD 目标离线后的预期不可达状态。其他设备、AVD 和资料未操作；PNG/XML/JSON、日志及索引留在独立证据目录。
