export interface ShareIngredient {
  name: string
  quantity: number | null
  unit: string | null
  raw?: string
  pending?: boolean
}

export interface ShareStep {
  text: string
}

export interface ShareRecipe {
  name: string
  servings?: number | null
  timeMinutes?: number | null
  ingredients: ShareIngredient[]
  steps: Array<ShareStep | string>
  source?: string | { url?: string | null; site?: string | null } | null
}

function ingredientLabel(ingredient: ShareIngredient): string {
  if (!ingredient.pending && ingredient.quantity !== null) {
    const amount = `${ingredient.quantity} ${ingredient.unit ?? ''}`.trim()
    return `${ingredient.name} ${amount}`.trim()
  }
  if (ingredient.raw?.trim()) return ingredient.raw.trim()
  return `${ingredient.name} 待确认`.trim()
}

function stepText(step: ShareStep | string): string {
  return typeof step === 'string' ? step : step.text
}

function sourceText(source: ShareRecipe['source']): string {
  if (typeof source === 'string') return source.trim()
  if (!source) return ''
  return source.url?.trim() || source.site?.trim() || ''
}

export function recipeShareText(recipe: ShareRecipe): string {
  const details = [recipe.servings ? `基准份数：${recipe.servings} 份` : '',
    recipe.timeMinutes ? `用时：${recipe.timeMinutes} 分钟` : ''].filter(Boolean)
  const lines = [`${recipe.name}${details.length ? `（${details.join(' · ')}）` : ''}`, '', '食材',
    ...recipe.ingredients.map((ingredient) => `- ${ingredientLabel(ingredient)}`), '', '步骤',
    ...recipe.steps.map((step, index) => `${index + 1}. ${stepText(step)}`)]
  const source = sourceText(recipe.source)
  if (source) lines.push('', `来源：${source}`)
  return lines.join('\n')
}

export async function copyRecipeShareText(recipe: ShareRecipe): Promise<void> {
  if (!navigator.clipboard?.writeText) {
    throw new Error('当前页面无法访问剪贴板，请使用 HTTPS 或本机地址打开。')
  }
  try {
    await navigator.clipboard.writeText(recipeShareText(recipe))
  } catch {
    throw new Error('浏览器未授权复制，请在地址栏允许剪贴板权限后重试。')
  }
}

export async function shareRecipeText(recipe: ShareRecipe): Promise<'shared' | 'copied' | 'cancelled'> {
  const text = recipeShareText(recipe)
  if (navigator.share) {
    try {
      await navigator.share({ title: recipe.name, text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  await copyRecipeShareText(recipe)
  return 'copied'
}
