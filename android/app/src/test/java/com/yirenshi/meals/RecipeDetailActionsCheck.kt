package com.yirenshi.meals

/**
 * Run with RecipeDetailActions.kt on the JVM; no Android or network dependency.
 *
 * Guards the approved V4.1 G detail footer (`design/v4/quiet/personal-recipes-flow.js`,
 * `detailView()`): 编辑菜谱 is the only primary action, 删除 is secondary, and the Android-only
 * 加入采购 / 分享菜谱 affordances stay secondary so they never outrank 编辑菜谱.
 */
fun main() {
    val primary = recipeDetailPrimaryAction()
    check(primary == RecipeDetailAction.EDIT) { "编辑菜谱 must be the single primary detail action" }
    check(primary.label == "编辑菜谱") { "The primary action label must match the approved G draft" }

    val secondary = recipeDetailSecondaryActions()
    check(secondary == listOf(RecipeDetailAction.PURCHASE, RecipeDetailAction.SHARE, RecipeDetailAction.DELETE)) {
        "Purchase, share and delete must all remain secondary, in footer order"
    }
    check(secondary.none { it.emphasis == RecipeDetailEmphasis.PRIMARY }) { "No secondary action may carry primary emphasis" }
    check(RecipeDetailAction.DELETE.emphasis == RecipeDetailEmphasis.SECONDARY) { "删除 must stay secondary as in the G draft" }
    check(RecipeDetailAction.PURCHASE.emphasis == RecipeDetailEmphasis.SECONDARY) { "加入采购 must not be the primary action" }
    check(RecipeDetailAction.SHARE.emphasis == RecipeDetailEmphasis.SECONDARY) { "分享菜谱 must not be the primary action" }
    check(RecipeDetailAction.entries.count { it.emphasis == RecipeDetailEmphasis.PRIMARY } == 1) { "Exactly one primary detail action is allowed" }
    check(RecipeDetailAction.entries.map { it.label }.toSet().size == RecipeDetailAction.entries.size) { "Detail action labels must stay unique" }
    println("${RecipeDetailAction.entries.size} private recipe detail action tiers passed")
}
