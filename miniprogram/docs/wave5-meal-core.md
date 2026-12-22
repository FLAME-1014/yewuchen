# Wave 5 餐食核心缺口修复

2026-12-21。本轮核对了微信小程序当前源码、miniprogram/docs/contract.md、HarmonyOS Cooking.ets、MealShopping.ets 与 Index.ets，并以当前实现复现入口行为。

## 实际差异

共享 utils/cooking.startCooking() 原先只检查阶段、步骤卡片和步骤数量。一个仍处于 list 阶段、含有未购买食材的餐食可以直接调用它进入 cook；bought 含不存在的键或重复键时也没有被拒绝。今日页和烹饪页各自已有待买门禁，因此旧页面回归没有暴露共享入口的缺口，采购页的开始入口仍可能绕过它。

完成页已有当前合同要求的行为：评分和实际分钟可以留空；同一 mealId 再次提交不新增记录；写入失败保留用户输入并保留原餐食阶段。本轮用独立测试复核这些行为，没有重写 pages/done/index.js。

## 最小修复

- utils/cooking.startCooking() 校验清单条目键必须与名称和单位一致，bought 必须是唯一且属于当前清单的键，并要求所有食材已买齐。
- startCooking() 拒绝未来日期，拒绝缺少有效选菜卡片或损坏步骤游标；对已经处于 cook 的同一餐保留现有步骤并返回同一对象。
- finishMeal() 增加未来日期门禁，与 HarmonyOS 完成流程保持一致。
- 新增 tests/wave5-meal-core.test.js，覆盖缺料、损坏 bought 键、未来日、重复开始、同餐恢复，以及完成页空回顾、同 mealId 幂等和失败留值。

## 验证结果

通过：

- node tests/wave5-meal-core.test.js：2 项通过。
- node tests/integration.test.js：8 项闭环通过。
- node tests/trends-today.test.js：退出码 0。
- node --check utils/cooking.js、node --check pages/done/index.js、node --check tests/wave5-meal-core.test.js：全部通过。
- node scripts/check.js：全部通过；扫描 60 个 JS、21 个 WXML，绑定方法和页面资源完整。

指定的既有测试最初含有两类与本轮冻结合同冲突的旧夹具，已在测试文件中按当前合同做最小校正：

- tests/shopping-cooking.test.js 与 tests/trends-today.test.js：在直接调用 startCooking() 的测试餐食上补齐 bought 清单，保留原有步骤边界、幂等完成和趋势断言。
- tests/wave3-core-pages.test.js：统计边界中的未来日期改为仅构造 list 阶段的计划餐食，不再让未来餐食绕过“未到安排日期”门禁进入烹饪。

校正后通过：

- node tests/run.js：23 项通过。
- node tests/wave3-core-pages.test.js：全部通过。
- node tests/integration.test.js：8 项集成闭环通过。
- node tests/wave5-meal-core.test.js：2 项通过。
- node scripts/check.js：全部通过；扫描 60 个 JS、21 个 WXML，绑定方法和页面资源完整。
- node --check utils/cooking.js、node --check pages/done/index.js、node --check tests/shopping-cooking.test.js、node --check tests/trends-today.test.js、node --check tests/wave3-core-pages.test.js、node --check tests/wave5-meal-core.test.js：全部通过。

未运行微信开发者工具、编译或真机验证；本报告只证明 Node 源码和静态检查结果。没有读取真实用户数据，也没有修改 WXML、WXSS、目录、state/storage/transfer、app 配置或外部文件。
