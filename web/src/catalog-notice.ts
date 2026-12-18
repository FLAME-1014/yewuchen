export type CatalogNoticeTone = 'info' | 'error'

export interface CatalogNoticeState {
  text: string
  hidden: boolean
  tone: CatalogNoticeTone
}

/**
 * Presentation state for the catalog source notice shown in the public recipes panel.
 *
 * The notice lives in `#public-recipes-panel` because that is the view users see when the
 * online catalog fails and the bundled offline catalog takes over. `#recipes-status` stays
 * reserved for private-recipe, shopping and local-data copy, so no catalog message may be
 * written there.
 *
 * `error` is the current catalog failure copy, `recipeCount` the number of recipes the app
 * actually installed: with offline recipes present the notice is informational (the list stays
 * usable), while a completely empty catalog is an error state.
 */
export function catalogNoticeState(error: string | null, recipeCount: number): CatalogNoticeState {
  if (!error) return { text: '', hidden: true, tone: 'info' }
  return { text: error, hidden: false, tone: recipeCount > 0 ? 'info' : 'error' }
}
