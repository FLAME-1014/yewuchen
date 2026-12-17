window.PersonalRecipeSamples = (() => {
  const copy = value => JSON.parse(JSON.stringify(value));
  const row = (name, quantity, unit, raw = '') => ({name, quantity, unit, raw, pending: quantity === null});
  const step = text => ({text, section: ''});
  const recipes = [
    {id:'private-egg', name:'家里的番茄炒蛋', category:'家常菜', difficulty:'easy', mealSlots:['lunch','dinner'], servings:2, timeMinutes:15,
      photo:'assets/dish-tomato-egg.jpg', source:null, updated:'今天',
      ingredients:[row('番茄',2,'个'),row('鸡蛋',2,'个'),row('小葱',null,'','小葱少许')],
      steps:[step('番茄切块，鸡蛋打散。'),step('热锅炒蛋至凝固，盛出备用。'),step('番茄炒软后倒回鸡蛋，调味出锅。')]},
    {id:'private-cabbage', name:'手撕包菜', category:'家常菜', difficulty:'easy', mealSlots:['lunch','dinner'], servings:1, timeMinutes:15,
      photo:'assets/shredded-cabbage.jpg', source:null, updated:'昨天',
      ingredients:[row('包菜',0.5,'颗'),row('蒜',2,'瓣'),row('生抽',null,'','生抽适量')],
      steps:[step('包菜手撕成片，蒜拍碎。'),step('蒜炒香后加入包菜，大火快炒，调味出锅。')]},
    {id:'private-noodles', name:'西红柿鸡蛋挂面', category:'主食', difficulty:'easy', mealSlots:['breakfast','lunch','dinner'], servings:1, timeMinutes:20,
      photo:'assets/tomato-noodle.jpg', source:null, updated:'12 月 10 日',
      ingredients:[row('挂面',1,'把'),row('西红柿',1,'个'),row('鸡蛋',1,'个')],
      steps:[step('西红柿切块，鸡蛋打散炒熟。'),step('炒软西红柿，加水煮开后放入挂面，煮熟后放入炒蛋。')]}
  ];
  function draft() {
    return {id:null, name:'洋葱炒鸡蛋', category:'家常菜', difficulty:null, mealSlots:[], servings:2, timeMinutes:15, photo:null, updated:'今天',
      source:{url:'https://cook.example.com/recipes/onion-egg', site:'cook.example.com', title:'洋葱炒鸡蛋', via:'json-ld', publishedAt:null},
      ingredients:[row('洋葱',1,'个','洋葱 1 个'),row('鸡蛋',2,'个','鸡蛋 2 个'),row('盐',null,'','盐少许')],
      steps:[step('洋葱切丝，鸡蛋打散。'),step('锅中加油，先炒熟鸡蛋盛出。'),step('洋葱炒软后倒回鸡蛋，加盐翻炒均匀。')]};
  }
  function blank() { return {id:null, name:'', category:'', difficulty:null, mealSlots:[], servings:null, timeMinutes:null, photo:null, source:null, ingredients:[row('',null,'')], steps:[step('')], updated:'今天'}; }
  function validate(recipe) {
    if (!recipe.name.trim() || recipe.name.length > 120) return ['name','请填写菜名，最多 120 个字。'];
    if (recipe.category.length > 60) return ['category','分类最多 60 个字。'];
    if (recipe.servings !== null && (!Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.servings > 12)) return ['servings','原方份数请填 1–12 的整数，或留空。'];
    if (recipe.timeMinutes !== null && (!Number.isInteger(recipe.timeMinutes) || recipe.timeMinutes < 1 || recipe.timeMinutes > 600)) return ['timeMinutes','用时请填 1–600 的整数分钟，或留空。'];
    if (!recipe.ingredients.length || recipe.ingredients.length > 60) return ['ingredients','请保留 1–60 项食材。'];
    const keys = new Set();
    for (let index = 0; index < recipe.ingredients.length; index++) {
      const item = recipe.ingredients[index];
      if (!item.name.trim() || item.name.length > 60 || item.unit.length > 12 || item.raw.length > 200) return [`ingredient-${index}`,'请核对食材名称（最多 60 字）、单位（最多 12 字）与原文（最多 200 字）。'];
      if (item.quantity !== null && (!Number.isFinite(item.quantity) || item.quantity <= 0)) return [`ingredient-${index}`,'数量请填大于 0 的数字；不确定用量可选“保留原文”。'];
      const key = `${item.name.trim()}|${item.unit.trim()}`;
      if (keys.has(key)) return [`ingredient-${index}`,'同名同单位的食材重复了，请合并后保存。'];
      keys.add(key);
      if (item.pending && !item.raw.trim()) return [`ingredient-${index}`,'请写下不确定用量的原文，例如“盐少许”。'];
    }
    if (recipe.steps.length > 60) return ['steps','最多保存 60 步做法。'];
    for (let index = 0; index < recipe.steps.length; index++) if (!recipe.steps[index].text.trim() || recipe.steps[index].text.length > 400 || recipe.steps[index].section.length > 60) return [`step-${index}`,'每步请填写 1–400 字，小节名最多 60 字。'];
    if (new TextEncoder().encode(JSON.stringify(recipe)).length > 128 * 1024) return ['name','这份菜谱超过 128 KiB，请精简后保存。'];
    return null;
  }
  return {copy, initial:() => copy(recipes), draft, blank, validate};
})();
