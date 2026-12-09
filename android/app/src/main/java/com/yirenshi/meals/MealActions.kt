package com.yirenshi.meals

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable internal fun IngredientFilters(words: List<String>, chosen: List<String>, toggle: (String) -> Unit,
    limit: String, onLimit: (String) -> Unit, favorites: Boolean, onFavorites: () -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    ContentCard {
        TextAction("已有食材（${chosen.size}）", { expanded = !expanded })
        if (expanded) words.chunked(4).forEach { group ->
            Row(Modifier.horizontalScroll(rememberScrollState())) { group.forEach { word ->
                FilterChip(word in chosen, { toggle(word) }, { Text(word) })
            } }
        }
        OutlinedTextField(limit, { onLimit(it.filter(Char::isDigit).take(3)) }, label = { Text("最多用时（分钟，可留空）") }, singleLine = true)
        FilterChip(favorites, onFavorites, { Text("只看收藏") })
    }
}

@Composable internal fun PublicDetail(vm: MealsViewModel, r: Recipe, close: () -> Unit, add: () -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text(r.name) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("${r.category} · ${r.minutes} 分钟 · ${r.baseServings} 人份")
            Text(r.ingredients.joinToString("\n") { "${it.name}　${it.quantity} ${it.unit}" })
            r.steps.forEachIndexed { i, step -> Text("${i + 1}. $step") }
            Text(r.source, style = MaterialTheme.typography.bodySmall)
            TextAction(if (r.id in vm.life.value.favorites) "取消收藏" else "收藏", { vm.updateLife { s ->
                s.copy(favorites = if (r.id in s.favorites) s.favorites - r.id else s.favorites + r.id)
            } })
        }
    }, confirmButton = { TextAction("加入本餐", { add(); close() }) }, dismissButton = { TextAction("关闭", close) })
}

@Composable internal fun KitchenPanel(vm: MealsViewModel, catalog: RecipeCatalog?) {
    val basket = vm.basketForUser()
    val kitchen = vm.life.value.kitchen
    if (kitchen != null) {
        ContentCard {
            Text(kitchen.dishes.joinToString("、"), style = MaterialTheme.typography.titleMedium)
            Text("第 ${kitchen.step + 1} / ${kitchen.steps.size} 步")
            Text(kitchen.steps[kitchen.step])
            TextAction("上一步", { vm.updateLife { if (it.kitchen == kitchen) it.copy(kitchen = kitchen.copy(step = kitchen.step - 1)) else it } }, enabled = kitchen.step > 0)
            PrimaryAction(if (kitchen.step == kitchen.steps.lastIndex) "完成并记一餐" else "下一步", {
                vm.updateLife { s -> when {
                    s.kitchen != kitchen -> s
                    kitchen.step < kitchen.steps.lastIndex -> s.copy(kitchen = kitchen.copy(step = kitchen.step + 1))
                    else -> s.copy(kitchen = null, meals = (s.meals + CookedMeal(kitchen.id, HealthDates.today(), kitchen.dishes)).distinctBy { it.id })
                } }
            })
        }
    } else if (basket.rows.isNotEmpty() && !basket.dirty && basket.rows.all { it.complete }) {
        if (basket.privatePicks.isNotEmpty()) Text("本餐含个人菜谱，可在我的菜谱查看做法。逐步做菜支持公共菜谱。")
        else if (catalog != null) PrimaryAction("买齐了，开始做菜", { vm.updateLife { s ->
            require(vm.basketForUser() == basket && s.kitchen == null) { "采购状态已变，请重新查看" }
            val dishes = basket.publicPicks.keys.map { id -> catalog.recipes.first { it.id == id } }
            val steps = dishes.flatMap { r -> r.steps.map { "${r.name} · $it" } }
            s.copy(kitchen = Kitchen(freshId(), dishes.map { it.name }, steps, 0), basket = Basket())
        } })
    }
}
