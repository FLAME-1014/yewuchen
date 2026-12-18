package com.yirenshi.meals

/**
 * Presentation only: no persisted data or network effects.
 *
 * The approved V4.1 G detail view (`design/v4/quiet/personal-recipes-flow.js`, `detailView()`)
 * ends in `footer(button('delete','删除','secondary') + button('edit','编辑菜谱','primary'))`:
 * 编辑菜谱 is the single primary action and 删除 is a secondary action. 加入采购 and 分享菜谱 are
 * Android-only affordances on the same screen and the approved稿 has no primary purchase action,
 * so both stay secondary here.
 */
internal enum class RecipeDetailAction(val label: String, val emphasis: RecipeDetailEmphasis) {
    PURCHASE("加入采购", RecipeDetailEmphasis.SECONDARY),
    SHARE("分享菜谱", RecipeDetailEmphasis.SECONDARY),
    DELETE("删除", RecipeDetailEmphasis.SECONDARY),
    EDIT("编辑菜谱", RecipeDetailEmphasis.PRIMARY),
}

internal enum class RecipeDetailEmphasis { PRIMARY, SECONDARY }

/** The one primary action of the private recipe detail footer. */
internal fun recipeDetailPrimaryAction(): RecipeDetailAction =
    RecipeDetailAction.entries.single { it.emphasis == RecipeDetailEmphasis.PRIMARY }

/** Secondary actions of the private recipe detail footer, in footer order. */
internal fun recipeDetailSecondaryActions(): List<RecipeDetailAction> =
    RecipeDetailAction.entries.filter { it.emphasis == RecipeDetailEmphasis.SECONDARY }
