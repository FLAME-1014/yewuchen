# HarmonyOS 本机自动化复核（2026-12-17）

本附记更新 `qa/v41-harmony-2026-12-14.md` 中本机测试状态；保留原报告及其当日设备观察。此次重跑本机自动化与环境核对，没有修改 `app/` 源码、构建配置、推进计划或 QA 索引，也没有启动设备、安装 HAP、授予权限或操作个人资料。Hvigor/Hypium 运行更新了本机生成的测试报告。

## 结果

| 检查 | 环境/对象 | 结果 | 边界 |
| --- | --- | --- | --- |
| HAP 产物身份 | `app/entry/build/default/outputs/default/entry-default-signed.hap` | 5,125,091 bytes；mtime `2026-12-13 20:41:23 +08:00`；SHA-256 `166F4BF9D5D2549217DAF7E99B5A4E1B72DDC27478AF1C29A248041C1560330A` | 仍是 12-13 产物，本轮没有重建 |
| 包内模块与 rawfile | HAP 内 `ets/modules.abc` 及 16 个 `resources/rawfile/` | modules.abc SHA-256 `83828980C5962F904A6C5330503B6B1D631636CF2E5AADB4A704205FA913AE30`，与现存编译中间件一致；rawfile 16/16 与当前目录逐字节匹配 | HAP 不含源码输入清单或 Git commit；不能据此证明所有 ArkTS 文件对应当前工作树 |
| Hypium | DevEco 内置 Hvigor 6.26.20；OpenHarmony SDK/toolchain 26.0.1.120 | `hvigorw test -m module --no-daemon`：退出码 0，18/18 通过 | 输出 ArkTS 异常处理及 `CatalogSync` 的 `createMd` / `update` / `digest` 兼容警告；CLI 另有 Hvigor 6.21.1，测试使用 DevEco 内置版本 |
| 私有菜谱控制器回归 | Node v24.15.0 | `node --test app/scripts/private-recipes-regression.test.cjs`：退出码 0，10/10 通过 | 本机 Node 回归，不是线上账号服务验收 |
| 设备枚举 | `hdc list targets -v` | 1 个 USB Offline，0 个在线 HarmonyOS 目标 | 未安装或操作 Offline 设备 |
| 模拟器状态 | DevEco 已安装的 HarmonyOS emulator 配置 | 现有配置 API 19 与 API 22，均低于 HAP compatible API 24；API 22 的 nova 15 Pro 保留持久 userdata，不能当空白隔离实例。当前运行的 emulator/qemu 进程属于 Android | 设备验收仍阻塞；不启动未知或带个人数据的模拟器 |
| 空白检查 | `git diff --check app` | 退出码 2 | 指向已有 `app/entry/src/main/ets/data/LifeReminderService.ets:116` 文件末尾空行；本次未修改该源码 |

HAP 身份与包兼容信息沿用原报告核对结果：`com.example.oneday`，版本 `1.0.0` / code `1000000`，compatible API 24、target API 26。原报告中的源码输入清单 SHA `EF101634949464BBD0E47566352F210B3D8EDEF1B33FAAF3AF4F2A52208B8FA3` 只标识原报告所算工作树；此次不声称重新计算或与当前 HAP 输入对应。

## 当前结论

本机 Hypium 与私有菜谱回归可重复通过。它们不代替 A–G 设备体验、通知投递、Health Service 授权、系统返回/键盘、文件恢复、相册或迁移往返。要解除设备阻塞，需要有空白隔离且 API≥24 的 HarmonyOS 目标，并从冻结的当前源码输入重新构建带输入清单的 HAP，再记录目标与设备场景结果。

既有基线详见 [HarmonyOS 设备验收报告](v41-harmony-2026-12-14.md)。
