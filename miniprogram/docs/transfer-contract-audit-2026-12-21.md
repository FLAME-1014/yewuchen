# life-v1 迁移合同一致性审计（2026-12-21）

本次只做静态检查，未执行迁移代码、测试、构建、网络请求或生产端点。依据是当前工作区源码、共享样例和测试断言；测试中已有断言不表示本次运行通过。审计开始时 HEAD 为 `494fa804f1b4826abd9ef168b7131f8180d15638`，`miniprogram/` 已是未跟踪目录，因此本报告描述工作区文件，不能用该提交号单独复现小程序部分。唯一新增文件是本报告。

主要发现是：共享 schema 仅在 `data` 显式禁止额外属性，根对象及六类对象定义均未声明该策略，而小程序实际逐层拒绝未知字段。因此，“字段、版本与共享样例一致”可以成立，“接受所有当前 schema 允许的文件”不能成立。Web 还会在解析记录时丢弃额外属性，Android 根对象的额外属性没有进入解析结果；这些行为不能被概括为四端统一保留扩展字段。证据详见下表及对应源码位置。

后端没有定义 life-v1 的 HTTP 上传或同步接口；它已明确健康日志不接收、不同步。这与生活资料留在本机、通过文件迁移的项目边界一致，不是小程序迁移功能的后端阻塞。共享契约 owner 仍需决定未知字段、包内重复和额外语义校验的正式口径；本报告没有代其选定 schema 策略。

本次检查的 `shared/transfer/` 仅有 `life-v1.schema.json` 和 `life-v1.example.json`。相关文字约定位于 `README.md:120–134`、`产品功能地图与生活功能开发计划.md:46–59`；当前计划继续区分端内完整备份与 life-v1，见 `design/v4/推进计划.md:9`、`design/v4/推进计划.md:25`。

下面逐个核对对象的额外属性声明。表中“未声明”按当前 JSON Schema 关键字表示没有禁止额外属性，不表示解析器必然保存这些属性；schema 本身也没有执行数据裁剪的动作。

| 对象位置 | schema 中的显式声明 | 小程序实际处理及证据 |
| --- | --- | --- |
| 根对象 `$` | 未声明；`shared/transfer/life-v1.schema.json:4–23` | 只允许 `kind/version/data`；额外键整包拒绝，错误码 `unsupported-version`；`miniprogram/utils/transfer.js:106–111` |
| `data` | `additionalProperties: false`；`shared/transfer/life-v1.schema.json:9–21` | 只允许六类键且至少一类，额外类别整包拒绝；`miniprogram/utils/transfer.js:9`、`miniprogram/utils/transfer.js:108–111` |
| `data.goals` | 未声明；`shared/transfer/life-v1.schema.json:28–36` | `onlyKeys` 拒绝未知目标键；`miniprogram/utils/transfer.js:54–58` |
| `data.health[]` / `$defs.healthEntry` | 未声明；`shared/transfer/life-v1.schema.json:37–58` | 只允许七个必填字段及 `zoneId/source/sourceId`；`miniprogram/utils/transfer.js:60–70` |
| `data.plans[]` / `$defs.plan` | 未声明；`shared/transfer/life-v1.schema.json:59–66` | 只允许 `id/day/title/done`；`miniprogram/utils/transfer.js:72–75` |
| `data.series[]` / `$defs.series` | 未声明；`shared/transfer/life-v1.schema.json:67–76` | 只允许 `id/title/kind/startDay/endDay/weekdays`；`miniprogram/utils/transfer.js:81–85` |
| `data.occurrences[]` / `$defs.occurrence` | 未声明；`shared/transfer/life-v1.schema.json:77–84` | 只允许 `seriesId/day/status`；`miniprogram/utils/transfer.js:94–97` |
| `data.states[]` / `$defs.state` | 未声明；`shared/transfer/life-v1.schema.json:86–98` | 只允许 `day/mood/energy/note`；`miniprogram/utils/transfer.js:98–102` |

`onlyKeys` 的实现确实遍历所有自有可枚举键，不会先删键再放行，见 `miniprogram/utils/transfer.js:11–16`。`parseJson` 先 JSON 解析或克隆，但 `validateLifeTransfer` 在返回结果前完成上述校验；记录字段不合规报 `schema-invalid`，见 `miniprogram/utils/transfer.js:48–51`、`miniprogram/utils/transfer.js:113–145`。预览再次校验文件，提交另走写库函数，见 `miniprogram/utils/transfer.js:212–216`、`miniprogram/utils/transfer.js:387–400`。所以小程序 life-v1 路径上的未知字段会导致拒绝，不会被静默保存，也不是接收后静默裁掉未知字段。

现有测试直接体现这处差异：`miniprogram/tests/transfer-hardening.test.js:84–90` 构造 `root.extra`、`data.extra`、`goals.extra` 并要求拒绝；其中只有 `data.extra` 被共享 schema 明确禁止。其余两个案例在 schema 对应对象没有被额外属性策略排除。这是源码与断言可证明的接收范围差异，本次没有实际运行 schema 验证器或这些测试。

为核实“丢失还是保留”，沿相关客户端解析入口补充检查了以下行为；这不是一次完整的三端实现审计。

| 路径 | 静态可证明的处理 | 保留或丢失边界 |
| --- | --- | --- |
| HarmonyOS life-v1 | 根、类别及六类对象均用允许键集合校验；`app/entry/src/main/ets/data/LifeTransfer.ets:53–110` | 校验后才返回 parsed，未知字段被拒绝；`app/entry/src/main/ets/data/LifeTransfer.ets:101–129`。不构成静默扩展字段保留 |
| Web life-v1 | 根和类别拒绝未知键；各记录校验主要检查已知字段，然后重新构造对象；`web/src/life-transfer.ts:13–17`、`web/src/life-transfer.ts:31–62`、`web/src/life-data.ts:61–77`、`web/src/local-data.ts:94–106` | 其余内容有效时，未知目标及记录属性可通过这些校验，但在已知字段映射时丢弃；健康清理由 `web/src/local-data.ts:242–245` 完成。该解析路径没有针对这些被丢弃键的提示，后续解析结果不再携带原值 |
| Android life-v1 根对象 | 只读取 `kind/version/data`，未检查根键集合；返回的 `TransferContent` 也没有扩展字段容器；`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:31–33`、`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:60–77` | 其余内容有效时，未知根键不会阻止这里继续解析，但不进入返回结果；重新导出的根也只写三个已知键，见 `android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:45–57` |
| Android life-v1 类别和目标 | 类别使用允许集合，目标要求键集合完全相等；`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:65–69` | 额外类别、额外目标键被拒绝 |
| Android life-v1 其他记录 | 交给 `journalJson.decodeFromJsonElement`；配置只显式设置 `encodeDefaults`，记录类型只有已知字段；`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:13–16`、`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:71–75`、`android/app/src/main/java/com/yirenshi/meals/LifeData.kt:9–22` | 仓库所读代码没有逐键处理，也没有本次查到的对应未知键测试；解码库实际拒绝还是忽略的运行结果未确认，不能据此承诺保留或报告实测拒绝 |

完整 Journal 备份需要另行理解，不能套用 life-v1 的结论。小程序 `validateBackup` 拒绝备份顶层额外键，但对 v3 内部对象先整体克隆，再调用本机模型校验；`miniprogram/utils/transfer.js:323–336`。本机健康、计划、系列、状态及 `local/life` 校验没有通用的额外键排除，见 `miniprogram/utils/journal.js:68–81`、`miniprogram/utils/journal.js:125–145`、`miniprogram/utils/journal.js:158–174`。因此，在已知字段均有效的 v3 备份中，这些位置的额外 JSON 属性可静默留在候选资料中；恢复预览整体克隆，提醒仅删除明确列出的平台状态字段，见 `miniprogram/utils/transfer.js:348–366`。成功写入链也整体克隆，而非按字段重建，见 `miniprogram/utils/state.js:39–57`、`miniprogram/utils/storage.js:95–105`。这是有条件的源码结论，不代表所有备份嵌套对象都允许任意键，也未验证平台实际写入。

如果随后从这种本机资料导出 life-v1，目标、健康、计划、系列、发生记录和状态都会按已知字段构造，未映射的本机扩展字段不在输出中，见 `miniprogram/utils/transfer.js:149–185`。不能把“Journal 备份能保留某些额外属性”当成“life-v1 能无损往返额外属性”。

后端与本机文件合同的关系如下。

| 核实项 | 已证事实与判断 |
| --- | --- |
| 后端是否定义 life-v1 | 通读并检索 `backend/CONTRACT.md:1–300`，未见 `life-v1`、`yewuchen-life-transfer` 的定义或生活资料导入/同步端点。该文件描述公共目录、菜谱导入、采购、账号、私有菜谱和照片 HTTP 契约；不能声称它已定义 life-v1 |
| 上传/同步边界是否完全空白 | 不是完全空白：`backend/CONTRACT.md:240` 明确健康日志只在手机本地，服务端不接收、不同步；`backend/CONTRACT.md:221–242`、`backend/CONTRACT.md:245–255` 定义的是私有菜谱与照片保存/上传 |
| 计划、习惯、目标、状态短记的边界在哪里 | `README.md:120–134` 列明这些记录在本机，并以文件迁移；`产品功能地图与生活功能开发计划.md:50–57` 规定账号用于个人菜谱与照片，健康云同步和后台跨设备传输另行决定。后端第 240 行本身只明确列举健康日志，不能单独扩大其字面范围 |
| `/recipes/import` 是否可承担迁移 | 不能。它接收公开菜谱 URL、返回可编辑草稿，确认后另存账号私有菜谱；`backend/CONTRACT.md:98–111`。这不是接收生活资料 JSON 的通用入口 |
| 缺少单独的 life-v1 章节是否阻塞 | 不阻塞当前本机文件迁移。项目文档已给出独立共享格式及本机边界，小程序模块也仅执行文件与本机写库操作；`miniprogram/utils/transfer.js:387–398`、`miniprogram/utils/transfer.js:451–488`。可由 backend owner 增补指向共享格式的边界说明，但没有据此新增上传接口的必要或授权 |
| 版本和大小能否通用 | 不能混用。后端契约 v1.8、内容版本 2.0.0 及按接口的 KiB/MiB 限制见 `backend/CONTRACT.md:1–14`；life-v1 是文件 `version:1`，小程序本机文件另限 16 MiB，见 `miniprogram/utils/transfer.js:6–7`、`miniprogram/utils/transfer.js:474–484` |

已定义字段和共享样例的兼容性可确认到以下静态范围。

| 内容 | 共享基线与小程序对应点 | 结论 |
| --- | --- | --- |
| 根与类别 | `shared/transfer/life-v1.schema.json:4–20`；`miniprogram/utils/transfer.js:6–9`、`miniprogram/utils/transfer.js:106–120` | kind 常量、数值版本 1、六类键、非空 data、series/occurrences 成对一致；未知属性策略另见前文 |
| 目标 | `shared/transfer/life-v1.schema.json:28–35`；`miniprogram/utils/transfer.js:54–58`、`miniprogram/utils/transfer.js:160–163` | 毫升/分钟、上下限、步长一致；本机 `waterGoalMl` 映射为 `waterMl` |
| 健康 | `shared/transfer/life-v1.schema.json:37–56`；`miniprogram/utils/transfer.js:60–70`、`miniprogram/utils/transfer.js:149–154`、`miniprogram/utils/transfer.js:231–238` | water/sleep/workout、数量范围、label/start/end、可选 zoneId、成对 source/sourceId 一致；本机 sport 双向映射 workout，原 amount/day 保留 |
| 单次计划 | `shared/transfer/life-v1.schema.json:59–65`；`miniprogram/utils/transfer.js:72–75`、`miniprogram/utils/transfer.js:167–169` | id/day/title/done 一致 |
| 系列与发生记录 | `shared/transfer/life-v1.schema.json:67–83`；`miniprogram/utils/transfer.js:76–97`、`miniprogram/utils/transfer.js:170–174`、`miniprogram/utils/transfer.js:288–300` | plan/habit、ISO 星期 1–7、空 endDay、done/skipped 一致；文件 occurrence 不含本机 id，导入时重建为 seriesId:day |
| 每日状态 | `shared/transfer/life-v1.schema.json:85–97`；`miniprogram/utils/transfer.js:98–102`、`miniprogram/utils/transfer.js:175–176`、`miniprogram/utils/transfer.js:306–315` | mood/energy 为 1–5 整数或 null，note 为字符串且至少一项有内容；本机 id 由 day 派生，不导出为额外键 |
| 官方样例 | `shared/transfer/life-v1.example.json:2–14` | 静态逐字段未见小程序校验冲突；覆盖三类健康、目标、单次计划、习惯/发生记录、null 精力和中文短记。不是本次运行通过的证据 |

还有一个目标映射边界需要确认：本机模型允许 `waterGoalMl: 0`，见 `miniprogram/utils/journal.js:155–168`；导出却使用 `journal.local.waterGoalMl || 2000`，会把 0 变为 2000，再执行文件目标范围校验，见 `miniprogram/utils/transfer.js:160–162`、`miniprogram/utils/transfer.js:179–185`。因此，0 不会作为越界文件目标被拒绝，而会输出默认值。0 的产品含义和真实资料中是否存在该值未确认；当前目标断言使用 1750，见 `miniprogram/tests/transfer.test.js:8`、`miniprogram/tests/transfer.test.js:88–93`，没有证明这一边界已被有意接受。建议 owner 明确采用默认值还是提示不可迁移，并补对应兼容样本，不在本次审计改动映射。

文档要求缺席类别保留、空集合新增零项，见 `产品功能地图与生活功能开发计划.md:55`。小程序从当前资料克隆，只合并主动选中且文件存在的类别，空数组不清库，见 `miniprogram/utils/transfer.js:212–225`、`miniprogram/utils/transfer.js:239–320`。目标选择为 true 时即覆盖候选目标，见 `miniprogram/utils/transfer.js:225–230`；页面提供类别选择、总确认勾选和含目标覆盖提示的确认弹窗，见 `miniprogram/pages/data-tools/index.js:181–210`。底层没有独立的 overwriteGoals 参数，报告不能仅凭函数签名宣称已具备单独的目标授权门禁；现有页面是否充分满足 `README.md:132` 的“单独确认”，仍需按产品验收口径确认，未做交互实测。

除了未知键，小程序还有 schema 没有独立表达的拒绝条件。睡眠起止相同时小程序拒绝，但 schema 只分别校验两个时钟字段，见 `miniprogram/utils/transfer.js:69–70` 与 `shared/transfer/life-v1.schema.json:56`。系列结束日不得早于开始日、发生记录必须引用本文件系列并命中日期与星期，见 `miniprogram/utils/transfer.js:81–92`、`miniprogram/utils/transfer.js:131–144`；schema 对应位置只定义字段形状和类别依赖，见 `shared/transfer/life-v1.schema.json:13`、`shared/transfer/life-v1.schema.json:67–83`。实际日期通过本机日历回读检查，见 `miniprogram/utils/journal.js:46–48`；schema 使用 `format: date`，其验证器是否启用格式断言本次未确认，见 `shared/transfer/life-v1.schema.json:26`。日期及系列归属检查有文字依据，见 `产品功能地图与生活功能开发计划.md:57–59`，不应一律当成错误；但 schema 校验成功不能替代这些语义校验。

重复与冲突必须区分发生位置，不能用一个“去重”结论覆盖。

| 情形 | 小程序处理及证据 | 与共享约定的关系 |
| --- | --- | --- |
| 文件内部：健康同 id、计划同 id、状态同 day，内容不同 | 整包拒绝 `schema-invalid`；`miniprogram/utils/transfer.js:38–45`、`miniprogram/utils/transfer.js:122–130` | schema 数组没有按标识唯一约束；文档“同 ID 不同内容保留本机”没有明确包内自相矛盾记录的口径，不能直接推定这种拒绝违约 |
| 文件内部：相同 source/sourceId、不同健康内容 | 除 id 后比较其余内容，不同则整包拒绝；`miniprogram/utils/transfer.js:31–36`、`miniprogram/utils/transfer.js:124–126`；断言见 `miniprogram/tests/transfer-hardening.test.js:97–118` | 共享 schema 仅要求来源字段成对，没有声明来源标识冲突策略；需要文字语义补充 |
| 文件内部：完全相同的健康、计划或状态重复 | 校验允许，合并逐条比较后跳过重复；`miniprogram/utils/transfer.js:38–45`、`miniprogram/utils/transfer.js:192–210`、`miniprogram/utils/transfer.js:240–260`、`miniprogram/utils/transfer.js:306–311`。相同健康重复有断言：`miniprogram/tests/transfer-hardening.test.js:116–118` | 与“重复不增加”相容，但不等于所有端都接受这种文件：Web 的 checkedArray 无条件拒绝重复标识，见 `web/src/life-transfer.ts:25–29`；Android 的计划/状态也要求标识唯一，见 `android/app/src/main/java/com/yirenshi/meals/LifeData.kt:74`、`android/app/src/main/java/com/yirenshi/meals/LifeData.kt:88` |
| 文件内部：系列同 id、发生记录同 seriesId/day | 即使内容相同也拒绝，未先比较内容；`miniprogram/utils/transfer.js:131–143` | schema 未表达这一条件；与前一行不是统一的包内重复规则，不能从 schema 推导 |
| 与本机冲突：同 id/day | 内容相同跳过，不同则保留本机并计冲突；`miniprogram/utils/transfer.js:192–210`、`miniprogram/utils/transfer.js:247–249`、`miniprogram/utils/transfer.js:265–315` | 符合 `README.md:132`、`产品功能地图与生活功能开发计划.md:50`；对应断言见 `miniprogram/tests/transfer.test.js:128–145` |
| 与本机冲突：稳定来源相同但 id 不同 | 除 id 后内容相同才计重复；内容不同计冲突并保留本机；`miniprogram/utils/transfer.js:250–255`；断言见 `miniprogram/tests/transfer-hardening.test.js:137–148` | 不会因来源一致静默覆盖。HarmonyOS 同来源分支无内容比较即计重复，见 `app/entry/src/main/ets/data/LifeTransfer.ets:206–215`；结果都保留本机，但重复/冲突摘要并不一致 |
| 同日起床日已有睡眠 | 新 id 且非已识别的相同来源时，计冲突并跳过，保留本机；`miniprogram/utils/transfer.js:241–260` | 符合 `产品功能地图与生活功能开发计划.md:50` 的未解决睡眠冲突跳过规则；不要求 amount 由时钟重新计算 |
| 本机系列与文件系列内容冲突 | 保留本机系列，并跳过该文件系列的发生记录；`miniprogram/utils/transfer.js:277–300` | 避免将打卡套到另一套系列规则；对应混合场景断言见 `miniprogram/tests/transfer.test.js:138–144` |

这些差异的实际影响是：一个按共享 schema 构造或由较宽松接收器处理过的 v1 文件，可能在小程序/HarmonyOS 被整包拒绝，或在 Web 解析后丢掉扩展信息；含完全相同重复记录的文件也不保证各端都接收。影响是接收范围、往返信息和预览摘要不一致；没有本次用户真实资料丢失、跨端运行失败或生产上传的证据，均不得报告为已发生事故。睡眠原分钟数与时区等已定义字段在小程序映射中保留，不能把未知扩展字段的风险扩大成这些已定义字段已丢失。

现有 transfer tests 可支持的证据及缺口如下，均为读取测试源码的结果。

| 测试位置 | 已有断言 | 尚不能证明的事项 |
| --- | --- | --- |
| `miniprogram/tests/transfer.test.js:83–145` | 导出 kind/version、sport 映射、目标；拒绝版本/未知类别/非法日期/目标步长；发生记录日期/引用/重复；合并保留本机冲突 | “遵循 shared schema”用例实际再次调用同一个手写校验器，没有用独立 schema 引擎判断输出，见 `miniprogram/tests/transfer.test.js:85–94` |
| `miniprogram/tests/transfer-hardening.test.js:62–79` | 读取正式 schema 和 example；比对 kind/version 常量、类别名；用小程序解析器校验整个 fixture，且仅选择 health 做预览，断言未选目标/计划保留 | 没有执行 JSON Schema 验证；没有将官方样例所有类别完整合入、再导出、再导入并逐字段比较 |
| `miniprogram/tests/transfer-hardening.test.js:82–148` | 根/data/goals 未知键拒绝；若干包内冲突和相同健康重复；来源内容变化保留本机 | 两个 transfer 测试文件未见 health/plan/series/occurrence/state 各对象未知键的逐层参数化覆盖；未覆盖每类相同/不同包内重复的统一矩阵 |
| `miniprogram/tests/transfer.test.js:192–234`；`miniprogram/tests/transfer-hardening.test.js:152–171`、`miniprogram/tests/transfer-hardening.test.js:190–251` | 过期预览、旧库备份、部分写失败、取消操作、UTF-8 中文/表情及字节超限等模拟断言 | 不等于微信文件系统、真机写入、跨端恢复或线上验证；本次均未执行 |

建议先由共享契约 owner 决定并明确记录以下口径，再派发实现修改：v1 的根和各类对象是否封闭；若允许扩展，是拒绝、提示后忽略，还是要求无损保留；包内同标识同内容和不同内容是否接受；时钟/系列归属等语义校验如何作为 schema 之外的合同要求。若选择封闭对象，需要同时评估已经被 Android/Web 接受的文件；若选择容忍扩展，需要补足严格拒绝端、Web 裁剪行为及可持久化扩展字段的方案。两条方向都涉及兼容性，本审计不代选 `additionalProperties: false/true`，也不把新增上传能力列为解决路径。

决策落定后，共享 owner 统一更新 `shared/transfer/life-v1.schema.json`、`shared/transfer/life-v1.example.json` 和 `产品功能地图与生活功能开发计划.md:53–59` 的语义文字；需要时同步 `README.md:130–134` 的使用边界。哪些差异能在 v1 内修订、哪些应升级文件版本，必须在决定接收兼容性后确定，不能只改单端校验器。Backend owner 可增加“离线文件格式见 shared；不接收生活记录”的互链说明，这属于文档澄清，不需要创建迁移 HTTP 端点。

如果改变跨端迁移合同，至少需要一起核对下列真实调用方与兼容检查；表中的“需更新”均以最终决策影响相应行为为前提，不表示本次已修改或已验证。

| 责任端/目录 | 已定位的实现与调用入口 | 需一起更新或新增的兼容检查 |
| --- | --- | --- |
| 小程序 | `miniprogram/utils/transfer.js:106`、`miniprogram/utils/transfer.js:156`、`miniprogram/utils/transfer.js:212`；页面接收/确认见 `miniprogram/pages/data-tools/index.js:121`、`miniprogram/pages/data-tools/index.js:191`；涉及本机字段保留时核对 `miniprogram/utils/journal.js:158`、`miniprogram/utils/state.js:39` | 本次所读两个 transfer tests；增加独立 schema 断言、所有类别官方样例往返、逐对象未知键及每类重复矩阵 |
| Android | `android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:45`、`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:60`、`android/app/src/main/java/com/yirenshi/meals/LifeTransfer.kt:84`；记录模型见 `android/app/src/main/java/com/yirenshi/meals/LifeData.kt:9–22`；文件入口见 `android/app/src/main/java/com/yirenshi/meals/TransferSettings.kt:86`、`android/app/src/main/java/com/yirenshi/meals/TransferSettings.kt:104`、`android/app/src/main/java/com/yirenshi/meals/TransferSettings.kt:129` | 补充 parse/export/preview 的共享样例与未知键测试，特别是根字段和实际解码行为；已有 `android/app/src/test/java/com/yirenshi/meals/TransferSnapshotCheck.kt:3–17` 仅证明预览快照检查逻辑，不能当作 schema 覆盖 |
| HarmonyOS | `app/entry/src/main/ets/data/LifeTransfer.ets:101`、`app/entry/src/main/ets/data/LifeTransfer.ets:132`、`app/entry/src/main/ets/data/LifeTransfer.ets:182`；页面调用见 `app/entry/src/main/ets/pages/Settings.ets:212`、`app/entry/src/main/ets/pages/Settings.ets:222`、`app/entry/src/main/ets/pages/Settings.ets:262` | 新增/更新共享样例解析、未知键、包内重复、稳定来源内容冲突分类及导入导出往返；`app/entry/src/test/LocalUnit.test.ets:164–179` 是类别选择/操作门禁断言，不能替代文件合同测试 |
| Web | `web/src/life-transfer.ts:31`、`web/src/life-transfer.ts:64`、`web/src/life-transfer.ts:77`、`web/src/life-transfer.ts:102`；清理/验证见 `web/src/local-data.ts:94`、`web/src/local-data.ts:242`、`web/src/life-data.ts:61`；页面调用见 `web/src/life-ui.ts:515`、`web/src/life-ui.ts:550`、`web/src/life-ui.ts:565` | 更新 `web/tests/life-transfer.test.ts:7–49` 的样例幂等、目标授权、日期/成对类别、类别筛选；补扩展字段是否丢弃的明确断言及新的重复规则 |
| Backend | `backend/CONTRACT.md:98–111`、`backend/CONTRACT.md:240`、`backend/CONTRACT.md:245–255` 定义现有边界；本契约未定义 life-v1 HTTP 调用方 | 若仍为离线文件，仅需按决策补充互链并保持现有 HTTP 范围；无需因 schema 修订新增上传调用方。当前生活数据不进入 HTTP payload 的全调用链测试覆盖未确认，不把本文的契约核对表述成服务端运行证明 |

建议的共同兼容样本应至少覆盖：正式样例所有类别导入后再次导出与二次导入；每层未知字段按 owner 选定策略拒绝/提示/保留及相应往返结果；缺必填、错误类型、未知版本、非法日期/枚举/范围/步长和 series/occurrences 不成对；每类包内相同/不同重复、稳定来源重复、与本机同标识冲突、同日起床睡眠和系列冲突的关联打卡；缺席类别与空集合不清库；目标覆盖授权与取消零写入；原 id、day、amount、null、zoneId、source/sourceId、Unicode 和字节限制。完整 Journal 备份的内部扩展字段应另设样本，不能混进 life-v1 的接收政策。以上是建议后续由对应 owner 实施的检查，本次未运行、未添加测试。

未确认事项包括：项目 owner 对未知字段及包内重复的最终政策；独立 schema 验证器的 `format` 断言配置；Android 记录未知键的运行解码结果；小程序完整官方样例往返、目标单独授权的交互验收、四端互导及真机/文件系统结果。没有据这些缺口阻塞已被授权的离线开发，也没有据此改共享 schema、后端、迁移实现或测试。
