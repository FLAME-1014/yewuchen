package com.yirenshi.meals

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
internal fun PublicRecipeDetailScreen(
    recipe: Recipe, selectedServings: Int, legacy: Boolean, favorite: Boolean, busy: Boolean,
    onBack: () -> Unit, onToggleFavorite: () -> Unit, onSetServings: (Int) -> Unit,
    onAdd: (Int) -> Unit, onRemove: () -> Unit, onShopping: () -> Unit,
) {
    var servings by rememberSaveable(recipe.id) { androidx.compose.runtime.mutableIntStateOf(selectedServings.takeIf { it > 0 } ?: recipe.baseServings.coerceIn(1, 12)) }
    val selected = selectedServings > 0
    val shownServings = if (selected) selectedServings else servings
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextAction("返回", onBack)
            Text("菜谱详情", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            if (!legacy) TextAction(if (favorite) "已收藏" else "收藏", onToggleFavorite)
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { RecipeCover(recipe.id, recipe.name, recipe.imageAsset, Modifier.fillMaxWidth().height(224.dp)) }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(recipe.name, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.SemiBold)
                    val difficulty = when (recipe.difficulty) { "easy" -> "简单"; "medium" -> "中等"; "hard" -> "进阶"; else -> recipe.difficulty }
                    Text(listOfNotNull(recipe.category.takeIf(String::isNotBlank), difficulty, recipe.minutes.toString() + " 分钟").joinToString(" · "),
                        style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (legacy) Text("本餐保存的历史配方，可查看做法或按原方回购。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("食材用量", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                            Text("原方份数 " + recipe.baseServings + " 人份 · 定量食材按本餐份数换算", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                        TextAction("−", { val next = (shownServings - 1).coerceAtLeast(1); if (selected) onSetServings(next) else servings = next }, enabled = !busy && shownServings > 1)
                        Text("本餐 " + shownServings + " 人份", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        TextAction("＋", { val next = (shownServings + 1).coerceAtMost(12); if (selected) onSetServings(next) else servings = next }, enabled = !busy && shownServings < 12)
                    }
                    recipe.ingredients.forEach { ingredient ->
                        val amount = scaledIngredientQuantity(ingredient.quantity, recipe.baseServings, shownServings)
                            .stripTrailingZeros().toPlainString()
                        Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(ingredient.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                            Text(amount + " " + ingredient.unit, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    }
                    if (recipe.extraIngredientNames.isNotEmpty()) Text("原方还提到：" + recipe.extraIngredientNames.joinToString("、"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (recipe.ingredientNotes.isNotEmpty()) {
                        Text("原方补充说明（按原方保留）", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        recipe.ingredientNotes.forEach { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                }
            }
            item { Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("做法", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                Text(recipe.steps.size.toString() + " 步", color = MaterialTheme.colorScheme.onSurfaceVariant)
            } }
            items(recipe.steps.indices.toList(), key = { recipe.id + "-step-" + it }) { index ->
                Column(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("第 " + (index + 1) + " 步", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(recipe.steps[index], style = MaterialTheme.typography.bodyLarge, lineHeight = MaterialTheme.typography.bodyLarge.lineHeight * 1.25f)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            if (recipe.source.isNotBlank()) item { Text("来源：" + recipe.source, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (selected) SecondaryAction("移出这餐", onRemove, enabled = !busy)
            PrimaryAction(when { selected -> "查看采购清单"; legacy -> "回购并加入本餐 · " + servings + " 份"; else -> "加入本餐 · " + servings + " 份" },
                onClick = if (selected) onShopping else { { onAdd(servings) } }, enabled = !busy)
        }
    }
}

@Composable
internal fun CookingScreen(
    kitchen: Kitchen?, catalog: RecipeCatalog?, busy: Boolean, onPause: () -> Unit,
    onPrevious: () -> Unit, onAdvance: () -> Unit, onCheckGroceries: () -> Unit,
) {
    if (kitchen == null) {
        Column(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("这餐已经结束", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
            TextAction("回到今日", onPause)
        }
        return
    }
    val raw = kitchen.steps.getOrNull(kitchen.step).orEmpty()
    val candidateName = raw.substringBefore(" · ")
    val recipe = catalog?.let { (it.recipes + it.legacyRecipes).distinctBy { item -> item.id }.find { item -> item.name == candidateName } }
    val dishName = recipe?.name ?: candidateName.takeIf { it in kitchen.dishes } ?: kitchen.dishes.first()
    val stepText = if (candidateName in kitchen.dishes) raw.removePrefix(dishName + " · ") else raw
    val nextRaw = kitchen.steps.getOrNull(kitchen.step + 1)
    val nextCandidate = nextRaw?.substringBefore(" · ")
    val nextDish = nextCandidate?.takeIf { it in kitchen.dishes } ?: dishName
    var showGroceries by rememberSaveable(kitchen.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextAction("暂停", onPause)
            Text("烹饪中", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            TextAction("核对清单", onCheckGroceries)
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(dishName, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                    Text("第 " + (kitchen.dishes.indexOf(dishName).coerceAtLeast(0) + 1) + " 道 / 共 " + kitchen.dishes.size + " 道 · 第 " + (kitchen.step + 1) + " / " + kitchen.steps.size + " 步",
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    LinearProgressIndicator(progress = (kitchen.step + 1f) / kitchen.steps.size.coerceAtLeast(1), Modifier.fillMaxWidth(),
                        color = MaterialTheme.colorScheme.secondary, trackColor = MaterialTheme.colorScheme.outlineVariant)
                }
            }
            item { Text(stepText, style = MaterialTheme.typography.headlineSmall, lineHeight = MaterialTheme.typography.headlineSmall.lineHeight * 1.2f) }
            item {
                if (nextRaw == null) Text("最后一步。完成后会为这餐记录一次自炊。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                else Text(if (nextDish != dishName) "接着做 · " + nextDish else "下一步 · 第 " + (kitchen.step + 2) + " 步", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item {
                TextAction(if (showGroceries) "收起本餐食材" else "核对本餐食材 · " + kitchen.groceries.size + " 项", { showGroceries = !showGroceries }, modifier = Modifier.fillMaxWidth())
                if (showGroceries && kitchen.groceries.isEmpty()) Text("这份旧餐没有保存当时的采购明细。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (showGroceries) kitchen.groceries.forEach { item ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(item.name, Modifier.weight(1f))
                        Text(item.purchased + " / " + item.quantity + " " + item.unit + " · 已买", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryAction("上一步", onPrevious, enabled = kitchen.step > 0 && !busy, modifier = Modifier.weight(1f))
            PrimaryAction(if (kitchen.step == kitchen.steps.lastIndex) "完成并记一餐" else if (nextDish != dishName) "继续下一道" else "完成这步", onAdvance,
                enabled = !busy, modifier = Modifier.weight(1f))
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun MealCompletionScreen(
    meal: CookedMeal?, catalog: RecipeCatalog?,
    vm: MealsViewModel, onSaveReview: suspend (CookedMeal, String, Int?) -> Boolean, onToday: () -> Unit,
) {
    if (meal == null) {
        Column(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("这餐已记录", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
            PrimaryAction("回到今日", onToday)
        }
        return
    }
    val first = meal.dishes.firstOrNull().orEmpty()
    val recipe = catalog?.let { (it.recipes + it.legacyRecipes).distinctBy { item -> item.id }.find { item -> item.name == first } }
    var minutes by rememberSaveable(meal.id, meal.actualMinutes) { mutableStateOf(meal.actualMinutes?.toString().orEmpty()) }
    var rating by rememberSaveable(meal.id, meal.rating) { mutableStateOf(meal.rating) }
    var saving by remember(meal.id) { mutableStateOf(false) }
    var saveError by remember(meal.id) { mutableStateOf<String?>(null) }
    var photoSelection by remember(meal.id) { mutableStateOf(MealPhotoFormSelection()) }
    val scope = rememberCoroutineScope()
    val parsedMinutes = runCatching { mealReviewMinutes(minutes) }
    val changed = parsedMinutes.getOrNull() != meal.actualMinutes || rating != meal.rating
    Column(Modifier.fillMaxSize().imePadding()) {
        TextAction("返回今日", onToday, enabled = !saving, modifier = Modifier.padding(start = 8.dp, top = 4.dp))
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { RecipeCover(recipe?.id ?: first, first, recipe?.imageAsset, Modifier.fillMaxWidth().height(256.dp)) }
            item { Text("这餐做好了", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.SemiBold) }
            item { Text(meal.day + " · 自炊已记录", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(meal.dishes, key = { "cooked-" + it }) { dish -> Text(dish, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Medium) }
            item { Text("完成 " + meal.dishes.size + " 道菜，本餐记录 1 次。", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            item { MealPhotoControls(vm, meal.photoId.takeUnless { photoSelection.remove }, meal.photoMime.takeUnless { photoSelection.remove },
                meal.photoUnavailable && !photoSelection.remove && photoSelection.draft == null, photoSelection.draft,
                enabled = !saving, selectionFailure = photoSelection.failure,
                onDraft = { photoSelection = photoSelection.selected(it) },
                onFailure = { photoSelection = photoSelection.failed(it) },
                onRemove = { photoSelection = photoSelection.removed() }) }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Text("这餐回顾 · 选填", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                    Text(meal.reviewSummary, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedTextField(
                        value = minutes, onValueChange = { minutes = it; saveError = null },
                        modifier = Modifier.fillMaxWidth(), enabled = !saving,
                        label = { Text("实际用时（分钟）") }, placeholder = { Text("未记录") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true,
                        isError = parsedMinutes.isFailure,
                        supportingText = { Text(if (parsedMinutes.isFailure) "请输入正整数分钟，或留空不记录" else "可留空；只记录你实际填写的用时") },
                    )
                    Text("口味评分", style = MaterialTheme.typography.titleMedium)
                    androidx.compose.foundation.layout.FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        (1..5).forEach { score ->
                            FilterChip(
                                selected = rating == score, onClick = { rating = if (rating == score) null else score; saveError = null },
                                label = { Text("$score 分") }, enabled = !saving, modifier = Modifier.heightIn(min = 48.dp),
                            )
                        }
                    }
                    TextAction(if (rating == null) "不评分 · 未记录" else "不评分", { rating = null; saveError = null }, enabled = !saving)
                    saveError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    PrimaryAction(
                        if (saving) "正在保存…" else if (changed) "保存回顾" else "保存照片或回顾",
                        onClick = {
                            saving = true
                            saveError = null
                            scope.launch {
                                try {
                                    if (photoSelection.draft != null || photoSelection.remove) {
                                        if (!vm.saveCookedMealPhoto(meal, photoSelection.draft, photoSelection.remove)) saveError = "照片未保存；回顾仍可继续，餐次记录已保留"
                                    }
                                    val current = vm.life.value.meals.firstOrNull { it.id == meal.id } ?: meal
                                    if (changed && !onSaveReview(current, minutes, rating)) saveError = "回顾未保存，请检查本机存储后重试"
                                } finally { saving = false }
                            }
                        },
                        enabled = !saving && parsedMinutes.isSuccess && (changed || photoSelection.draft != null || photoSelection.remove),
                    )
                }
            }
        }
        SecondaryAction("回到今日", onToday, enabled = !saving, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp))
    }
}
