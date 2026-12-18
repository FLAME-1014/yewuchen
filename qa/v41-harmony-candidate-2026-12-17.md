# HarmonyOS V41 候选构建与设备门槛（2026-12-17）

任务 V41-HM-02 / P1。执行目录 F:/AI/hmDevCode/yewuchen；本报告只记录 HarmonyOS 证据，跨端计划与索引由中控维护。

## 结论

已从已推送基线 ebdece60a42bf8898b679efbe20715c6373936e0 重建 signed HAP，完整编译、打包、签名及产物核验通过；151 项构建输入在前后未漂移。API≥24 设备门槛仍阻塞：hdc 列表为空，HarmonyOS 模拟器配置仅 API 19 和 22；API 22 配置存在持久化 userdata。本轮没有安装 HAP 或启动不兼容设备，也没有操作身份不明设备或资料。

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| 新 signed HAP | 5,125,091 bytes | B6DCEC50B5E7D354CE7E450BEA784738A6BE44B98DB404DDC8A4B0CC22E5EC80 |
| 新 unsigned HAP | 5,070,567 bytes | 9936DD11F35E20960BBE1BA6520E1CB60B146062646741DA0B61A60862792EB4 |
| 旧 signed HAP（已保留） | 5,125,091 bytes | 166F4BF9D5D2549217DAF7E99B5A4E1B72DDC27478AF1C29A248041C1560330A |

新 signed 包位于 app/entry/build/default/outputs/default/entry-default-signed.hap；旧包完整保留在忽略目录 app/.cache/v41-hm-02/previous-build/。新包身份为 com.example.oneday，1.0.0 / code 1000000，module entry / EntryAbility，设备类型 phone/tablet/2in1。pack.info compatible API 24、target API 26；module.json min API 60101024（API 24）、target API 260000026（API 26）。没有调整 SDK 或门槛。

## 输入绑定与构建

Git HEAD 和 origin/main 均为 ebdece60a42bf8898b679efbe20715c6373936e0，app/ 源码无差异。冻结输入包含 AppScope、entry/src、构建清单、Hvigor 配置/脚本、依赖/锁文件、lint 与测试脚本。150 个 tracked 文件与 Git 对象吻合；另 1 项是 Git 忽略的本机 app/build-profile.json5。源码树对象 dac47214a8274e1b40c5e53c03f5e8e44ae37e72。151 项清单在 app/.cache/v41-hm-02/inputs.before.json 与 inputs.after.json，两个清单 SHA-256 均为 2EDD494875D77A5B10829EB9324BBACD2322C22EF7821CF54541AEBB5CDF5529，前后字节相同。签名配置仅记文件 SHA-256 455B8AAE5E63DD7E0034417A1D0B72BF559EB227C969E1873E7BCB5D4EE0121B 与尺寸；未输出证书、私钥或口令，也未加入 Git。

环境：Windows 11，DevEco Studio 26.0.1.290；DevEco 内置 Hvigor/OHOS 插件 6.26.20、Node 24.14.1、JBR 25.0.2；OpenHarmony SDK/toolchain 26.0.1.120。机器另有 Hvigor 6.21.1 命令行工具，本轮未使用。

在 app/ 工作目录执行：

    & 'D:\DevEco Studio\tools\hvigor\bin\hvigorw.bat' assembleHap -m module --no-daemon --no-incremental

构建前将被忽略的 app/entry/build/ 整体保存在 app/.cache/v41-hm-02/previous-build/，从空输出目录全量构建；没有删除旧包或改变依赖、SDK/API。退出码 0、BUILD SUCCESSFUL；33/33 Hvigor 任务执行、0 项 up-to-date，包括 CompileArkTS、PackageHap、SignHap。脱敏日志 app/.cache/v41-hm-02/assemble.log 的 SHA-256 为 C5B6115FB4E3D62C6E0177EC881292386ED7ABF5C90E4B25B95A57E98AFFC703，结果与退出码保存在 assemble.result.json。

python app/.cache/v41-hm-02/verify-build.py 独立核验输入、ZIP/CRC、module.json、pack.info、profile、字节码及 rawfile 映射并通过。签名包 ets/modules.abc 与本轮 loader_out 完全一致，SHA-256 83828980C5962F904A6C5330503B6B1D631636CF2E5AADB4A704205FA913AE30；16/16 rawfile 和源码逐字节一致。profile 的 main_pages.json、backup_config.json 与源码一致；离线菜谱为 contentVersion 2.0.0、15 active / 14 legacy。unsigned 包含 90 项，signed 包含 91 项，两者数据一致且签名包多 .pages.info。

本轮完整编译的 160 条 ArkTS 警告与忽略目录的既有构建日志逐条相同：包含 CatalogSync、HealthServiceImport 系统能力警告，以及 AccountRepository PATCH、LifeWorkspace fill 关于 API 26 相对于 compatible API 24 的提示。无新增警告差异。

## 自动化与设备门槛

源码未变且构建成功，没有重跑全部自动化。qa/v41-harmony-recheck-2026-12-17.md 记录 Hypium 18/18、私有菜谱回归 10/10；它们仍只代表自动化检查，不代表当前 HAP 的设备验收。

DevEco hdc 3.2.0f。两次 hdc list targets -v 均返回 [Empty]；另一行只有短文本“hdc”，无目标 ID。检查期间仅启动本轮新建的 SDK hdc server，之后关闭并确认该进程退出。无 HarmonyOS 在线设备。保存的 phone 模拟器为 API 19（1260×2720，x86，density 520）和 API 22（1320×2856，x86，density 560）；已安装镜像最高 API 22，API 22 配置含 userdata.img.qcow2。当前运行的 emulator/qemu 进程属于 Android。没有启动设备或进行安装。

设备准入仍阻塞，A–G 原生流程、深浅主题、大字号、键盘/系统返回、相册、恢复、提醒与 Health Service 均未测。本轮没有新复现的 P0/P1 或 P2/P3，app/ 源码变更为零。恢复需要 API≥24 在线 HarmonyOS 目标，或 API≥24 镜像上的空白隔离模拟器且确认无个人资料。确认 API 和隔离状态后，再用本报告 SHA 对应的包执行 qa/v41-acceptance-followup-2026-12-17.md 的 A–G 场景。

## 差异与复核入口

唯一 tracked 新增是本报告 qa/v41-harmony-candidate-2026-12-17.md。git diff --check ebdece60a42bf8898b679efbe20715c6373936e0 -- app 通过。本机忽略证据目录为 app/.cache/v41-hm-02/；未 commit/push。复核命令：

    python app/.cache/v41-hm-02/snapshot.py before
    python app/.cache/v41-hm-02/snapshot.py after
    python app/.cache/v41-hm-02/verify-build.py
