package com.yirenshi.meals

import android.content.Intent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class MealSource(
    val id: String, val name: String, val servings: Int, val baseServings: Int?, val image: String?, val detail: String,
)

private fun mealSources(catalog: RecipeCatalog?, publicPicks: Map<String, Int>, privatePicks: Map<String, Int>, privateRecipes: List<PrivateRecipe>): List<MealSource> {
    val available = catalog?.let { (it.recipes + it.legacyRecipes).distinctBy { recipe -> recipe.id }.associateBy { recipe -> recipe.id } }.orEmpty()
    return publicPicks.map { (id, servings) ->
        val recipe = available[id]
        MealSource("public-$id", recipe?.name ?: "已选菜谱暂不可用", servings, recipe?.baseServings, recipe?.imageAsset,
            if (catalog?.legacyRecipes?.any { it.id == id } == true) "历史菜谱" else "公共菜谱")
    } + privatePicks.map { (id, servings) ->
        val recipe = privateRecipes.find { it.id == id }
        MealSource("private-$id", recipe?.name ?: "已选个人菜谱", servings, recipe?.servings, null, "个人菜谱")
    }
}

@Composable
internal fun TodayScreen(
    listState: LazyListState, catalog: RecipeCatalog?, basket: Basket, privateRecipes: List<PrivateRecipe>, kitchen: Kitchen?,
    today: String, cookedMeals: List<CookedMeal>, onSettings: () -> Unit, onRecipes: () -> Unit,
    onShopping: () -> Unit, onHistory: () -> Unit, onToggleBought: (String) -> Unit, canToggle: Boolean,
    onScheduleMeal: (String?) -> Unit,
    dayState: @Composable () -> Unit,
    health: @Composable () -> Unit,
) {
    val sources = mealSources(catalog, basket.publicPicks, basket.privatePicks, privateRecipes)
    val pending = basket.rows.filterNot { it.complete }
    val preview = (pending + basket.rows.filter { it.complete }).take(3)
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
            AppHeader("今日", today.replace('-', '.'), trailing = { TextAction("设置", onSettings) })
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(), state = listState,
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            item(key = "day-state") { dayState() }
            item(key = "meal") {
                if (kitchen != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SectionTitle("正在做这餐")
                        Text(kitchen.dishes.joinToString("、"), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                        Text("第 ${kitchen.step + 1} / ${kitchen.steps.size} 步 · 进度已保存在本机", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(kitchen.steps.getOrNull(kitchen.step).orEmpty(), style = MaterialTheme.typography.bodyLarge)
                    }
                } else if (sources.isNotEmpty()) {
                    val source = sources.first()
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            SectionTitle("今晚做这道", Modifier.weight(1f))
                            TextAction("调整菜谱", onRecipes)
                        }
                        RecipeCover(source.id, source.name, source.image, Modifier.fillMaxWidth().height(188.dp))
                        Text(source.name, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.SemiBold)
                        Text("${source.detail} · 本餐 ${source.servings} 份${basket.scheduledDay?.let { " · $it" }.orEmpty()}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        MealDateAction(basket.scheduledDay, onScheduleMeal, enabled = canToggle)
                        if (sources.size > 1) Text(
                            sources.drop(1).take(2).joinToString("、", prefix = "还选了 ") { it.name } + if (sources.size > 3) "等 ${sources.size - 1} 道菜" else "",
                            color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                } else {
                    Column(Modifier.padding(vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("今天想吃点什么？", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                        Text("选一道喜欢的菜，食材会按份数合成一张清单。", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item(key = "shopping") {
                Column {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        SectionTitle(if (kitchen == null) "采购清单" else "下一餐采购", Modifier.weight(1f))
                        TextAction(if (pending.isNotEmpty()) "待买 ${pending.size} 项" else "查看全部", onShopping)
                    }
                    when {
                        basket.dirty -> Text("菜谱用量或份数已变化，更新清单后重新核对食材。", Modifier.padding(bottom = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        basket.rows.isEmpty() -> Text(if (kitchen != null) "当前这餐已进入烹饪，可以随时继续。" else "选好菜后，食材和用量会显示在这里。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        pending.isEmpty() -> Text("食材已买齐，可以开始做了。", color = MaterialTheme.colorScheme.tertiary)
                    }
                    preview.forEach { row ->
                        ShoppingItemRow(ShoppingListItem(row.name, row.quantity.toBigDecimal(), row.unit), row.complete, canToggle) { onToggleBought(row.key) }
                    }
                    if (basket.rows.size > preview.size) TextAction("查看全部 ${basket.rows.size} 项", onShopping, modifier = Modifier.fillMaxWidth())
                }
            }
            item(key = "meals") {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("今天的自炊", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text("已完成 ${cookedMeals.count { it.day == today }} 餐", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    TextAction("查看统计", onHistory)
                }
                cookedMeals.filter { it.day == today }.asReversed().forEach { meal ->
                    Column(Modifier.fillMaxWidth().padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(meal.dishes.joinToString("、"), style = MaterialTheme.typography.bodyLarge)
                        Text(meal.reviewSummary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                HorizontalDivider(Modifier.padding(top = 16.dp), color = MaterialTheme.colorScheme.outlineVariant)
            }
            item(key = "life") { health() }
        }
    }
}

@Composable
internal fun ShoppingScreen(
    listState: LazyListState, shoppingItems: List<ShoppingListItem>, error: String?, loading: Boolean, bought: Set<String>,
    publicSelections: Map<String, Int>, privateSelections: Map<String, Int>, onToggleBought: (String) -> Unit,
    onEditRecipes: () -> Unit, onSettings: () -> Unit, kitchen: @Composable () -> Unit, dirty: Boolean,
    readOnly: Boolean, currentKitchen: Kitchen?, catalog: RecipeCatalog?, privateRecipes: List<PrivateRecipe>, ingredientNotes: List<ShoppingIngredientNote>,
    scheduledDay: String?, onScheduleMeal: (String?) -> Unit, savedBasket: Basket, today: String,
) {
    fun key(row: ShoppingListItem) = "${row.name.length}:${row.name}${row.unit}"
    val pending = shoppingItems.filterNot { key(it) in bought }
    val purchased = shoppingItems.filter { key(it) in bought }
    val sources = mealSources(catalog, publicSelections, privateSelections, privateRecipes)
    var showPurchased by rememberSaveable { mutableStateOf(false) }
    val canToggle = !dirty && !loading && !readOnly
    val pendingShareLines = if (currentKitchen == null) savedBasket.rows.mapNotNull { row ->
        val remaining = row.quantity.toBigDecimal() - row.purchased.toBigDecimal()
        remaining.takeIf { it.signum() > 0 }?.let { "${row.name} ${it.stripTrailingZeros().toPlainString()} ${row.unit}" }
    } else emptyList()
    val canSharePending = currentKitchen == null && !dirty && !loading && savedBasket.rows.isNotEmpty() &&
        (scheduledDay == null || scheduledDay >= today) && pendingShareLines.isNotEmpty()
    val context = LocalContext.current
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
            AppHeader("采购", when {
                currentKitchen != null -> "正在烹饪 · 核对食材与当前步骤"
                dirty -> "清单待更新 · 已买进度会保留"
                shoppingItems.isEmpty() -> "一张清单，按份数合并"
                pending.isEmpty() -> "${purchased.size} 项已买齐"
                else -> "已买 ${purchased.size} / ${shoppingItems.size} 项 · 还差 ${pending.size} 项"
            }, trailing = { TextAction("设置", onSettings) })
            Text(
                "菜谱来源：${catalog?.origin?.shoppingLabel ?: "暂不可用"}",
                Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (canSharePending) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextAction("分享待买", {
                    val send = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TITLE, "待买清单")
                        putExtra(Intent.EXTRA_TEXT, pendingShareLines.joinToString("\n"))
                    }
                    context.startActivity(Intent.createChooser(send, "待买清单"))
                })
            }
            if (shoppingItems.isNotEmpty()) LinearProgressIndicator(
                progress = purchased.size.toFloat() / shoppingItems.size,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp).height(3.dp),
                color = MaterialTheme.colorScheme.secondary, trackColor = MaterialTheme.colorScheme.outlineVariant,
            )
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(), state = listState,
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (currentKitchen != null) item(key = "kitchen") { kitchen() }
            if (sources.isNotEmpty()) item(key = "sources") {
                Column(Modifier.padding(bottom = 12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        SectionTitle("本餐 ${sources.size} 道菜", Modifier.weight(1f))
                        TextAction("调整菜谱", onEditRecipes, enabled = !loading)
                    }
                    sources.take(3).forEach { source ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            RecipeCover(source.id, source.name, source.image, Modifier.size(56.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(source.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                                Text("${source.detail} · ${servingsSummary(source.servings, source.baseServings)}", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                    if (sources.size > 3) TextAction("查看全部 ${sources.size} 道菜", onEditRecipes)
                    MealDateAction(scheduledDay, onScheduleMeal, enabled = !readOnly && !loading)
                    HorizontalDivider(Modifier.padding(top = 12.dp), color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
            if (loading) item(key = "loading") { LoadingOrMessage(true, "正在合并食材，已买进度会保留…") }
            if (dirty && !loading) item(key = "dirty") {
                Text("菜谱用量或份数已变化。下方保留上次的清单，更新后重新核对，同名同单位的已买量会保留。", Modifier.padding(vertical = 12.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!error.isNullOrBlank()) item(key = "error") {
                Surface(color = MaterialTheme.colorScheme.errorContainer, shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp)) {
                    Text(error, Modifier.fillMaxWidth().padding(16.dp), color = MaterialTheme.colorScheme.onErrorContainer)
                }
            }
            if (shoppingItems.isEmpty() && currentKitchen == null) item(key = "empty") {
                Column(Modifier.padding(vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(if (sources.isEmpty()) "清单还是空的" else "菜已选好，生成这餐的清单", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                    Text(if (sources.isEmpty()) "去选一道菜，同名同单位的食材会自动合并。" else "点击底部更新采购清单，核对所需食材和用量。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (pending.isNotEmpty()) item(key = "pending-title") { SectionTitle("待买 · ${pending.size}") }
            items(pending, key = { "row-${key(it)}" }) { row -> ShoppingItemRow(row, false, canToggle) { onToggleBought(key(row)) } }
            if (purchased.isNotEmpty()) item(key = "purchased-title") {
                TextAction(if (showPurchased) "收起已买 · ${purchased.size} 项" else "展开已买 · ${purchased.size} 项", { showPurchased = !showPurchased }, modifier = Modifier.fillMaxWidth())
            }
            if (showPurchased) items(purchased, key = { "row-${key(it)}" }) { row -> ShoppingItemRow(row, true, canToggle) { onToggleBought(key(row)) } }
            if (!dirty && pending.isEmpty() && purchased.isNotEmpty()) item(key = "ready") {
                Text("食材已备齐。也可以展开已买，重新核对数量。", Modifier.padding(vertical = 12.dp), color = MaterialTheme.colorScheme.tertiary)
            }
            if (ingredientNotes.isNotEmpty()) item(key = "notes") {
                Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionTitle("原方补充用量")
                    ingredientNotes.forEach { note ->
                        Text("${note.name} · 本餐 ${note.servings} 份 / 原方 ${note.baseServings} 份", fontWeight = FontWeight.Medium)
                        note.notes.forEach { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
                    }
                }
            }
            if (currentKitchen == null && privateSelections.isNotEmpty() && pending.isEmpty() && shoppingItems.isNotEmpty()) item(key = "private-help") { kitchen() }
        }
    }
}

@Composable
private fun ShoppingItemRow(item: ShoppingListItem, isBought: Boolean, enabled: Boolean, onToggle: () -> Unit) {
    val markColor = if (isBought) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant
    val textColor = if (isBought) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp)
            .semantics { stateDescription = if (isBought) "已买" else "待买" }
            .toggleable(value = isBought, role = Role.Checkbox, enabled = enabled, onValueChange = { onToggle() })
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Canvas(Modifier.size(24.dp)) {
            val stroke = 1.8.dp.toPx()
            drawCircle(markColor, radius = size.minDimension / 2f - stroke, style = Stroke(stroke))
            if (isBought) {
                drawLine(markColor, Offset(size.width * .25f, size.height * .5f), Offset(size.width * .43f, size.height * .68f), stroke, cap = StrokeCap.Round)
                drawLine(markColor, Offset(size.width * .43f, size.height * .68f), Offset(size.width * .76f, size.height * .3f), stroke, cap = StrokeCap.Round)
            }
        }
        Text(item.name, Modifier.weight(1f), fontSize = 18.sp, lineHeight = 26.sp, color = textColor,
            textDecoration = if (isBought) TextDecoration.LineThrough else TextDecoration.None)
        Column(Modifier.widthIn(max = 132.dp), horizontalAlignment = Alignment.End) {
            Text(item.quantity.stripTrailingZeros().toPlainString(), fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Medium,
                style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"), color = textColor)
            Text(item.unit, fontSize = 14.sp, lineHeight = 20.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
}
