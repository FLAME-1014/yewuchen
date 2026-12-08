import { createShoppingList, maxServings, readCatalog } from './recipes'
import type { RecipeSummary, Selection } from './recipes'

const source = document.querySelector<HTMLSelectElement>('#source')!
const reload = document.querySelector<HTMLButtonElement>('#reload')!
const catalogStatus = document.querySelector<HTMLElement>('#catalog-status')!
const form = document.querySelector<HTMLFormElement>('#shopping-form')!
const fields = document.querySelector<HTMLFieldSetElement>('#shopping-fields')!
const portions = document.querySelector<HTMLElement>('#portions')!
const shoppingStatus = document.querySelector<HTMLElement>('#shopping-status')!
const items = document.querySelector<HTMLUListElement>('#items')!

function clearShoppingList() {
  shoppingStatus.textContent = ''
  items.replaceChildren()
}

function addPortionRow(recipes: RecipeSummary[], row: number, initial: Selection) {
  const dish = document.createElement('select')
  dish.name = 'recipeId'
  dish.add(new Option('不选', ''))
  for (const recipe of recipes) {
    dish.add(new Option(recipe.name, recipe.id, false, recipe.id === initial.recipeId))
  }
  const dishLabel = document.createElement('label')
  dishLabel.append(`菜谱 ${row} `, dish)

  const servings = document.createElement('input')
  servings.name = 'servings'
  servings.type = 'number'
  servings.min = '1'
  servings.max = String(maxServings)
  servings.step = '1'
  servings.required = true
  servings.value = String(initial.servings)
  servings.disabled = !dish.value
  dish.addEventListener('change', () => { servings.disabled = !dish.value })
  const servingsLabel = document.createElement('label')
  servingsLabel.append('目标份数 ', servings)

  const line = document.createElement('p')
  line.append(dishLabel, ' ', servingsLabel)
  portions.append(line)
}

async function loadCatalog() {
  const useBackend = source.value === 'backend'
  const sourceLabel = useBackend ? '本机后端' : '本地菜谱包'
  source.disabled = reload.disabled = fields.disabled = true
  portions.replaceChildren()
  clearShoppingList()
  catalogStatus.textContent = `正在读取${sourceLabel}…`
  try {
    const { recipes, contentVersion } = await readCatalog(useBackend ? 'backend' : 'local')
    const version = contentVersion ? `（${contentVersion}）` : ''
    catalogStatus.textContent = `${sourceLabel}${version}，共 ${recipes.length} 道菜谱。`
    if (recipes.length > 0) {
      addPortionRow(recipes, 1, { recipeId: 'tomato-egg', servings: 2 })
      addPortionRow(recipes, 2, { recipeId: 'tomato-tofu-soup', servings: 1 })
      fields.disabled = false
    }
  } catch (error) {
    catalogStatus.textContent = `${sourceLabel}读取失败。${error instanceof Error ? error.message : '请重新读取。'}`
  } finally {
    source.disabled = reload.disabled = false
  }
}

function selectedPortions(): Selection[] {
  const selections: Selection[] = []
  for (const line of Array.from(portions.children)) {
    const dish = line.querySelector('select')!
    const servings = line.querySelector('input')!
    if (dish.value) selections.push({ recipeId: dish.value, servings: servings.valueAsNumber })
  }
  return selections
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const selections = selectedPortions()
  source.disabled = reload.disabled = fields.disabled = true
  items.replaceChildren()
  shoppingStatus.textContent = '正在向本机后端请求采购清单…'
  try {
    const ingredients = await createShoppingList(selections)
    for (const { name, quantity, unit } of ingredients) {
      const item = document.createElement('li')
      item.textContent = `${name} ${quantity} ${unit}`
      items.append(item)
    }
    shoppingStatus.textContent = ingredients.length ? `采购清单共 ${ingredients.length} 项。` : '采购清单为空。'
  } catch (error) {
    shoppingStatus.textContent = `生成清单失败。${error instanceof Error ? error.message : '请重试。'}`
  } finally {
    source.disabled = reload.disabled = fields.disabled = false
  }
})

form.addEventListener('input', clearShoppingList)
source.addEventListener('change', loadCatalog)
reload.addEventListener('click', loadCatalog)
void loadCatalog()
