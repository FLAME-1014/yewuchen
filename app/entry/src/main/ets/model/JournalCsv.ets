import { CatalogRecipe, RecipeIngredient } from '../data/Recipes';
import { Journal } from './Journal';
import { cookedMeals } from './Cooking';

function csvCell(text: string): string {
  const plain = /^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + plain.replace(/"/g, '""') + '"';
}

function partLabel(part: RecipeIngredient): string { return `${part.name} ${part.quantity} ${part.unit}`; }

export function journalCsv(journal: Journal, builtIn: CatalogRecipe[] = []): string {
  const recipes = builtIn.concat(journal.local?.recipes ?? []);
  const names = new Map<string, string>();
  for (const recipe of recipes) { names.set(recipe.id, recipe.name); }
  for (const meal of journal.meals) {
    for (const recipe of meal.recipeSnapshots ?? []) { if (!names.has(recipe.id)) { names.set(recipe.id, recipe.name); } }
    for (const card of meal.cards) { if (!names.has(card.id)) { names.set(card.id, card.name); } }
  }
  const rows: string[][] = [['日期', '类型', '项目', '数值', '单位', '餐次', '评分', '说明']];
  for (const e of journal.entries) {
    const kind = e.kind === 'water' ? '饮水' : e.kind === 'sport' ? '运动' : '睡眠';
    rows.push([e.day, kind, e.label, String(e.amount), e.kind === 'water' ? 'mL' : '分钟', '', '',
      e.kind === 'sleep' ? `${e.start} 至 ${e.end}` : '']);
  }
  for (const meal of cookedMeals(journal)) {
    const dishes = meal.recipeIds.map((id: string): string => names.get(id) ?? id);
    const slot = meal.slot === 'breakfast' ? '早餐' : meal.slot === 'lunch' ? '午餐' : meal.slot === 'dinner' ? '晚餐' : '';
    rows.push([meal.day, '自炊', dishes.join('、'), meal.actualMinutes?.toString() ?? '',
      meal.actualMinutes === undefined ? '' : '分钟', slot, meal.rating?.toString() ?? '', '']);
  }
  for (const record of journal.local?.cooking ?? []) {
    if (record.selfCooked !== false) { continue; }
    const slot = record.slot === 'breakfast' ? '早餐' : record.slot === 'lunch' ? '午餐' : '晚餐';
    rows.push([record.day, '餐食补记', record.manualMealName ?? '', '', '', slot, '', '非自炊']);
  }
  for (const plan of journal.plans) { rows.push([plan.day, '周计划', plan.title, '', '', '', '', plan.done ? '已完成' : '待完成']); }
  for (const meal of journal.meals) {
    for (const item of meal.items) {
      const sources = item.sources.join('、');
      const manual = item.manualQuantity === undefined ? '' : ` 手动追加 ${item.manualQuantity} ${item.unit}`;
      rows.push([meal.day, '采购', item.name, String(item.quantity), item.unit, '', '',
        `${meal.bought.includes(item.key) ? '已买' : '未买'} ${sources}${manual}`.trim()]);
    }
  }
  for (const id of journal.favorites) { rows.push(['', '收藏', names.get(id) ?? id, '', '', '', '', '']); }
  for (const recipe of journal.local?.recipes ?? []) {
    rows.push(['', '自建菜谱', recipe.name, String(recipe.servings), '基准份', '', '', recipe.ingredients.map(partLabel).join('、')]);
  }
  if (journal.local?.waterGoalMl) { rows.push(['', '饮水目标', '', String(journal.local.waterGoalMl), 'mL/日', '', '', '']); }
  return '\uFEFF' + rows.map((row: string[]): string => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
