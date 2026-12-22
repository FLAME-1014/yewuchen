# V4.1 W3-C 最终整合复测与 F 盘同步记录

- 实测时间：2026-12-21 13:59:53 +08:00（Asia/Shanghai，UTC+08:00）。
- C 工作区：`C:/Users/25618/orca/workspaces/yewuchen/yewuchen-miniprogram/miniprogram`。
- F 导入目标：`F:/AI/hmDevCode/yewuchen/miniprogram`。
- 本轮只改 C 工作区的本文件；源代码与测试只读。按任务授权将 C 的非配置树增量同步到 F；未提交、推送、发布，未启动/启用/构建/上传微信开发者工具，也未修改 AppID。

## W3-C owner 决议逐项落地

Owner 决议与 W3-C worker 结论已按当前树复核，以下是代码、测试和用户可见行为的最终对应关系：

| 决议 | C 树实现与本轮证据 | 结论 |
|---|---|---|
| 完整备份包含 Journal、个人菜谱、草稿 | `utils/transfer.js` 的 `captureLocalSnapshot()`、`makeBackupDocument()`、`previewBackupRestore()`、`applyCompositeBackup()` 读取/校验/原子恢复 Journal 与 `utils/personal-recipes.js` 的独立菜谱和草稿；`tests/v41-wave3-transfer.test.js` 首项覆盖往返。 | 已实现；Node 模拟通过。 |
| 图片文件排除并提示用户 | `personal-recipes.js` 导出前把 recipe/draft 的 `photoPath` 清为 `null`；`pages/data-tools/index.wxml` 和 `index.js` 明示照片图片文件不在导出/恢复范围，恢复后照片不会随文件恢复；W3-C 测试检查文案和无路径导出。 | 已实现；照片字节/文件不纳入备份。 |
| life-v1 拒绝未知字段 | `validateLifeTransfer()` 对根、`data`、目标及记录对象执行封闭键集合校验；W3-C 测试分别注入根字段和记录字段，transfer-hardening 覆盖未知字段/版本。 | 已实现；未知扩展文件会被拒绝。 |
| 相同重复跳过 | `previewLifeTransfer()` 对相同 ID/来源内容、计划、系列/发生记录和状态累加 `duplicates`，保留一条本机记录；W3-C 测试覆盖相同 `source/sourceId`、二次导入幂等。 | 已实现；相同内容不新增。 |
| 冲突身份保留本机并展示 | 对同 ID、稳定来源 ID、同日起床睡眠、系列/发生记录等冲突保留本机，累加 `conflicts`/日期，并写入 `details`；页面渲染冲突明细及原因；W3-C 测试检查本机值和“稳定来源 ID”冲突明细。 | 已实现；没有静默覆盖本机内容。 |
| 目标变化单独确认 | `pages/data-tools/index.js` 在 life-v1 首次确认后调用 `confirmGoalsImport()`，再弹出单独“替换本机目标”确认；取消保持 Journal/菜谱/草稿零写入；W3-C 测试检查两次 modal、取消文案和写入计数。 | 已实现；目标门禁独立于一般导入确认。 |

本轮 W3-C 代码范围为 `pages/data-tools/index.js`、`pages/data-tools/index.wxml`、`utils/transfer.js`、`utils/personal-recipes.js` 和 `tests/v41-wave3-transfer.test.js`；`index.wxss` 未需改动。完成的是本机文件/存储逻辑与 Node 模拟证据，不能扩展为微信文件系统或跨端端到端验收。

无法满足或有明确边界的内容：

- 照片图片文件按 owner 决议排除，因此完整备份只带菜谱/草稿结构且清除本地照片路径，不能恢复照片字节。Owner 已确认菜谱图片有合法来源/授权；本次审计没有逐图授权材料，不把该确认扩写为逐图审计结论。
- 微信 DevTools CLI Service Port 维持 owner 选定的关闭状态；GUI bridge 和真实 wx storage 不可用，无法执行真实文件选择、沙盒导出/读回、平台渲染或冷启动。
- `life-v1` 的未知字段拒绝是当前 owner 口径，含未登记扩展字段的文件无法导入；跨端所有实现的一致性仍需后续平台验收。

## 本轮真实命令结果

以下结果全部来自本轮在 C 工作区新执行的命令，不复用前轮回执。

| 命令 | 结果 | Exit code |
|---|---|---:|
| `node scripts/check.js` | PASS：18 个路由资源、4 个 tab 顺序、59 个 JS、21 个 WXML、219 个绑定、网络调用/TODO 扫描均通过 | 0 |
| `node tests/run.js` | PASS：22 passed，0 failed | 0 |
| `node tests/integration.test.js` | PASS：8 项集成闭环通过 | 0 |
| `node tests/transfer.test.js` | PASS：9 passed，0 failed | 0 |
| `node tests/transfer-hardening.test.js` | PASS：8 passed，0 failed | 0 |
| `node tests/v41-wave3-transfer.test.js` | PASS：12 passed，0 failed | 0 |
| `node tests/storage-lifecycle.test.js` | PASS：50 passed，0 failed | 0 |
| `node tests/life-hardening.test.js` | PASS：20 passed，0 failed；Asia/Shanghai、America/New_York、Pacific/Auckland 子进程通过 | 0 |
| `node tests/onboarding.test.js` | PASS：12 passed，0 failed；输出明确为 Node 模拟，不代表微信渲染或真实冷启动 | 0 |
| `node tests/today-health-entry.test.js` | PASS：3 项通过 | 0 |
| `node tests/wave3-core-pages.test.js` | PASS：3 项通过 | 0 |
| `node tests/wave3-account-ui.test.js` | PASS：账号/菜谱/照片/草稿/设置错误态场景通过 | 0 |
| `node pages/life/tests/review.test.js` | PASS：3 passed，0 failed | 0 |
| `node tests/catalog-share.test.js` | PASS：命令正常结束；该 harness 本轮无 stdout | 0 |
| `node tests/catalog-share-hardening.test.js` | PASS：6 passed，0 failed | 0 |
| 递归对全部 JS 执行 `node --check` | PASS：59/59 文件通过，0 failed | 0 |

未运行且不宣称通过：微信平台编译、DevTools GUI/Service Port、沙盒文件 I/O、真实冷启动、真实设备 UI、真实账号/网络服务、跨端实际互导。

## F 盘同步与 SHA256

同步规则：以 C `miniprogram` 为源，复制全部非配置相对路径；排除 `project.config.json`、`project.private.config.json`，不读取、不覆盖、不回显其内容；F 目标独有文件保留。首次增量同步检测到并更新/新增 5 个文件；最终写入本报告后另做 1 个 docs-only 文件同步。最终全树核对结果为 **C 非配置路径 153、F 非配置路径 153、缺失 0、差异 0、目标独有保留 0**；两个 project 配置文件未同步。

为避免报告把自身 SHA256 写入自身造成自指哈希，本节的逐文件清单列出除本报告外的 152 个相对路径；本报告在写入后单独复制到 F，并以最终 C/F 哈希相等、缺失 0、差异 0 复核。

| 相对路径（相对于 `miniprogram/`） | C SHA256 | F SHA256 | 结果 |
|---|---|---|---|
| app.js | `36417a33e809c1c2c9b0c70906126b3c1c36aeac7889d4567644fbbe80ec04c0` | `36417a33e809c1c2c9b0c70906126b3c1c36aeac7889d4567644fbbe80ec04c0` | 一致 |
| app.json | `5820efcb190e5f7fa0df56ebd4f415b8591b4e1c247b3f8b599820250d8a4e38` | `5820efcb190e5f7fa0df56ebd4f415b8591b4e1c247b3f8b599820250d8a4e38` | 一致 |
| app.wxss | `334d3938b792f9ebb4bf9d5267dc67cb18a636d687627b00afe9c780497fa7b0` | `334d3938b792f9ebb4bf9d5267dc67cb18a636d687627b00afe9c780497fa7b0` | 一致 |
| custom-tab-bar/index.js | `39e52995153449d042f9066b6c3312e4cbb2f050b8fca96f59b871fa62b9760b` | `39e52995153449d042f9066b6c3312e4cbb2f050b8fca96f59b871fa62b9760b` | 一致 |
| custom-tab-bar/index.json | `3cac147888c7f1804ca5c8fd5aeca071cc29e1a776c6c7c6d52d823c4f568ef3` | `3cac147888c7f1804ca5c8fd5aeca071cc29e1a776c6c7c6d52d823c4f568ef3` | 一致 |
| custom-tab-bar/index.wxml | `94e729584d6b05ce240142288d01cc19080ec89d20b22fa6d2faf54cdfe049d7` | `94e729584d6b05ce240142288d01cc19080ec89d20b22fa6d2faf54cdfe049d7` | 一致 |
| custom-tab-bar/index.wxss | `e7bc733d54ee0ec1f90b0b52b7544d56b294eddae444c1c8b2e7c4c8f37516da` | `e7bc733d54ee0ec1f90b0b52b7544d56b294eddae444c1c8b2e7c4c8f37516da` | 一致 |
| docs/account-review.md | `ee2d0c231ba509bf24f1d794bfe6d4860a98358dc420c29e55e403fd8d60f12c` | `ee2d0c231ba509bf24f1d794bfe6d4860a98358dc420c29e55e403fd8d60f12c` | 一致 |
| docs/catalog-review.md | `543d0795fcb4b7096b588a347fd78222878564005952dfdca5f9dbc95882402e` | `543d0795fcb4b7096b588a347fd78222878564005952dfdca5f9dbc95882402e` | 一致 |
| docs/contract.md | `409d29c38bda9eaff64114e0729766b08cd644903bb7678a513d0094b88f3b9f` | `409d29c38bda9eaff64114e0729766b08cd644903bb7678a513d0094b88f3b9f` | 一致 |
| docs/feature-map.md | `73490ad3f726ca54915c1bab61d6a37145b74e6cfbeadd98fb8a5d899c1f9e54` | `73490ad3f726ca54915c1bab61d6a37145b74e6cfbeadd98fb8a5d899c1f9e54` | 一致 |
| docs/qa-miniprogram.md | `3fdad13863454a691dc5e0cbacbe8f03a3699c1f702f7b46ee619f006861bc63` | `3fdad13863454a691dc5e0cbacbe8f03a3699c1f702f7b46ee619f006861bc63` | 一致 |
| docs/transfer-contract-audit-2026-12-21.md | `af4fb6c3e4063d4727fd5e3c1f63a9a8299bbfae8b97fbfa86969d92324e4daf` | `af4fb6c3e4063d4727fd5e3c1f63a9a8299bbfae8b97fbfa86969d92324e4daf` | 一致 |
| docs/v41-next-slices-2026-12-21.md | `e88dc064253e88657dd4a80974691d14c98b27f74f5135908aad2cdd7c2425f7` | `e88dc064253e88657dd4a80974691d14c98b27f74f5135908aad2cdd7c2425f7` | 一致 |
| docs/v41-package-and-license-addendum-2026-12-21.md | `5f6d7e8037facf70d9f215afbb47bb6540a7884ae2121b13c14f0c25793e9c16` | `5f6d7e8037facf70d9f215afbb47bb6540a7884ae2121b13c14f0c25793e9c16` | 一致 |
| docs/v41-package-audit-2026-12-21.md | `79c5e8d35b71463af32183092e0b5a01cd5b1c7b7c2c9e1456e641001fc310b5` | `79c5e8d35b71463af32183092e0b5a01cd5b1c7b7c2c9e1456e641001fc310b5` | 一致 |
| docs/v41-parity-2026-12-21.md | `7a17689877f3f944c71ee77c4ee11e9ea804ff3ae78cc4c7cf585285f6ba1ecc` | `7a17689877f3f944c71ee77c4ee11e9ea804ff3ae78cc4c7cf585285f6ba1ecc` | 一致 |
| docs/v41-wave3-slices-2026-12-21.md | `e88fa2176d828fe9cb2f867607bdfd42cefb712a8cfcf20556d73dac37e9cbb6` | `e88fa2176d828fe9cb2f867607bdfd42cefb712a8cfcf20556d73dac37e9cbb6` | 一致 |
| pages/account/index.js | `f8a7116d2f328181aa1173638db72f1bfa0bb3bd261ebcabacf613c293420106` | `f8a7116d2f328181aa1173638db72f1bfa0bb3bd261ebcabacf613c293420106` | 一致 |
| pages/account/index.json | `b85fa937876c3ee22677b65cbed14703f8d1236cebd6f5c903bad93402f2f61d` | `b85fa937876c3ee22677b65cbed14703f8d1236cebd6f5c903bad93402f2f61d` | 一致 |
| pages/account/index.wxml | `2cbbedd691826b4ea4754444d4e3371a929020ae26bf6d42ae16adfb1a504641` | `2cbbedd691826b4ea4754444d4e3371a929020ae26bf6d42ae16adfb1a504641` | 一致 |
| pages/account/index.wxss | `30d37d2a41fb0caf61fce037deba909da1c6282101118cf1c6b6b8d25d50dfa4` | `30d37d2a41fb0caf61fce037deba909da1c6282101118cf1c6b6b8d25d50dfa4` | 一致 |
| pages/cook/index.js | `2739a5e2e3f69507366fe324c5a78b2a9112f663093d3af774f335bb4ac46128` | `2739a5e2e3f69507366fe324c5a78b2a9112f663093d3af774f335bb4ac46128` | 一致 |
| pages/cook/index.json | `6285d02d2fb8b35e0ae8e01ed93a5249026582c97ac67da5ea467c61fa069388` | `6285d02d2fb8b35e0ae8e01ed93a5249026582c97ac67da5ea467c61fa069388` | 一致 |
| pages/cook/index.wxml | `d7cc18d526b8a15789caa835dc56c9d29e731b52e1e174fc805383ecde16bf25` | `d7cc18d526b8a15789caa835dc56c9d29e731b52e1e174fc805383ecde16bf25` | 一致 |
| pages/cook/index.wxss | `ce6ba06b19908b470e1448ffcd8ebc56b42d3954bc9798a6280e540c31a31cea` | `ce6ba06b19908b470e1448ffcd8ebc56b42d3954bc9798a6280e540c31a31cea` | 一致 |
| pages/data-tools/index.js | `91285dacc3c96bb1749191595a43eb9d6966980cc454d99fa6184557a485b367` | `91285dacc3c96bb1749191595a43eb9d6966980cc454d99fa6184557a485b367` | 一致 |
| pages/data-tools/index.json | `4c668832f720e6e19b8c98aa6b51e19cb3155f477bd4c9b3978befa1865b31b7` | `4c668832f720e6e19b8c98aa6b51e19cb3155f477bd4c9b3978befa1865b31b7` | 一致 |
| pages/data-tools/index.wxml | `b23c9572f49381118f16c60933bf3728448cac3ef58f4bb98418753419d7d5a8` | `b23c9572f49381118f16c60933bf3728448cac3ef58f4bb98418753419d7d5a8` | 一致 |
| pages/data-tools/index.wxss | `fc9c2b8c1ba5134316e0a135cf8ec06a2eb03d79e9f31334f01adc25914dd41b` | `fc9c2b8c1ba5134316e0a135cf8ec06a2eb03d79e9f31334f01adc25914dd41b` | 一致 |
| pages/discovery/index.js | `74927d8ee323ee73d910076a01bb44ea3169cc81907c0adaa7429359b7f4af1b` | `74927d8ee323ee73d910076a01bb44ea3169cc81907c0adaa7429359b7f4af1b` | 一致 |
| pages/discovery/index.json | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | 一致 |
| pages/discovery/index.wxml | `d015d8d5f8e86c0c84120a140c304ae0f7eb999813487e272acf9b51d5da9179` | `d015d8d5f8e86c0c84120a140c304ae0f7eb999813487e272acf9b51d5da9179` | 一致 |
| pages/discovery/index.wxss | `e9c02153a5350dbb7663166cb4b88904be0b753338a4458c09abf7f812c7648f` | `e9c02153a5350dbb7663166cb4b88904be0b753338a4458c09abf7f812c7648f` | 一致 |
| pages/done/index.js | `1fa6b5b35d97ec7e35f9e994e00be50f01a8adb4327d1e9814315b477474b4ba` | `1fa6b5b35d97ec7e35f9e994e00be50f01a8adb4327d1e9814315b477474b4ba` | 一致 |
| pages/done/index.json | `4ba6196aa92affd7226567416714468a321a8971e46c36ba873ec9bcad9a9631` | `4ba6196aa92affd7226567416714468a321a8971e46c36ba873ec9bcad9a9631` | 一致 |
| pages/done/index.wxml | `e10dd06f24843672733398d2dadb66d311be46faf2c646127991df45a7f5e7ba` | `e10dd06f24843672733398d2dadb66d311be46faf2c646127991df45a7f5e7ba` | 一致 |
| pages/done/index.wxss | `7b942e1fd74c6ec7dd48b9a41781338c3ba3a7b1ad50c78440f09f64ea1824a4` | `7b942e1fd74c6ec7dd48b9a41781338c3ba3a7b1ad50c78440f09f64ea1824a4` | 一致 |
| pages/history/index.js | `1e63cedf60c0d758e0991839f7f06957a293ae6d977b8a73a21e997b5b086572` | `1e63cedf60c0d758e0991839f7f06957a293ae6d977b8a73a21e997b5b086572` | 一致 |
| pages/history/index.json | `03f8d86276336158494f7b5f6006e8c76d97d9b950bb1ec493d5b2907ce54bed` | `03f8d86276336158494f7b5f6006e8c76d97d9b950bb1ec493d5b2907ce54bed` | 一致 |
| pages/history/index.wxml | `422a355808b10104bada95e7410726a721aeebc76f2a99a47b067feaa6b5ae6c` | `422a355808b10104bada95e7410726a721aeebc76f2a99a47b067feaa6b5ae6c` | 一致 |
| pages/history/index.wxss | `738aa47f0f8c5589e9fff422edaacbc9a0890a60713ca22dea749c129c799bd9` | `738aa47f0f8c5589e9fff422edaacbc9a0890a60713ca22dea749c129c799bd9` | 一致 |
| pages/index/index.js | `5885cca54c1939ada366be193424173cfa27c852e8f4525ad62759492ee29a80` | `5885cca54c1939ada366be193424173cfa27c852e8f4525ad62759492ee29a80` | 一致 |
| pages/index/index.json | `268ea94005a668aa30103b48cdbed002dc391f961c92bc5c87fa20cd1502a113` | `268ea94005a668aa30103b48cdbed002dc391f961c92bc5c87fa20cd1502a113` | 一致 |
| pages/index/index.wxml | `e477503042eadd185a36b4fa05ac2ffd92739721e18f8824cd9a62302228daff` | `e477503042eadd185a36b4fa05ac2ffd92739721e18f8824cd9a62302228daff` | 一致 |
| pages/index/index.wxss | `25678db00ad17b05b13f64bef24cbc0fcbc963e5b058bbc8c5ce03086a4ab118` | `25678db00ad17b05b13f64bef24cbc0fcbc963e5b058bbc8c5ce03086a4ab118` | 一致 |
| pages/life/index.js | `e121e860e57071d60fda4966897680dd25ef25e048fe418fba60f80c776a96b1` | `e121e860e57071d60fda4966897680dd25ef25e048fe418fba60f80c776a96b1` | 一致 |
| pages/life/index.json | `0d7c33b9f7d8d4f819d0aa029b6814e4a41b81ee95e0719cf94ca61bb296a558` | `0d7c33b9f7d8d4f819d0aa029b6814e4a41b81ee95e0719cf94ca61bb296a558` | 一致 |
| pages/life/index.wxml | `927f22d8d202a126c4ee8110cab5b941b3c3034429d0c35aa2f0dd268e9e1b6f` | `927f22d8d202a126c4ee8110cab5b941b3c3034429d0c35aa2f0dd268e9e1b6f` | 一致 |
| pages/life/index.wxss | `c04318b2347fca90db189228ed18355e9a0c0317615af5be51cc226aad413f4a` | `c04318b2347fca90db189228ed18355e9a0c0317615af5be51cc226aad413f4a` | 一致 |
| pages/life/tests/life.test.js | `03bf1156293e99ebbde9341c86beb8792cd398aa43f163f00a070252773c107e` | `03bf1156293e99ebbde9341c86beb8792cd398aa43f163f00a070252773c107e` | 一致 |
| pages/life/tests/review.test.js | `9172f9027f842397ec938834c4f159ff5cfe57ada42ae047b577283dd957154b` | `9172f9027f842397ec938834c4f159ff5cfe57ada42ae047b577283dd957154b` | 一致 |
| pages/meal/index.js | `833058c30211bc4fc4e8550c9a70b265ea92f72cc34eee7da3130e28606c14a2` | `833058c30211bc4fc4e8550c9a70b265ea92f72cc34eee7da3130e28606c14a2` | 一致 |
| pages/meal/index.json | `eca1739c58c587628be86184de92e83d8950ee8e8fe49505a321651eabbee422` | `eca1739c58c587628be86184de92e83d8950ee8e8fe49505a321651eabbee422` | 一致 |
| pages/meal/index.wxml | `691896bb2b2c36a54af7a47e29b4f82990fca266a859c2add4aedc47d587c16b` | `691896bb2b2c36a54af7a47e29b4f82990fca266a859c2add4aedc47d587c16b` | 一致 |
| pages/meal/index.wxss | `fcbe3c1bf7e5033977e90e5aba08a26f11b8f5cb0dbd4717970cd4703a64a533` | `fcbe3c1bf7e5033977e90e5aba08a26f11b8f5cb0dbd4717970cd4703a64a533` | 一致 |
| pages/personal-recipes/index.js | `98f0c94b02b1b9a330220c471f78dbf4f9d8965e1d660efe22881bcdaadebfd9` | `98f0c94b02b1b9a330220c471f78dbf4f9d8965e1d660efe22881bcdaadebfd9` | 一致 |
| pages/personal-recipes/index.json | `8c772143f40c459cb78fb81f2aa84d26c1478e77f19adf9373f29fca7a08cab4` | `8c772143f40c459cb78fb81f2aa84d26c1478e77f19adf9373f29fca7a08cab4` | 一致 |
| pages/personal-recipes/index.wxml | `c614d1a513e481ca36d5c90c8a63131cdf0fd92f2f4ee3cc8d9cdb6443911769` | `c614d1a513e481ca36d5c90c8a63131cdf0fd92f2f4ee3cc8d9cdb6443911769` | 一致 |
| pages/personal-recipes/index.wxss | `9c7fd8bf38362a59ea181b2a44fdc829e4896af6a5392d9d8f8b8bf4d6f15576` | `9c7fd8bf38362a59ea181b2a44fdc829e4896af6a5392d9d8f8b8bf4d6f15576` | 一致 |
| pages/plans/index.js | `b9db57ccea3d483aac09f1e6af1fad03f436e8e6ebdef04886ba177be248b4e0` | `b9db57ccea3d483aac09f1e6af1fad03f436e8e6ebdef04886ba177be248b4e0` | 一致 |
| pages/plans/index.json | `901b56b2cc0029a1dd02cafcfc973143eee84ef0c85b6b8114a10b4a499bf376` | `901b56b2cc0029a1dd02cafcfc973143eee84ef0c85b6b8114a10b4a499bf376` | 一致 |
| pages/plans/index.wxml | `c2c3a4df520823263705fd664a5b54102efcde00481e4124c788f7ba43d3dd3b` | `c2c3a4df520823263705fd664a5b54102efcde00481e4124c788f7ba43d3dd3b` | 一致 |
| pages/plans/index.wxss | `d7ab13d35ae44ef4952d5b321365514bf7a11eac65c3f2e310f71c40f16811ed` | `d7ab13d35ae44ef4952d5b321365514bf7a11eac65c3f2e310f71c40f16811ed` | 一致 |
| pages/recipe-edit/index.js | `11585ac5e4c0c4c4b0dac58c9e0b12a29c0f7b44d17f40f0467c13f82287384b` | `11585ac5e4c0c4c4b0dac58c9e0b12a29c0f7b44d17f40f0467c13f82287384b` | 一致 |
| pages/recipe-edit/index.json | `963e565f16a910bac097fa477311706695c12060e4c89f98394c48678040ea21` | `963e565f16a910bac097fa477311706695c12060e4c89f98394c48678040ea21` | 一致 |
| pages/recipe-edit/index.wxml | `56af47baf4bb0ae771e0d533a51f823387f627cf674fc02a35cd17ea03dbf333` | `56af47baf4bb0ae771e0d533a51f823387f627cf674fc02a35cd17ea03dbf333` | 一致 |
| pages/recipe-edit/index.wxss | `4aa7dc8aa6e37b1464bc89041fce70987dab71033a41d233fecbd83682c9cb3e` | `4aa7dc8aa6e37b1464bc89041fce70987dab71033a41d233fecbd83682c9cb3e` | 一致 |
| pages/recipe/index.js | `f064cd1c3779802a89fb9fa9af245381dd8f494ca812a12976c642f4ef9dfb54` | `f064cd1c3779802a89fb9fa9af245381dd8f494ca812a12976c642f4ef9dfb54` | 一致 |
| pages/recipe/index.json | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | 一致 |
| pages/recipe/index.wxml | `1811f4b80292916306dfee1ed83550640045b1f3b6de0bbbea3459ebf46940c4` | `1811f4b80292916306dfee1ed83550640045b1f3b6de0bbbea3459ebf46940c4` | 一致 |
| pages/recipe/index.wxss | `6016dc26388da8b8bcf6c5bfa44c664f83fd99895fdc375ee8bb0a8b6330f029` | `6016dc26388da8b8bcf6c5bfa44c664f83fd99895fdc375ee8bb0a8b6330f029` | 一致 |
| pages/recipes/catalog-data.js | `7f8174e453f8766138148276b8d199844221daf846ebbbd55d6c548446ecefd1` | `7f8174e453f8766138148276b8d199844221daf846ebbbd55d6c548446ecefd1` | 一致 |
| pages/recipes/index.js | `b603fbe592adfe74f5e3032b9ae22b6b4639370f0c7a0dcc7b50ce9804cd1aab` | `b603fbe592adfe74f5e3032b9ae22b6b4639370f0c7a0dcc7b50ce9804cd1aab` | 一致 |
| pages/recipes/index.json | `f1116c0a5b44a115ef8237f6ebe9372f344221809363185791bebaaec4465332` | `f1116c0a5b44a115ef8237f6ebe9372f344221809363185791bebaaec4465332` | 一致 |
| pages/recipes/index.wxml | `3b2fecb2effba5343c109133f9068984928488d6e93fc50fe063ec8d9305a2dd` | `3b2fecb2effba5343c109133f9068984928488d6e93fc50fe063ec8d9305a2dd` | 一致 |
| pages/recipes/index.wxss | `04ecfae91a830fa2d5aa99a1d79b4821263abe4e862655f176ffd44a75bf3c20` | `04ecfae91a830fa2d5aa99a1d79b4821263abe4e862655f176ffd44a75bf3c20` | 一致 |
| pages/recipes/photos/blanched-choy.jpg | `a46fa23f4c1003ace7dc9f8df4ef85e2dcf0e1ac1fc63e76a4a9f323f327c7da` | `a46fa23f4c1003ace7dc9f8df4ef85e2dcf0e1ac1fc63e76a4a9f323f327c7da` | 一致 |
| pages/recipes/photos/braised-melon.jpg | `99f987879ab5081a5ba7b63f64828e09f7277634f44fdf12aa92f6a8c15ddb72` | `99f987879ab5081a5ba7b63f64828e09f7277634f44fdf12aa92f6a8c15ddb72` | 一致 |
| pages/recipes/photos/butter-shrimp.jpg | `b6d71eb98f20a7cae551a23809e3dba7bb6e51269284ae8dfb7a2013bae42c26` | `b6d71eb98f20a7cae551a23809e3dba7bb6e51269284ae8dfb7a2013bae42c26` | 一致 |
| pages/recipes/photos/corn-ribs-soup.jpg | `a37eb6513bc6ccba61fa01c4d45e16cbab76fc22f34c68eb38a85ad07f371f35` | `a37eb6513bc6ccba61fa01c4d45e16cbab76fc22f34c68eb38a85ad07f371f35` | 一致 |
| pages/recipes/photos/ham-onigiri.jpg | `49cad3eee1c6576ebad8120ae88a9026acc524614f0e7d4f513cd4301090af1e` | `49cad3eee1c6576ebad8120ae88a9026acc524614f0e7d4f513cd4301090af1e` | 一致 |
| pages/recipes/photos/mapo-duck-egg.jpg | `9116a586be7518b30b1dc698b6af727558b706961f2396410892376e174160a1` | `9116a586be7518b30b1dc698b6af727558b706961f2396410892376e174160a1` | 一致 |
| pages/recipes/photos/microwave-egg-custard.jpg | `129f4c652ed3c92d2709660eef533d2179a90935264a3cb9ef26a56099489037` | `129f4c652ed3c92d2709660eef533d2179a90935264a3cb9ef26a56099489037` | 一致 |
| pages/recipes/photos/onion-egg.jpg | `53bfd424f142085c91a70e4f8291d77839b834dd20a131b4c7c1d305baba4f18` | `53bfd424f142085c91a70e4f8291d77839b834dd20a131b4c7c1d305baba4f18` | 一致 |
| pages/recipes/photos/pepper-lotus.jpg | `b4d788c43bfaf6fc61ccd462a4d3b76c817b3861760172f9574cfe6d4c688d24` | `b4d788c43bfaf6fc61ccd462a4d3b76c817b3861760172f9574cfe6d4c688d24` | 一致 |
| pages/recipes/photos/shredded-cabbage.jpg | `3a041cb08b2fc9e173b92e146ba87636fa18023ee3cca5db4aa83470bf4ab39a` | `3a041cb08b2fc9e173b92e146ba87636fa18023ee3cca5db4aa83470bf4ab39a` | 一致 |
| pages/recipes/photos/snow-peas-sausage.jpg | `f0c7abe729d1b8f8934c33e2dce2dbca52fd0e476e9d365a439fa569f7061c46` | `f0c7abe729d1b8f8934c33e2dce2dbca52fd0e476e9d365a439fa569f7061c46` | 一致 |
| pages/recipes/photos/spinach-egg.jpg | `46fa43f8b644b5879ca2ff46e713747ba0248fb948e7967abf2e9e92373ca9cd` | `46fa43f8b644b5879ca2ff46e713747ba0248fb948e7967abf2e9e92373ca9cd` | 一致 |
| pages/recipes/photos/sweet-tomato.jpg | `ff115a05e04604efaabbb95bca1df99cc962424e778464e6874573be1664bec8` | `ff115a05e04604efaabbb95bca1df99cc962424e778464e6874573be1664bec8` | 一致 |
| pages/recipes/photos/tomato-noodle.jpg | `61196d298dbf7341227f8e545404d95f326ed4d4ec022841e1636fda2c664ddd` | `61196d298dbf7341227f8e545404d95f326ed4d4ec022841e1636fda2c664ddd` | 一致 |
| pages/recipes/photos/zucchini-egg.jpg | `65c260e319c1d2d79dc633bf5740945d7f3a98f3f0431537c10346e5c67e97e5` | `65c260e319c1d2d79dc633bf5740945d7f3a98f3f0431537c10346e5c67e97e5` | 一致 |
| pages/reminders/index.js | `d9d1da30a70e8d9c3f05e0e60965d03acff10d2d58844b884180d30e74ca8ae2` | `d9d1da30a70e8d9c3f05e0e60965d03acff10d2d58844b884180d30e74ca8ae2` | 一致 |
| pages/reminders/index.json | `60390659b7c3bc8c333c524883e332fc19aaf5ffe204506a3db9af17194614f8` | `60390659b7c3bc8c333c524883e332fc19aaf5ffe204506a3db9af17194614f8` | 一致 |
| pages/reminders/index.wxml | `ef282e6aef479cabcfbf8b58253857cb837b16d12bdf9acd7163c7d9e67a6274` | `ef282e6aef479cabcfbf8b58253857cb837b16d12bdf9acd7163c7d9e67a6274` | 一致 |
| pages/reminders/index.wxss | `291df0f09c9dbb4474d516d0c997bf8028bfa4a1430b4d162a19a1f6dd361152` | `291df0f09c9dbb4474d516d0c997bf8028bfa4a1430b4d162a19a1f6dd361152` | 一致 |
| pages/select/index.js | `7b1e01510934c38d2da674c69f59e54ef415c195ec27f9eb340056509f4224db` | `7b1e01510934c38d2da674c69f59e54ef415c195ec27f9eb340056509f4224db` | 一致 |
| pages/select/index.json | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | 一致 |
| pages/select/index.wxml | `9d3500897dc46208c204ba49c17d24d109620dedc8c5330a3e62b552946429b7` | `9d3500897dc46208c204ba49c17d24d109620dedc8c5330a3e62b552946429b7` | 一致 |
| pages/select/index.wxss | `756e698d625ccee4ada9207c1054607578c5d30ed2013ce4d41327401972614f` | `756e698d625ccee4ada9207c1054607578c5d30ed2013ce4d41327401972614f` | 一致 |
| pages/settings/index.js | `96e9d72f276c24a3017012152ae05e206a8ebfd66602fd5ea3df9d5417821447` | `96e9d72f276c24a3017012152ae05e206a8ebfd66602fd5ea3df9d5417821447` | 一致 |
| pages/settings/index.json | `acfa57dec0954255e8e92b7658cdaa6a9bf80a6bf78673cd72df11e54ce3dd99` | `acfa57dec0954255e8e92b7658cdaa6a9bf80a6bf78673cd72df11e54ce3dd99` | 一致 |
| pages/settings/index.wxml | `d98abc0c58c424e5e53c5554ec057ae23e459a5ce5aaee5999363fae00488507` | `d98abc0c58c424e5e53c5554ec057ae23e459a5ce5aaee5999363fae00488507` | 一致 |
| pages/settings/index.wxss | `eb64473174c259ebee2cc33dda80e5c36b55417aff0e73875192f70a1f18438d` | `eb64473174c259ebee2cc33dda80e5c36b55417aff0e73875192f70a1f18438d` | 一致 |
| pages/shopping/index.js | `b6d6cf6abd26d45c5234f3931e921d9e86d4189be38caecda24c7250b91b67b8` | `b6d6cf6abd26d45c5234f3931e921d9e86d4189be38caecda24c7250b91b67b8` | 一致 |
| pages/shopping/index.json | `3bf5ce13d1e0283e3eca7102a3d85248d0d7d7557dcf4a4906f2d44e8874f167` | `3bf5ce13d1e0283e3eca7102a3d85248d0d7d7557dcf4a4906f2d44e8874f167` | 一致 |
| pages/shopping/index.wxml | `eb3dddc960194f88062c0825f7a933239f092f995d0b3d111fdeaf082871b073` | `eb3dddc960194f88062c0825f7a933239f092f995d0b3d111fdeaf082871b073` | 一致 |
| pages/shopping/index.wxss | `87089733cf4095a941e7ec4ee11458848047675fe855ccd4029e58a66c7f4ebc` | `87089733cf4095a941e7ec4ee11458848047675fe855ccd4029e58a66c7f4ebc` | 一致 |
| pages/stats/index.js | `2317f2968a0361bb9372e0ddeabc189103a0cbe24e67f95cec0ff680544dbf79` | `2317f2968a0361bb9372e0ddeabc189103a0cbe24e67f95cec0ff680544dbf79` | 一致 |
| pages/stats/index.json | `a284929936b1962383b511eba3cbe6957c7aa56e35ff6be4dec51ada6977b855` | `a284929936b1962383b511eba3cbe6957c7aa56e35ff6be4dec51ada6977b855` | 一致 |
| pages/stats/index.wxml | `99c291366360a65a6bf18ead695133d6ffb437e204904ff0c54d98252e5b8bc2` | `99c291366360a65a6bf18ead695133d6ffb437e204904ff0c54d98252e5b8bc2` | 一致 |
| pages/stats/index.wxss | `08612ccef708d615badbb39b6b2e06914027c9edb93749bf55d113a9b27590e4` | `08612ccef708d615badbb39b6b2e06914027c9edb93749bf55d113a9b27590e4` | 一致 |
| pages/today/index.js | `bde9b8ef496a2fc4c58f5d7d5d81a6a34c3281e6a5ca035707132667c9d1c219` | `bde9b8ef496a2fc4c58f5d7d5d81a6a34c3281e6a5ca035707132667c9d1c219` | 一致 |
| pages/today/index.json | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | `5eee51a0e3b403871ebd4c2926a077a1554ddcbd90ad1996de8a03db470e9cb5` | 一致 |
| pages/today/index.wxml | `c7e5f8cc8c318504f56894a47ca0b833dd160b29f92acf91a68685e9bd1f0559` | `c7e5f8cc8c318504f56894a47ca0b833dd160b29f92acf91a68685e9bd1f0559` | 一致 |
| pages/today/index.wxss | `1039e0551137e9d454ff212cd6f226da416d493b333f40b94c6da44c4bd23df1` | `1039e0551137e9d454ff212cd6f226da416d493b333f40b94c6da44c4bd23df1` | 一致 |
| README.md | `72e0c9df0504824ad2b180e7641a8a201056b3f86f1d89d141d6bbe082a4ea70` | `72e0c9df0504824ad2b180e7641a8a201056b3f86f1d89d141d6bbe082a4ea70` | 一致 |
| scripts/check.js | `6dcaf10ee4301127e24f55bf1805153ebd9787198b667ff92f1012457dbe0436` | `6dcaf10ee4301127e24f55bf1805153ebd9787198b667ff92f1012457dbe0436` | 一致 |
| sitemap.json | `cbbda8e59ab1059ab60166a9c06e9555b6f5b6eb7744a85d88f8b3292325ba36` | `cbbda8e59ab1059ab60166a9c06e9555b6f5b6eb7744a85d88f8b3292325ba36` | 一致 |
| tests/account-hardening.test.js | `f0fdb1517a26974bea3b75304d383fddee2b18baf4993e3783e00d677c2afd8a` | `f0fdb1517a26974bea3b75304d383fddee2b18baf4993e3783e00d677c2afd8a` | 一致 |
| tests/catalog-discovery.test.js | `1983adbf4974d222ad4839899bf607f9a5bd956f277e25aab113d399b9094a45` | `1983adbf4974d222ad4839899bf607f9a5bd956f277e25aab113d399b9094a45` | 一致 |
| tests/catalog-share-hardening.test.js | `1d50dc3453c666eeec628badfa38bc78242a8e442f54f33b383ca231f4bed950` | `1d50dc3453c666eeec628badfa38bc78242a8e442f54f33b383ca231f4bed950` | 一致 |
| tests/catalog-share.test.js | `c3b6115fe9af3dfb5d841a3cc1651b81b14a58b96b5c56ec68eeb000add1be2f` | `c3b6115fe9af3dfb5d841a3cc1651b81b14a58b96b5c56ec68eeb000add1be2f` | 一致 |
| tests/integration.test.js | `1898a15b9f7dc970f0d93ab05dd59dad0ca93a156741ab65467e6960e57920e4` | `1898a15b9f7dc970f0d93ab05dd59dad0ca93a156741ab65467e6960e57920e4` | 一致 |
| tests/journal.test.js | `05d1d42ace927c2ffd71edd5501a75d53ee4605e940b6f3e6699279b345f238d` | `05d1d42ace927c2ffd71edd5501a75d53ee4605e940b6f3e6699279b345f238d` | 一致 |
| tests/life-hardening.test.js | `fa4cdc9496a99fe1b85afe35f82a47675f3dc4b7956f8f97e77a4af5c2783fb4` | `fa4cdc9496a99fe1b85afe35f82a47675f3dc4b7956f8f97e77a4af5c2783fb4` | 一致 |
| tests/onboarding.test.js | `dbec9712ef26482d6a66279636c585a5bbfaa4d636cfd378e3ffb5c805c9fbad` | `dbec9712ef26482d6a66279636c585a5bbfaa4d636cfd378e3ffb5c805c9fbad` | 一致 |
| tests/run.js | `fce05eeefa2e0507ad1eb3b9de57a9e9304f751363fca60419df2a50bf7d7883` | `fce05eeefa2e0507ad1eb3b9de57a9e9304f751363fca60419df2a50bf7d7883` | 一致 |
| tests/shopping-cooking.test.js | `ba3ce1a6be0892a3b555f8982dddd6e1c62380bf73ddf89f29e434b448d72ab2` | `ba3ce1a6be0892a3b555f8982dddd6e1c62380bf73ddf89f29e434b448d72ab2` | 一致 |
| tests/state.test.js | `750ad62f098509f101f611b102d476c4e9ee80d499fe36321ebf9166610a4ed3` | `750ad62f098509f101f611b102d476c4e9ee80d499fe36321ebf9166610a4ed3` | 一致 |
| tests/storage-lifecycle.test.js | `bd2b3e8e61653b8c7cb1e60654dfdd0182a02cb73248db74ea0ba701ed02eb8f` | `bd2b3e8e61653b8c7cb1e60654dfdd0182a02cb73248db74ea0ba701ed02eb8f` | 一致 |
| tests/today-health-entry.test.js | `3ea4aed001f2c15907a62ede97ba4839cbcdc99a089522fe8e006c77bcf0a03a` | `3ea4aed001f2c15907a62ede97ba4839cbcdc99a089522fe8e006c77bcf0a03a` | 一致 |
| tests/transfer-hardening.test.js | `37976226218a3741e75d1fe91308419c72f8c3593e60e7b3cf9b388dc6150d7d` | `37976226218a3741e75d1fe91308419c72f8c3593e60e7b3cf9b388dc6150d7d` | 一致 |
| tests/transfer.test.js | `75c86288ea0d5a94999e06d8df2ab11fd0acc6358fafab7a384e2bdfdcdbd1de` | `75c86288ea0d5a94999e06d8df2ab11fd0acc6358fafab7a384e2bdfdcdbd1de` | 一致 |
| tests/trends-today.test.js | `4cfc469340279b947d5427d57d51898ef1b6e3a44ec06cd62e0bdb4b4d8fdf76` | `4cfc469340279b947d5427d57d51898ef1b6e3a44ec06cd62e0bdb4b4d8fdf76` | 一致 |
| tests/v41-wave3-transfer.test.js | `4260ded5a757153baf68fa6c9a8f86e4bea7330874ee0dcbc24eebaeba08ee8f` | `4260ded5a757153baf68fa6c9a8f86e4bea7330874ee0dcbc24eebaeba08ee8f` | 一致 |
| tests/wave3-account-ui.test.js | `b4a579a23a1146878e4d9949b29e1fa9cdd4a427bae168e32c1e9109cc959194` | `b4a579a23a1146878e4d9949b29e1fa9cdd4a427bae168e32c1e9109cc959194` | 一致 |
| tests/wave3-core-pages.test.js | `a873b25b0512af90bd8ff9deb46ed473c55d5fa025e7b1f6c31356b60856b9d7` | `a873b25b0512af90bd8ff9deb46ed473c55d5fa025e7b1f6c31356b60856b9d7` | 一致 |
| utils/account.js | `c7856c009fa894741c8502d57a7515c5c7211c20d217c3b18c5f3689b4153af9` | `c7856c009fa894741c8502d57a7515c5c7211c20d217c3b18c5f3689b4153af9` | 一致 |
| utils/catalog.js | `539fbc89f285d14b14ab0ceb7f1cb178a44cc99fc339566e86b0f389e21a8c6b` | `539fbc89f285d14b14ab0ceb7f1cb178a44cc99fc339566e86b0f389e21a8c6b` | 一致 |
| utils/cooking.js | `52d8b1a0bdbc4abd621851074b388d95f1761a89855d335f7fa992d734cfc485` | `52d8b1a0bdbc4abd621851074b388d95f1761a89855d335f7fa992d734cfc485` | 一致 |
| utils/discovery.js | `a4cb63d427f50c2a906988cb971757b7ed1927caa8635985074e74c0f56deab0` | `a4cb63d427f50c2a906988cb971757b7ed1927caa8635985074e74c0f56deab0` | 一致 |
| utils/journal.js | `41da67764a9f51c6e3dce90174b93b59fd2fd75f9e8c65ed9aa2da635696e5f4` | `41da67764a9f51c6e3dce90174b93b59fd2fd75f9e8c65ed9aa2da635696e5f4` | 一致 |
| utils/life.js | `aab779673cae30114444acb7c2e7097c4f5ed7208c3d41dbe0effc42e2e6cf81` | `aab779673cae30114444acb7c2e7097c4f5ed7208c3d41dbe0effc42e2e6cf81` | 一致 |
| utils/personal-recipes.js | `fc8efe4a59040e7cb26e5c8e6c1ed20542d3f3a8e83c2dae629565b0d1f3b3a1` | `fc8efe4a59040e7cb26e5c8e6c1ed20542d3f3a8e83c2dae629565b0d1f3b3a1` | 一致 |
| utils/share.js | `bcabc86b5c00bc1bbcc69c769ea60ed9b83b9f42326143669e1b679a13c0e179` | `bcabc86b5c00bc1bbcc69c769ea60ed9b83b9f42326143669e1b679a13c0e179` | 一致 |
| utils/shopping.js | `dd12ecd60ca2bc2d4f85893693adfd7933356aaf988595a47e5078b77d5adecc` | `dd12ecd60ca2bc2d4f85893693adfd7933356aaf988595a47e5078b77d5adecc` | 一致 |
| utils/state.js | `dd8e28e4df6be9a89c427daa059927923843733200790de0093a72f3eef31257` | `dd8e28e4df6be9a89c427daa059927923843733200790de0093a72f3eef31257` | 一致 |
| utils/storage.js | `079bfdd44af0a09ab75aab3a504d1356e2755fb0fe8f30d3e47eca696f980327` | `079bfdd44af0a09ab75aab3a504d1356e2755fb0fe8f30d3e47eca696f980327` | 一致 |
| utils/today.js | `9841b4d27cc601ad3dc563f81fd4b19869e103cd7795b1a1474c6d72418e24e3` | `9841b4d27cc601ad3dc563f81fd4b19869e103cd7795b1a1474c6d72418e24e3` | 一致 |
| utils/transfer.js | `9b520cfa1c7d851a40fc7d5f873d1e0f97515ba3c66013635853137a83f3d54b` | `9b520cfa1c7d851a40fc7d5f873d1e0f97515ba3c66013635853137a83f3d54b` | 一致 |
| utils/trends.js | `c2c36dbef1be9a1699f41f54a9d737b82d1132dcc976ed4c997e75f5cccea743` | `c2c36dbef1be9a1699f41f54a9d737b82d1132dcc976ed4c997e75f5cccea743` | 一致 |

## 全量 Harmony V4.1 功能/UI 当前边界

W3-C 本机备份与 life-v1 Node 证据已完成，不能据此宣称小程序与 Harmony V4.1 端到端 parity 完成。当前仍有以下功能、内容或平台证据缺口：

- 公共菜谱内容仍不是鸿蒙正式目录的等价证据：小程序当前随包目录仍以少量本地合成菜为主，正式目录的 active/legacy、manifest、版本更新、图片完整性和筛选语义尚未做跨端内容核对。
- 生活工作区的周期计划/习惯、发生日、回顾的完整鸿蒙交互与跨端行为仍需逐项核对；本轮 W3-A/W3-B 的 Node 用例通过只证明对应模拟逻辑，不证明全量页面 UI 对齐。
- 提醒规则编辑、重复日、启停、到时记录/稍后/忽略和系统提醒授权仍未在微信平台验证； HarmonyOS reminderAgentManager 不能原样移植，微信等价机制或降级路径尚未完成设备验收。
- 账号、真实服务会话、私有菜谱服务端流程、真实相册/照片选择与上传仍未在微信账号和设备上验证；本轮只覆盖本机菜谱/草稿结构备份，照片文件明确排除。
- HarmonyOS Health Service 导入没有对应的微信真实能力验证；分享面板、后台恢复、权限失败和真实文件取回也没有平台证据。
- V4.1 A–G 全页面的视觉层级、暗色/大字号/窄屏、读屏和真实交互状态没有逐页实机走查。
- 微信平台编译、DevTools Service Port/GUI bridge、真实沙盒文件 I/O、真实冷启动与物理设备体验均未验证；本机测试是 Node 模拟/静态检查，不能替代这些证据。

本轮确切阻塞是 owner 选择保持 CLI Service Port 关闭，加之 GUI bridge 和物理 wx storage 不可用；因此没有启动、启用、编译、预览或上传，也没有把本机备份完成写成跨端 parity。W3-C 使用持久恢复标记处理多键写入失败并可回滚/恢复；Node 测试覆盖该路径，但微信平台的物理多键原子性仍未得到验证。

## Item 25 关闭建议

本任务（W3-C 最终整合复测与 F 盘同步）的 done-means 已满足：owner 决议逐项落地并有专属测试；15 条指定 Node 命令均 exit code 0；59/59 JS `node --check` 通过；C→F 非配置树 153/153 哈希一致，目标独有文件保留规则已执行，两个 project 配置未同步；平台阻塞和未覆盖范围已明确记录。

Item 25 是全量“微信小程序 V4.1 功能/UI 适配”总项，其 done-means 尚未全部满足：正式目录内容、完整生活/提醒/账号/照片/健康导入/分享链路、全页面 UI 对齐，以及微信平台编译、真实沙盒 I/O、冷启动、设备体验和跨端实际互导仍缺证据或未完成。因此只建议 coordinator 标记 W3-C 整合复测/同步子项完成，**不建议关闭 Item 25**；继续保持总项开放，直到全量 parity 与平台验收的 done-means 具备。