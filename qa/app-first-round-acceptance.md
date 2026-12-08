# 一人食 App 首轮离线流程 · 独立验收（模拟器）

日期 2026-12-07 · 验收人 dsh（非 App 实现者）· 只读验收，未改 `app/` 与 `backend/`，新增文件全部在 `qa/`。

## 一、被测包与环境

| 项 | 值 |
| --- | --- |
| HAP | `D:\orca\projects\叶无尘的自我修养\app\entry\build\default\outputs\default\entry-default-unsigned.hap` |
| 大小 / 时间 | 165485 B · 2026-12-07 18:32:10 |
| sha256 | `AED4EBEC34A87DE7E91A1C35D3DBC68595698FEF8E6CA0DC5B5B0AD72330EB3D` |
| 包名 / 入口 | `com.example.oneday` · `EntryAbility`（工程从 `pages/Index` 启动） |
| 设备 | Mate 90 Pro 模拟器（`devModel PHEMU-FD00`），API 26（HarmonyOS 7.0.0.107 SP8），1280×2832，density 560 |
| 工具 | hdc 3.2.0f；Emulator 26.0.0.821（Windows Hypervisor Platform） |
| 宿主 | Windows 桌面，模拟器与 hdc 均在本机 |

安装与启动命令（本轮实际执行）：

```powershell
$hdc = 'D:\DevEco Studio\sdk\default\openharmony\toolchains\hdc.exe'
& $hdc -t 127.0.0.1:5555 install -r app\entry\build\default\outputs\default\entry-default-unsigned.hap
& $hdc -t 127.0.0.1:5555 shell aa start -a EntryAbility -b com.example.oneday
& $hdc -t 127.0.0.1:5555 shell uitest uiInput keyEvent Back   # 系统返回键
```

驱动方式：`Emulator.exe -instance "Mate 90 Pro" -uiLayout -i` 读控件树（每步存 `qa/app-evidence/layouts/`）、`-click <widgetId>` 点击、`-screenshot` 截图。点击走的是真实控件命中，不是内部状态注入；断言全部读控件树里的文本，不读 App 代码。

数据来源：App 随包离线配方，未连后端，未启动任何服务。

## 二、对照基准

- `qa/recipes.json` 与 `qa/expected-results.json` 的 1 人份数值：番茄炒蛋 = 番茄 2 个 + 鸡蛋 2 个；番茄豆腐汤 = 番茄 1 个 + 豆腐 1 块；双选合并为番茄 3 个、鸡蛋 2 个、豆腐 1 块。
- 首轮联调的行为口径：D1 空选按钮可点并提示；D2 用量增加撤销已买并提示、持平或减少保留；只保存本次会话。

## 三、逐步结果

| 步 | 操作 | 预期 | 实际（控件树文本） | 判定 | 证据 |
| --- | --- | --- | --- | --- | --- |
| A00 | 冷启动 | 选菜页、`一人份 · 未选择`、两菜均`未选`、按钮`生成采购清单` | 完全一致 | 通过 | `A00-initial.png` |
| A01 | 不选菜点生成 | 停留选菜页，提示`先选一道菜，再生成清单` | 停留选菜页，提示条出现在按钮上方（top 2378 < 按钮 2496），未进入清单 | 通过 | `A01-empty-toast.png`、`layouts/A01*` |
| A02 | 选「番茄炒蛋」 | `一人份 · 已选 1 道`、该行`已选`、按钮`（1 道菜）` | 一致 | 通过 | `A02-single-selected.png` |
| A03 | 生成 | 清单页、`1 道菜 · 一人份`、2 行 番茄 2 个 / 鸡蛋 2 个、`已买 0 / 2`、提示`已按 1 道菜合并生成` | 一致 | 通过 | `A03-list-single.png` |
| A04 | 点番茄行 | 该行`已买`、`已买 1 / 2`、行数数量不变 | 一致 | 通过 | `A04-bought-tomato.png` |
| A05 | 点鸡蛋行 | `已买 2 / 2`，两行`已买` | 一致 | 通过 | `A05-bought-both.png` |
| A06 | 点底部`返回修改选菜` | 回选菜页并回显`已选 1 道`、该行`已选` | 一致 | 通过 | `A06-back-to-pick.png` |
| A07 | 加选「番茄豆腐汤」 | `已选 2 道`、按钮`（2 道菜）` | 一致 | 通过 | `A07-two-selected.png` |
| A08 | 生成 | 3 行：番茄 3 个（来源两菜）、鸡蛋 2 个、豆腐 1 块；番茄因用量 2→3 回退`未买`并提示`番茄用量增加，已改回未买`；鸡蛋保持`已买`；`已买 1 / 3` | 逐项一致，番茄单行合并、来源显示`番茄炒蛋、番茄豆腐汤` | 通过 | `A08-list-two-reset.png` |
| A09 | 在 3 个粒度上标番茄已买 | `已买 2 / 3` | 一致 | 通过 | `A09-tomato-bought-at-3.png` |
| A10 | 返回、取消汤、重新生成（番茄 3→2） | 2 行 番茄 2 个 / 鸡蛋 2 个；番茄保留已买、无复位提示；豆腐消失 | `已买 2 / 2`，番茄与鸡蛋均`已买`，提示为`已按 1 道菜合并生成`（无用量提示），豆腐行不存在 | 通过 | `A10-decrease-retain.png` |
| A11 | 清单页按系统返回 | 回选菜页并回显`已选 1 道` | 一致 | 通过 | `A11-system-back.png`（`hdc uitest uiInput keyEvent Back`） |
| A14 | 再双选生成后标豆腐 | 豆腐行可标`已买`，`已买 2 / 3` | 一致 | 通过 | `A14-tofu-bought.png` |
| A15 | 返回取消汤后生成 | 豆腐行完全消失，`已买 1 / 2` | 一致 | 通过 | `A15-remove-tofu.png` |
| A16 | 再加回汤生成 | 豆腐重新出现且为`未买`（消失即清除标记） | 一致，`已买 1 / 3` | 通过 | `A16-readd-tofu.png` |
| A17 | 强制停止进程后重开 | 回到空选态（当前只存会话内状态） | `一人份 · 未选择`，两菜`未选` | 符合现状 | `A17-relaunch.png` |

补充：空选提示条在点击后出现，3 秒后再取控件树已无提示文本（`layouts/A12-toast-gone.md`），与「约 1.8 秒消失」的说明一致；未做毫秒级计时。

## 四、可复现的结论

1. 空选不会进入清单页，提示条在按钮上方出现并在数秒内消失（A01、A12）。
2. 单选生成、行数数量、单位与 `qa/expected-results.json` 的 TC-02 完全一致（A03）。
3. 已买可逐行切换，切换不改行数与数量；两条返回路径（底部按钮、系统返回键）都回显当前选择（A04–A06、A11）。
4. 双选合并正确：番茄合并为单行 3 个并注明来源，鸡蛋 2 个、豆腐 1 块各自成行（A08）。
5. 用量增加会撤销该项已买并给出提示，未涉及的鸡蛋保持已买；用量减少（3→2）保留已买且不再提示（A08、A10）。
6. 食材移出清单后行消失，重新加入时回到`未买`（A15、A16）。
7. 进程重启回到空选态，未做跨次恢复（A17）。

与 `qa/recipes.json` 独立推导的数值零差异；本轮未发现 App 与合同数值不符之处。

## 五、未测项

- 鸿蒙真机、系统返回手势以外的触摸操作（本轮是控件注入点击，不是手指滑按）、长按/双击。
- 读屏（TalkBack）、字体放大、深色模式、横竖屏与折叠态、状态栏安全区在刘海屏实机上的表现。
- 冷启动耗时、内存占用、连续快速点击与并发。
- 后端联调与在线接口（本轮目标是离线首轮流程，App 未发任何网络请求）。
- HAP 签名与上架形态：本轮安装的是 `entry-default-unsigned.hap`，模拟器接受未签名包，真机是否同样接受未验证。
- 跨次持久化：当前实现即不保存，属于产品待决，不算缺陷。

## 六、产品待决项

1. **D1 空选**：现在是按钮可点 + 提示，未禁用。是否改为禁用，需要产品定。
2. **D2 改菜重算**：现在是「增加则撤销、持平或减少保留」。与原型一致，但与「全部复位」口径不同，需产品确认。
3. **跨次打开**：现在重启即清空选择与已买；是否需要恢复清单待定。
4. **清单页返回入口**：只有底部`返回修改选菜`和系统返回键，没有标题栏返回箭头（`prototype/` 有两条入口）。是否补齐需设计/产品定。
5. **展示细节**：行文本存在双空格（`番茄  2 个`）；`已买 x / y` 只有文字、无进度条；清单页没有「清空清单」。均不阻断，按视觉方向定稿时一并处理。
6. **已买落库**：接口没有 `purchased`/`key` 字段，已买只在 App 内存里；要不要持久化需先改契约。

## 七、阻塞

无。模拟器（API 26）可用，HAP 安装与启动均成功；执行中发现截图工具在目录不存在时会落到 `D:\Pictures`，已删除那一张，最终证据全部在 `qa/app-evidence/`。

## 八、证据清单

截图在 `D:\orca\projects\叶无尘的自我修养\qa\app-evidence\`（16 张，1280×2832）：

| 文件 | sha256（前 16 位） | 内容 |
| --- | --- | --- |
| `A00-initial.png` | `44247319F0A4E0DB` | 冷启动选菜页，未选择 |
| `A01-empty-toast.png` | `5C568355A9CA7B89` | 空选点生成的提示条 |
| `A02-single-selected.png` | `ABCDB044C05B85F8` | 单选番茄炒蛋，按钮带「（1 道菜）」 |
| `A03-list-single.png` | `E43A49D8075E95AC` | 1 道菜清单，已买 0 / 2 |
| `A04-bought-tomato.png` | `CA8D1E4E8E9310DF` | 番茄已买，1 / 2 |
| `A05-bought-both.png` | `4ECFD5144AD4CE4F` | 两行已买，2 / 2 |
| `A06-back-to-pick.png` | `5348A9A172160C5D` | 底部返回后回显已选 1 道 |
| `A07-two-selected.png` | `CDB412643732F9FB` | 双选，已选 2 道 |
| `A08-list-two-reset.png` | `83BC3371C94E859E` | 双选清单，番茄 3 个回退未买并提示 |
| `A09-tomato-bought-at-3.png` | `0A1D25FDF9D7419C` | 3 个粒度标已买，2 / 3 |
| `A10-decrease-retain.png` | `93F69ED351A7779A` | 3→2 保留已买，2 / 2，豆腐消失 |
| `A11-system-back.png` | `B2FD6FBB9134051D` | 系统返回键回选菜页 |
| `A14-tofu-bought.png` | `58D085F3E5F27A1F` | 豆腐已买，2 / 3 |
| `A15-remove-tofu.png` | `1C0C44EBBF855366` | 取消汤后豆腐行消失 |
| `A16-readd-tofu.png` | `21F586F1E1E1C17F` | 重新加回，豆腐回到未买 |
| `A17-relaunch.png` | `A5F0FA9814A4E42E` | 重启后回到空选态 |

控件树快照在 `qa/app-evidence/layouts/`（27 份 `analysis.md`，按步骤命名），可逐字复核上表里的每段文本。
