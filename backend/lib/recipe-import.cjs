'use strict';

/**
 * 单篇菜谱链接导入：把公开页面里的结构化菜谱转成「可编辑草稿」，不落库、不发布、不写共享食谱库。
 *
 * 提取顺序：标准 Recipe JSON-LD（含 @graph、HowToStep / HowToSection / 字符串步骤）→
 * 无 JSON-LD 时退回 schema.org 微数据（itemprop）→ 两样都没有就是 422 不支持。
 * 只做通用提取，不针对某一家站点写选择器。
 *
 * 份量口径：能确定的数量与单位照抄（2 个、300 克、1/2 勺、半个），
 * 模糊份量（适量、少许、若干、按需、2-3 个这种区间）quantity 留空并标 pending，
 * 绝不补默认数值；菜谱级没写份数、难度、餐次的，对应字段留空并进 pendingFields，由用户在草稿里确认。
 *
 * 本文件同时被服务端与样例生成脚本使用：extractDraft 是纯函数（只吃 HTML 文本），
 * importRecipe 才联网取页面，样例不联网。
 */

const { fetchPage, FetchFailure } = require('./fetch-page.cjs');

const MAX_INGREDIENTS = 60;
const MAX_STEPS = 60;
const MAX_TEXT = 400;

// 单位按长度倒序匹配，长单位（千克、汤匙）不能被短单位（克、勺）截断。
const UNITS = [
  '千克', '公斤', '毫升', '汤匙', '茶匙', '小勺', '大勺', '克', '斤', '两', '升',
  '个', '只', '条', '根', '片', '块', '颗', '粒', '朵', '瓣', '把', '撮', '勺', '碗', '杯', '张',
  '包', '袋', '罐', '盒', '份', '球', '束', '枚', '尾',
  'kg', 'ml', 'lb', 'oz', 'g', 'l', 'cup', 'tbsp', 'tsp', 'can', 'clove', 'slice', 'piece',
].sort((a, b) => b.length - a.length);

const VAGUE_WORDS = ['适量', '少许', '少量', '若干', '按需', '随意', '酌情', '看情况', 'to taste', 'as needed'];

const CN_DIGITS = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const VULGAR_FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function truncate(value, limit) {
  const text = cleanText(value);
  return text.length > limit ? text.slice(0, limit) : text;
}

function parseChineseNumber(text) {
  const match = /^(半|十[一二三四五六七八九]?|[一二两三四五六七八九]十[一二三四五六七八九]?|[一二两三四五六七八九])/.exec(text);
  if (!match) return null;
  const word = match[1];
  if (word === '半') return { value: 0.5, length: word.length };
  if (word[0] === '十') {
    const rest = word.slice(1);
    return { value: 10 + (rest ? CN_DIGITS[rest] : 0), length: word.length };
  }
  const ten = /^([一二两三四五六七八九])十([一二三四五六七八九])?$/.exec(word);
  if (ten) return { value: CN_DIGITS[ten[1]] * 10 + (ten[2] ? CN_DIGITS[ten[2]] : 0), length: word.length };
  return { value: CN_DIGITS[word[0]], length: 1 };
}

/** 名称在前、数量在后（"猪里脊100克"、"鸡蛋 两个"、"生抽 2-3 勺"）时，从结尾拆数量。 */
function trailingQuantity(text) {
  const patterns = [
    // 名称 + 区间 + 单位：2-3 勺 → 待确认，不取一端冒充确定值
    { regex: /^(.*?)\s*(\d+(?:\.\d+)?)\s*(?:-|~|～|至|到)\s*(\d+(?:\.\d+)?)\s*(.*)$/, kind: 'range' },
    // 名称 + 分数 + 单位：1/2 勺 → 0.5
    { regex: /^(.*?)\s*(\d+)\s*\/\s*(\d+)\s*(.*)$/, kind: 'fraction' },
    // 名称 + 整数/小数 + 单位
    { regex: /^(.*?)\s*(\d+(?:\.\d+)?)\s*(.*)$/, kind: 'number' },
    // 名称 + 中文数量 + 单位：两个、半勺
    { regex: /^(.*?)\s*(半|[一二两三四五六七八九十]{1,3})\s*(.*)$/, kind: 'chinese' },
  ];
  for (const { regex, kind } of patterns) {
    const match = regex.exec(text);
    if (!match || !match[1].trim()) continue;
    const head = cleanName(match[1]);
    const tail = match[match.length - 1] || '';
    const unit = matchUnit(tail);
    const tailRest = tail.slice(unit ? unit.length : 0).trim();
    if (!head) continue;
    if (tailRest && !unit) continue; // 数字后面还有字且不是单位，说明数字属于名称本身
    if (kind === 'range') {
      return {
        name: head,
        quantity: null,
        unit: unit ? unit.value : null,
        pending: true,
        reason: '份量是区间（' + match[2] + '–' + match[3] + '），需确认具体用量',
      };
    }
    if (kind === 'fraction') {
      if (Number(match[3]) <= 0) continue;
      return { name: head, quantity: Number(match[2]) / Number(match[3]), unit: unit ? unit.value : null, pending: false };
    }
    if (kind === 'number') {
      return { name: head, quantity: Number(match[2]), unit: unit ? unit.value : null, pending: false };
    }
    const cn = parseChineseNumber(match[2]);
    if (!cn || cn.length !== match[2].length) continue;
    return { name: head, quantity: cn.value, unit: unit ? unit.value : null, pending: false };
  }
  return null;
}

/**
 * 从配料原文里拆出数量与单位，剩下的当名称。
 * 返回 {raw, name, quantity, unit, pending, reason?}；区间、模糊词、没写数量的都算待确认。
 * raw 保留原文（含 "适量" 这类字样），name 里去掉数量、单位与模糊词。
 */
function parseIngredientLine(rawLine) {
  const raw = cleanText(rawLine);
  const result = { raw, name: raw, quantity: null, unit: null, pending: false };
  if (!raw) return { ...result, pending: true, reason: '空行' };

  const vague = VAGUE_WORDS.find(word => raw.toLowerCase().includes(word.toLowerCase()));

  // 全角数字与分数统一成半角，便于后面的数字匹配；开头的项目符号去掉再解析。
  let rest = raw
    .replace(/^[-–—•·*]\s*/, '')
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.');
  for (const [glyph, value] of Object.entries(VULGAR_FRACTIONS)) {
    if (rest.includes(glyph)) rest = rest.replace(glyph, ' ' + value + ' ');
  }

  // 区间：2-3 个、2~3 根。不取其中一端冒充确定值。
  const range = /^(\d+(?:\.\d+)?)\s*(?:-|~|～|至|到)\s*(\d+(?:\.\d+)?)\s*/.exec(rest);
  if (range) {
    rest = rest.slice(range[0].length);
    const unit = matchUnit(rest);
    return {
      raw,
      name: cleanName(rest.slice(unit ? unit.length : 0)),
      quantity: null,
      unit: unit ? unit.value : null,
      pending: true,
      reason: '份量是区间（' + range[1] + '–' + range[2] + '），需确认具体用量',
    };
  }

  let quantity = null;
  let leadingText = '';
  // 分数要排在整数前面，否则 "1/2 勺" 会被当成 1。
  const fraction = /^(\d+)\s*\/\s*(\d+)\s*/.exec(rest);
  if (fraction && Number(fraction[2]) > 0) {
    quantity = Number(fraction[1]) / Number(fraction[2]);
    leadingText = fraction[0];
    rest = rest.slice(fraction[0].length);
  } else {
    const decimal = /^(\d+(?:\.\d+)?)\s*/.exec(rest);
    if (decimal) {
      quantity = Number(decimal[1]);
      leadingText = decimal[0];
      rest = rest.slice(decimal[0].length);
    } else {
      const chinese = parseChineseNumber(rest);
      if (chinese) {
        quantity = chinese.value;
        leadingText = rest.slice(0, chinese.length);
        rest = rest.slice(chinese.length);
      }
    }
  }

  const unit = matchUnit(rest);
  if (unit) rest = rest.slice(unit.length);
  // "38度白酒"、"5% 醋"、"3年陈醋"：数字是名称的一部分，不是用量。
  if (quantity !== null && !unit && /^[度%％号年月日寸分]/.test(rest)) {
    quantity = null;
    rest = leadingText + rest;
  }
  let name = cleanName(rest);

  // 名称在前、数量在后（"猪里脊100克"、"鸡蛋 两个"、"生抽 2-3 勺"）也认，前提是数量与单位在结尾。
  if (quantity === null) {
    const trailing = trailingQuantity(name);
    if (trailing) return { raw, ...trailing };
  }

  name = stripVague(name) || name;
  if (quantity === null) {
    return {
      raw,
      name: name || raw,
      quantity: null,
      unit: unit ? unit.value : null,
      pending: true,
      reason: vague ? '份量是“' + vague + '”，需确认具体用量' : '没有标注数量，需确认用量',
    };
  }
  return { raw, name: name || raw, quantity, unit: unit ? unit.value : null, pending: false };
}

function stripVague(text) {
  let result = text;
  for (const word of VAGUE_WORDS) {
    result = result.replace(new RegExp(word, 'gi'), '');
  }
  return cleanName(result);
}

function matchUnit(text) {
  const trimmed = text.replace(/^[\s,，、:：]+/, '');
  const lower = trimmed.toLowerCase();
  for (const unit of UNITS) {
    if (lower.startsWith(unit.toLowerCase())) return { value: unit, length: unit.length };
  }
  return null;
}

function cleanName(text) {
  return cleanText(text).replace(/^[\s,，、:：;；\-–—]+/, '').replace(/[\s,，、;；]+$/, '');
}

/** schema.org 的 ingredients 可能是字符串或 {name} 对象（部分站点给 HowToSupply）。 */
function ingredientText(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (typeof value.name === 'string') return value.name;
  }
  return '';
}

function typeList(node) {
  const type = node && node['@type'];
  if (typeof type === 'string') return [type];
  if (Array.isArray(type)) return type.filter(item => typeof item === 'string');
  return [];
}

/** 在任意 JSON-LD 结构里找 Recipe 节点（含 @graph、数组、嵌套 @list）。 */
function findRecipeNode(value, depth) {
  if (!value || depth > 6) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRecipeNode(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== 'object') return null;
  if (typeList(value).some(type => type === 'Recipe' || type.endsWith('/Recipe'))) return value;
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'hasPart']) {
    if (key in value) {
      const found = findRecipeNode(value[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function jsonLdBlocks(html) {
  const blocks = [];
  const pattern = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const text = match[1].trim().replace(/^<!--/, '').replace(/-->$/, '').trim();
    if (text) blocks.push(text);
  }
  return blocks;
}

function readJsonLdRecipe(html) {
  for (const block of jsonLdBlocks(html)) {
    let parsed;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue; // 站点常把 JSON-LD 写坏，坏块跳过，别让整页失败。
    }
    const recipe = findRecipeNode(parsed, 0);
    if (recipe) return recipe;
  }
  return null;
}

function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (all, code) => String.fromCharCode(Number(code)));
}

function stripTags(text) {
  return decodeEntities(String(text).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attr(html, tag, name) {
  const pattern = new RegExp('<' + tag + '\\b[^>]*' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
  const match = pattern.exec(html);
  return match ? match[1] : null;
}

/** 没有 JSON-LD 时的兜底：schema.org 微数据（itemprop）。只认常见 itemprop，同样不猜数值。 */
function readMicrodataRecipe(html) {
  const hasRecipeScope = /itemtype\s*=\s*["']https?:\/\/schema\.org\/Recipe["']/i.test(html);
  const nameMatch = /itemprop\s*=\s*["']name["'][^>]*>([\s\S]*?)<\//i.exec(html);
  const ingredientMatches = [...html.matchAll(/itemprop\s*=\s*["']recipeIngredient["'][^>]*>([\s\S]*?)<\//gi)];
  if (!hasRecipeScope && !ingredientMatches.length) return null;
  if (!nameMatch && !ingredientMatches.length) return null;
  const stepMatches = [...html.matchAll(/itemprop\s*=\s*["']recipeInstructions["'][^>]*>([\s\S]*?)<\//gi)];
  const yieldMatch = /itemprop\s*=\s*["']recipeYield["'][^>]*>([\s\S]*?)<\//i.exec(html);
  const categoryMatch = /itemprop\s*=\s*["']recipeCategory["'][^>]*>([\s\S]*?)<\//i.exec(html);
  const timeMatch = /<time\b[^>]*itemprop\s*=\s*["']totalTime["'][^>]*datetime\s*=\s*["']([^"']+)["']/i.exec(html);
  return {
    '@type': 'Recipe',
    name: nameMatch ? stripTags(nameMatch[1]) : null,
    recipeIngredient: ingredientMatches.map(match => stripTags(match[1])).filter(Boolean),
    recipeInstructions: stepMatches.map(match => stripTags(match[1])).filter(Boolean).join('\n'),
    recipeYield: yieldMatch ? stripTags(yieldMatch[1]) : null,
    recipeCategory: categoryMatch ? stripTags(categoryMatch[1]) : null,
    totalTime: timeMatch ? timeMatch[1] : null,
    __microdata: true,
  };
}

/** 步骤支持：字符串、HowToStep、HowToSection、HowToDirection、嵌套 itemListElement。 */
function collectSteps(value, section, out, depth) {
  if (out.length >= MAX_STEPS || depth > 5 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    for (const line of value.split(/\r?\n/)) {
      const text = stripTags(line).replace(/^\s*(?:step\s*)?\d+\s*[.、)]\s*/i, '');
      if (text) out.push({ text: truncate(text, MAX_TEXT), section: section || null });
      if (out.length >= MAX_STEPS) return;
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectSteps(item, section, out, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  const types = typeList(value);
  const nextSection = types.includes('HowToSection') && value.name ? truncate(value.name, 60) : section;
  if (value.itemListElement) collectSteps(value.itemListElement, nextSection, out, depth + 1);
  else if (value.steps) collectSteps(value.steps, nextSection, out, depth + 1);
  else if (value.text) {
    const text = stripTags(value.text);
    if (text) out.push({ text: truncate(text, MAX_TEXT), section: nextSection || null });
  } else if (value.name && !types.includes('HowToSection')) {
    const text = stripTags(value.name);
    if (text) out.push({ text: truncate(text, MAX_TEXT), section: nextSection || null });
  }
}

/** ISO 8601 时长（PT20M、PT1H10M）转分钟；只接受分钟粒度能确定的情况。 */
function parseDurationMinutes(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value !== 'string') return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  const total = (Number(days || 0) * 24 * 60) + (Number(hours || 0) * 60) + Number(minutes || 0) + (Number(seconds || 0) >= 30 ? 1 : 0);
  return total > 0 ? total : null;
}

/** 份数：数字直接用；字符串只认“2 人份 / 2 servings / 4 份”这种能确定的前缀，其余留原文待确认。 */
function parseYield(value) {
  if (Array.isArray(value)) return parseYield(value[0]);
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return { servings: Math.round(value), servingsText: Math.round(value) + ' 人份' };
  }
  if (typeof value !== 'string') return { servings: null, servingsText: null };
  const text = cleanText(value);
  if (!text) return { servings: null, servingsText: null };
  const match = /^(\d+(?:\.\d+)?)\s*(?:人份|人|份|servings?|serves?\b)?/i.exec(text);
  if (match && match[1]) {
    const count = Number(match[1]);
    if (Number.isFinite(count) && count > 0 && /^\d+(\.\d+)?\s*(?:人份|人|份|servings?|serves?)?$/i.test(text)) {
      return { servings: Math.round(count), servingsText: text };
    }
  }
  return { servings: null, servingsText: text };
}

function firstText(value) {
  if (typeof value === 'string') return cleanText(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
  }
  return '';
}

function fail(status, message, extra) {
  return { status, body: { error: message, ...(extra || {}) } };
}

/**
 * 纯提取：HTML + 来源信息 → {status, body}。不联网、不读盘，样例生成与服务端共用。
 * body.draft 与 GET /recipes/{id} 的 recipe 字段对齐，另加 raw/pending 这类草稿专用信息。
 */
function extractDraft(html, options) {
  const opts = options || {};
  const sourceUrl = typeof opts.url === 'string' ? opts.url.trim() : '';
  // 只有明确是 HTML 才解析；缺 Content-Type（null/空）与未知类型一样按 422 处理。
  const contentType = opts.contentType ? String(opts.contentType).toLowerCase() : null;
  if (!contentType || !contentType.includes('html')) return fail(422, '来源不是 HTML 页面', { contentType });

  const text = typeof html === 'string' ? html : '';
  if (!text.trim()) return fail(422, '来源页面是空文档');

  let node = readJsonLdRecipe(text);
  let via = 'json-ld';
  if (!node) {
    node = readMicrodataRecipe(text);
    via = node ? 'microdata' : null;
  }
  if (!node) return fail(422, '页面里没有可识别的菜谱结构化数据', { source: sourceUrl });

  const pendingFields = [];
  const notes = [];
  if (via === 'microdata') notes.push('页面没有 JSON-LD，按 schema.org 微数据提取，字段可能不全');

  const name = truncate(firstText(node.name), 120);
  if (!name) return fail(422, '页面里的菜谱没有菜名', { source: sourceUrl });

  const rawIngredients = Array.isArray(node.recipeIngredient) ? node.recipeIngredient : [];
  const ingredients = [];
  for (const item of rawIngredients) {
    const line = ingredientText(item);
    if (!line) continue;
    ingredients.push(parseIngredientLine(line));
    if (ingredients.length >= MAX_INGREDIENTS) break;
  }
  if (!ingredients.length) return fail(422, '页面里的菜谱没有配料表', { source: sourceUrl });

  const steps = [];
  collectSteps(node.recipeInstructions, null, steps, 0);
  if (!steps.length) pendingFields.push('steps');

  const yieldInfo = parseYield(node.recipeYield);
  if (yieldInfo.servings === null) pendingFields.push('servings');

  const timeMinutes = parseDurationMinutes(node.totalTime) || parseDurationMinutes(node.cookTime) || parseDurationMinutes(node.prepTime);
  if (timeMinutes === null) pendingFields.push('timeMinutes');

  // 难度与餐次无法从页面可靠推断：留空等用户在草稿里选，不套默认值。
  pendingFields.push('difficulty', 'mealSlots');

  const pendingIngredients = ingredients.filter(item => item.pending).length;
  if (pendingIngredients) notes.push(pendingIngredients + ' 项配料用量待确认（模糊份量或区间没有具体数值）');
  notes.push('草稿仅在本次响应里返回，确认后由 App 调用 POST /my/recipes 保存到当前账号；接口不写共享食谱库');

  const hostname = (() => {
    try {
      return new URL(sourceUrl).hostname;
    } catch {
      return '';
    }
  })();

  return {
    status: 200,
    body: {
      draft: {
        name,
        category: truncate(firstText(node.recipeCategory), 60) || null,
        difficulty: null,
        mealSlots: [],
        servings: yieldInfo.servings,
        servingsText: yieldInfo.servingsText,
        timeMinutes,
        ingredients,
        steps,
        source: {
          url: sourceUrl,
          site: hostname,
          title: truncate(firstText(node.name), 120),
          via,
          publishedAt: truncate(firstText(node.datePublished), 40) || null,
        },
        pendingFields: [...new Set(pendingFields)],
        notes,
      },
    },
  };
}

/** 联网导入一个地址：抓取（含访问限制）后交给纯提取。失败返回 {status, body}，不抛错。 */
async function importRecipe(rawUrl) {
  let page;
  try {
    page = await fetchPage(rawUrl);
  } catch (error) {
    if (error instanceof FetchFailure) return { status: error.status, body: error.body };
    return { status: 502, body: { error: '抓取来源页面失败' } };
  }
  try {
    return extractDraft(page.html, { url: page.finalUrl, contentType: page.contentType });
  } catch {
    return { status: 500, body: { error: '解析来源页面时出错' } };
  }
}

module.exports = {
  importRecipe,
  extractDraft,
  parseIngredientLine,
  parseDurationMinutes,
  parseYield,
};
