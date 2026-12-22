# W3-C 本机备份与个人菜谱隔离只读复核

复核范围：当前 miniprogram 源码、docs/contract.md、backend/CONTRACT.md 相关边界、W3-C 最终整合复测记录及指定测试。只写本报告；使用合成 Journal/菜谱和 wx Storage、账号 transport mock，没有读取真实记录或密钥，没有访问在线服务，也没有操作 F 盘。

## 值得修复的问题

### P1：提交标记写失败时完整恢复已生效，却向页面报告失败

位置：[transfer.js](../utils/transfer.js:570)。

触发条件：合成备份的个人菜谱、草稿和 Journal 均已写入并回读成功；随后模拟 setStorageSync 只在恢复标记从 pending 改成 committed 时抛错。复现结果为 applyBackupPreview() 返回 ok=false，错误称旧 Journal、菜谱和草稿“已恢复”，但三个目标值仍在存储中；pending 标记被清除。原因是 [recoverPendingTransaction()](../utils/transfer.js:477) 在发现 Journal 和个人集合都等于目标时将 pending 事务判为已提交并保留目标，调用方却只在观察到持久化的 committed 标记时返回成功。

预期：恢复结果必须与实际状态一致。若目标集合已全部写入并验证，应报告成功；若报告失败，应回滚所有目标集合到旧值并保留可重试标记，不能静默留下已应用数据。最小修复边界是 applyCompositeBackup() 对恢复结果做一致判定，或调整 recoverPendingTransaction() 返回明确的 committed/rolled-back 结果；不改其他端、不声称跨键物理原子性。

### P2：备份只清标准照片路径字段，个人菜谱/草稿未知字段会原样导出

位置：[personal-recipes.js](../utils/personal-recipes.js:39)、[personal-recipes.js](../utils/personal-recipes.js:59)、[personal-recipes.js](../utils/personal-recipes.js:128)、[personal-recipes.js](../utils/personal-recipes.js:210)。

触发条件：向现有 saveRecipe() 或 saveDraft() 传入合法菜谱字段，另加合成 authToken、photoBytes 或嵌套 metadata.originalPhotoPath。当前验证只检查已知字段是否合法，没有拒绝额外字段；保存时复制整个对象；备份投影只将顶层 photoPath 设为 null。复现的导出 JSON 仍包含合成认证字符串、字节数组和嵌套本机路径，且可通过 validateBackup()。正常形状的菜谱中未发现令牌或照片字节，标准 photoPath 已成功清除；此发现是额外字段路径的条件性泄露，不表示真实账号令牌存在菜谱存储中。

预期：完整备份只序列化明确允许的菜谱/草稿字段，任何认证信息、照片字节和本机照片路径都不进入 payload；或在本机集合校验阶段拒绝未知字段。最小修复边界是菜谱及草稿的导出 allowlist（包括 source、配料和步骤子对象）和相应合成回归，不改照片文件处理及账号服务。

### P2：相同系列规则或发生记录在同一 life-v1 文件内会被拒绝

位置：[transfer.js](../utils/transfer.js:165)。

触发条件：life-v1 series 含两条完全相同的规则（相同 ID 与字段），或 occurrences 含两条完全相同的系列 ID、日期、状态。validateLifeTransfer() 分别抛出 schema-invalid，因此尚未生成合并预览；同一入口对相同健康记录有按内容识别重复、留一条并计入 duplicates 的处理。

预期：依 W3-C 已批准的“相同重复跳过”口径，完全相同的规则/发生记录应折叠为一条并计入重复摘要；冲突内容继续按既定冲突口径处理或给出清楚预览结果。最小修复边界是 life-v1 验证/预览中的系列和发生记录重复归并，以及针对完全相同与不同内容的合成测试；不修改 shared schema 或其他端方案。

## 已核实的边界与未覆盖项

- 复合导出会携带 Journal、个人菜谱结构和草稿；标准菜谱/草稿 photoPath 导出为 null，真实照片文件与字节不在常规模型中，界面说明其不会随备份恢复。合成往返确认菜名、配料、步骤和草稿文字保留，照片路径清空后菜谱仍可读取。
- 取消第一次恢复确认、取消目标二次确认、取消预览，以及 Journal/菜谱/草稿快照已变化的过期预览均未写入目标资料。重复导入同一生活文件保持幂等；已有本机冲突留在本机并进入逐项详情。
- 用合成存储分别模拟 pending 阶段的部分提交、回滚失败后重试、目标全部落盘后的 pending/committed 标记和标记清理失败。清理失败保留 committed 标记并在重载后可移除；恢复失败保留 pending 标记，菜谱/草稿入口会阻断读取，重试可恢复旧集合。该结果只证明 Node mock 中的流程，不证明微信多键物理原子性。
- 个人菜谱页面标注“离线可用 · 只保存在这台设备”；同时说明在线私人菜谱服务未接通、不会上传本机菜谱或照片。账号 transport mock 登录、退出、切换合成账号后，同一设备集合保持不变；备份/恢复未调用 login、upload 或 request。现有源码没有把本机恢复菜谱归到账号名下，归属说明清楚。
- validateLifeTransfer() 对根、data、目标和记录对象限制键集合；未知根字段与状态记录字段的负向样例均被拒绝。
- 微信开发者工具、真实 USER_DATA_PATH 文件 I/O、冷启动和设备存储未运行；真实账号/网络服务未调用。不能从 mock 得出平台原子性结论。

## 本轮验证

指定与相关检查在当前源码运行：node tests/v41-wave3-transfer.test.js（12/12）、node tests/transfer.test.js（9/9）、node tests/transfer-hardening.test.js（8/8）、node tests/storage-lifecycle.test.js（50/50）、node tests/account-hardening.test.js、node tests/wave3-account-ui.test.js、node tests/integration.test.js（8 项）及 node scripts/check.js（路由/资源、60 个 JS、21 个 WXML 和绑定检查通过）。

另外在系统临时目录用一次性合成复现脚本检查提交标记故障、额外字段泄露、相同系列/发生记录重复、进程模块重载恢复、重试、过期预览零写、重复恢复和账号切换；前述三个问题均能稳定复现，其余断言通过。临时脚本未放入仓库或改动既有测试。

## 本轮修复与复测（2026-12-21）

- P1 已修复：复合恢复在提交标记从 `pending` 写入 `committed` 失败、但 Journal、个人菜谱和草稿均已写入并验证的情况下，将恢复结果标记为已提交并返回成功；若目标未完整生效则继续回滚并保留可重试的恢复错误。
- 个人菜谱和草稿备份已在导出边界按明确字段投影，包含 `source`、配料和步骤子对象；顶层及嵌套未知字段、照片路径、照片字节和合成凭据不会进入导出 payload。`validateBackup()` 对带个人集合的输入也返回清理后的个人字段。
- life-v1 文件内相同 `series`/`occurrence` 内容现在允许校验通过，在预览合并时折叠为一条并计入 `duplicates`；相同标识的不同内容仍拒绝并保留冲突错误，既有本机冲突预览口径未改变。
- 新增回归覆盖提交标记失败后的成功语义、清理失败时的可恢复警告、个人菜谱/草稿多层字段清理，以及相同系列/发生记录的重复摘要。复测结果：W3-C 15/15、transfer 9/9、transfer-hardening 8/8、storage-lifecycle 50/50、主套件 23/23、integration 8/8、scripts/check.js 通过，受影响文件 `node --check` 通过。
- 本轮仅修改小程序 transfer、personal-recipes、相关专属测试和本报告；未改页面、配置、shared schema、backend 或其他端。DevTools 端口保持关闭；未运行微信开发者工具、真实 `USER_DATA_PATH`、冷启动、真实账号/网络或物理多键原子性验证，因此上述提交恢复结论仍限于 Node 合成存储 mock。
