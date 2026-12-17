'use strict';

const path = require('node:path').posix;
const { DIFFICULTIES, MEAL_SLOTS } = require('./discover.cjs');
const hasText = v => typeof v === 'string' && v.trim().length > 0;
const posInt = v => Number.isSafeInteger(v) && v > 0;
function validDraft(r) {
  return r && hasText(r.name) && hasText(r.category) && posInt(r.servings) && posInt(r.timeMinutes) &&
    DIFFICULTIES.includes(r.difficulty) && Array.isArray(r.mealSlots) && r.mealSlots.length > 0 &&
    r.mealSlots.every(v => MEAL_SLOTS.includes(v)) && new Set(r.mealSlots).size === r.mealSlots.length &&
    Array.isArray(r.ingredients) && r.ingredients.length > 0 && r.ingredients.every(i => i && hasText(i.name) &&
      hasText(i.unit) && Number.isFinite(i.quantity) && i.quantity > 0) &&
    Array.isArray(r.steps) && r.steps.length > 0 && r.steps.every(hasText);
}

const categories = { aquatic: '水产', breakfast: '早餐', condiment: '调味品', dessert: '甜品', drink: '饮品',
  meat_dish: '肉菜', semi_finished: '半成品', soup: '汤羹', staple: '主食', vegetable_dish: '素菜' };
const groups = { materials: /^(?:必备原料(?:和工具)?|原料(?:和工具)?|食材(?:和工具)?|食材清单|配料|用料)$/,
  amounts: /^(?:计算|用量|配比|食材用量|分量)$/, steps: /^(?:操作(?:步骤)?|制作(?:步骤|方法)|烹饪步骤|做法|步骤)$/,
  result: /^(?:成品(?:图|展示)?|效果图|完成图)$/ };
const numbers = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
const count = String.raw`([0-9]+(?:[.][0-9]+)?(?:/[0-9]+)?|[一二两三四五六七八九十半])`;
const units = '(千克|公斤|毫升|公升|克|升|kg|ml|g|l|颗|片|块|枚|只|个|根|条|粒|瓣|勺|匙|汤匙|茶匙|杯|把|张|碗|份|包|罐|袋|盒|滴|朵)';
const ingredientName = '([一-鿿A-Za-z·]{1,24}?)';
const after = new RegExp(`^${ingredientName} *[:：]? *${count} *${units}$`, 'i');
const before = new RegExp(`^${count} *${units} *${ingredientName}$`, 'i');
function amountRow(line) {
  let name, value, unit;
  const m = after.exec(line), prefix = m ? null : before.exec(line);
  if (m) [, name, value, unit] = m;
  else if (prefix) [, value, unit, name] = prefix;
  else return null;
  if (/适量|少许|大约|左右|可选|或者|或|约$|各$|至少|最多|每人|每份|总重|合计|建议|[一二两三四五六七八九十]$/.test(name)) return null;
  const [n, d = 1] = value.split('/').map(Number);
  const quantity = numbers[value] ?? n / d;
  if (!(quantity > 0 && Number.isFinite(quantity))) return null;
  const standard = { kg: '千克', g: '克', ml: '毫升', l: '升', 公斤: '千克', 公升: '升' };
  return { name, quantity, unit: standard[unit.toLowerCase()] || unit };
}

function parseIngredients(materials, amounts) {
  const notes = new Set(), exact = new Map(), conflicts = new Set(), names = new Set();
  for (const raw of (amounts.length ? amounts : materials)) {
    if (/^(?:每份|每人份|总量|用量)[：:]?$/.test(raw)) continue;
    const row = amountRow(raw);
    if (!row) { notes.add(raw); continue; }
    const key = row.name + '|' + row.unit;
    if (exact.has(key)) {
      notes.add(exact.get(key).raw); notes.add(raw); conflicts.add(key);
    } else exact.set(key, { raw, row });
  }
  const entries = [...exact].filter(([key]) => !conflicts.has(key)).map(([, val]) => val);
  const covered = new Set(entries.flatMap(e => [e.raw, e.row.name]));
  for (const raw of materials) {
    if (covered.has(raw)) continue;
    notes.add(raw);
    if (/^[一-鿿]{1,12}$/.test(raw) && !/锅|刀|勺|盆|碗|杯|炉|筛|秤|模具|筷|纸|适量|可选|工具/.test(raw)) names.add(raw);
  }
  return { ingredients: entries.map(e => e.row), ingredientNotes: [...notes], extraIngredientNames: [...names] };
}

function resolveImage(recipePath, input) {
  try {
    const ref = decodeURIComponent(input.trim());
    if (!ref || /^[a-z][a-z0-9+.-]*:|^\/|[\\?#\x00-\x1f]/i.test(ref)) return null;
    const resolved = path.join(path.dirname(recipePath), ref);
    return resolved.startsWith('dishes/') ? resolved : null;
  } catch { return null; }
}

function parseMarkdown(markdown, recipePath) {
  const lines = markdown.replace(/^\uFEFF/, '').replace(/<!--[^]*?-->/g, '').split(/\r?\n/);
  const materials = [], amounts = [], steps = [], intro = [], images = [], issues = [], rightsHints = [];
  const refs = new Map();
  for (const line of lines) {
    const ref = /^\s*\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/.exec(line);
    if (ref) refs.set(ref[1].toLowerCase(), ref[2] || ref[3]);
  }
  let name = '', group = 'intro', groupDepth = 1, subheading = '', fence = '', hasStep = false;
  function image(alt, ref) {
    images.push({ alt, reference: ref, path: resolveImage(recipePath, ref), section: group, subheading });
    return '';
  }
  for (let line of lines) {
    line = line.trim();
    if (/^(`{3,}|~{3,})/.test(line)) {
      if (!fence) { fence = line[0]; if (['materials', 'amounts', 'steps'].includes(group)) issues.push('食材或步骤含代码块，需人工整理'); }
      else if (line[0] === fence) fence = '';
      continue;
    }
    if (!line || fence || /^\[[^\]]+\]:/.test(line)) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      const depth = heading[1].length, title = heading[2].trim();
      if (!name && depth === 1) { name = title.replace(/的做法$/, ''); continue; }
      const found = Object.keys(groups).find(k => groups[k].test(title));
      if (found || depth <= groupDepth || group === 'intro') {
        group = found || 'other'; groupDepth = depth; subheading = '';
      } else {
        subheading = title;
        if (group === 'amounts' || group === 'materials') (group === 'amounts' ? amounts : materials).push(title);
      }
      continue;
    }
    line = line.replace(/!\[([^\]]*)\]\(\s*(?:<([^>]+)>|((?:[^()]|\([^()]*\))+?))(?:\s+["'][^"']*["'])?\s*\)/g, (_, alt, a, b) => image(alt, a || b))
      .replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (_, alt, key) => image(alt, refs.get((key || alt).toLowerCase()) || ''))
      .replace(/<img\b[^>]*>/gi, tag => image(/\balt=["']([^"']*)/i.exec(tag)?.[1] || '', /\bsrc=["']([^"']*)/i.exec(tag)?.[1] || ''))
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/(\*\*|__|`)(.+?)\1/g, '$2').replace(/\*([^*]+)\*/g, '$1').trim();
    if (!line) continue;
    const quoted = /^>/.test(line);
    const list = /^(?:[-*+]\s+|\d+[.)、]\s*)/.test(line);
    const text = line.replace(/^>\s*/, '').replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '').trim();
    if (!text) continue;
    if (/网图|侵删|转载|图片来源|图源|版权|授权|拍摄|摄影|原创|copyright|licen[cs]e/i.test(text)) rightsHints.push(text);
    if (group === 'intro') intro.push(text);
    if (group === 'materials') materials.push(text);
    if (group === 'amounts') amounts.push(text);
    if (group === 'steps' && !quoted) {
      if (/^\||!\[|<[^>]+>/.test(text)) issues.push('操作段含未支持的表格、图片或标签');
      if (!list && /(?:issue|pull request|图片来源|网图|侵删)/i.test(text)) continue;
      if (list) hasStep = true;
      steps.push(subheading ? `${subheading}：${text}` : text);
    }
  }
  const description = intro.join(' '), portions = amounts.join(' ');
  const digit = n => numbers[n] ?? Number(n);
  const servingMatches = [...portions.matchAll(/(?:^|[^\d~至到.～–-])(\d+|[一二两三四五六七八九十])\s*(?:人份|个人食用|人食用|人食)(?![量材])/g)];
  const servings = new Set(servingMatches.map(m => digit(m[1])));
  if (/(?:^|\s)每(?:人)?份[：:\s]|每人用量/.test(portions)) servings.add(1);
  const time = /(?:总用时|总耗时|全程|(?:从|连同)(?:备料|备菜|准备)[^。；]{0,35}?(?:完成|上桌|出锅)|(?:制作|烹饪)(?:时间|耗时)|出锅只需|(?:完成|上桌)[约需])[^\d。；]{0,12}(\d+)\s*分钟/.exec(description);
  const stars = /(?:烹饪)?难度\s*[：:]\s*(★{1,5})(?!★)/.exec(description)?.[1].length;
  const categoryKey = recipePath.split('/')[1];
  const dish = { name, category: categories[categoryKey] || null, difficulty: stars ? (stars <= 2 ? 'easy' : stars <= 4 ? 'medium' : 'hard') : null,
    mealSlots: categoryKey === 'breakfast' ? ['breakfast'] : ['lunch', 'dinner'], servings: servings.size === 1 ? [...servings][0] : null,
    timeMinutes: time ? Number(time[1]) : null, ...parseIngredients(materials, amounts), steps };
  if (!materials.length && !amounts.length) issues.push('缺用料段');
  if (!steps.length || (!hasStep && steps.every(s => s.length < 4))) issues.push('缺可识别的操作步骤');
  if ([...materials, ...amounts].some(s => /^\||!\[|<[^>]+>/.test(s))) issues.push('用料段含未支持的表格、图片或标签');
  return { dish, images, issues: [...new Set(issues)], materials, amounts, rightsHints };
}

module.exports = { parseMarkdown, validDraft };
