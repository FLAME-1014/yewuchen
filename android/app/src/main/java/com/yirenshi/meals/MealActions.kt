package com.yirenshi.meals

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import android.app.DatePickerDialog
import java.util.Calendar

@Composable
internal fun MealDateAction(scheduledDay: String?, onSchedule: (String?) -> Unit, enabled: Boolean = true) {
    val context = LocalContext.current
    Column {
        TextAction(if (scheduledDay == null) "安排这餐 · 今天" else "用餐日期 · $scheduledDay", {
            val initial = scheduledDay ?: HealthDates.today()
            val parts = initial.split('-').map(String::toInt)
            DatePickerDialog(context, { _, year, month, day ->
                onSchedule("%04d-%02d-%02d".format(java.util.Locale.ROOT, year, month + 1, day))
            }, parts[0], parts[1] - 1, parts[2]).apply {
                datePicker.minDate = Calendar.getInstance().apply {
                    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
                }.timeInMillis
            }.show()
        }, enabled = enabled, modifier = Modifier.fillMaxWidth())
        if (scheduledDay != null) TextAction("改为今天", { onSchedule(null) }, enabled = enabled)
    }
}

@Composable
private fun rememberRecipePhoto(assetPath: String?): ImageBitmap? {
    val context = LocalContext.current
    val state = remember(assetPath, context) {
        mutableStateOf<ImageBitmap?>(null)
    }
    LaunchedEffect(assetPath, context) {
        state.value = if (assetPath.isNullOrBlank()) null else withContext(Dispatchers.IO) {
            runCatching {
                val decoded = if (assetPath.startsWith("/")) File(assetPath).inputStream().use(BitmapFactory::decodeStream)
                    else context.assets.open(assetPath).use(BitmapFactory::decodeStream)
                decoded?.asImageBitmap()
            }.getOrNull()
        }
    }
    return state.value
}

@Composable
internal fun IngredientFilters(
    words: List<String>,
    chosen: List<String>,
    toggle: (String) -> Unit,
    limit: String,
    onLimit: (String) -> Unit,
    favorites: Boolean,
    onFavorites: () -> Unit,
) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    ContentCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("手边食材", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text("已选 ${chosen.size}", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        TextAction(if (expanded) "收起食材" else "选择已有食材", { expanded = !expanded })
        if (expanded) words.chunked(4).forEach { group ->
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                group.forEach { word ->
                    FilterChip(selected = word in chosen, onClick = { toggle(word) }, label = { Text(word) }, modifier = Modifier.padding(end = 6.dp))
                }
            }
        }
        OutlinedTextField(limit, { onLimit(it.filter(Char::isDigit).take(3)) }, Modifier.fillMaxWidth(), label = { Text("最多用时（分钟）") }, singleLine = true)
        FilterChip(selected = favorites, onClick = onFavorites, label = { Text(if (favorites) "只看收藏中" else "只看收藏") })
    }
}

@Composable
internal fun RecipeCover(recipeId: String, name: String, modifier: Modifier = Modifier) {
    RecipeCover(recipeId, name, imageAsset = "recipe-photos/$recipeId.jpg", modifier = modifier)
}

@Composable
internal fun RecipeCover(recipeId: String, name: String, imageAsset: String?, modifier: Modifier = Modifier) {
    val bitmap = rememberRecipePhoto(imageAsset)
    if (bitmap != null) {
        Image(bitmap, name, modifier.clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
    } else {
        Surface(modifier = modifier, shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
            Box(contentAlignment = Alignment.Center) {
                Text("暂无照片", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
internal fun KitchenPanel(vm: MealsViewModel, catalog: RecipeCatalog?, showForwardAction: Boolean = true) {
    val basket = vm.basketForUser()
    val kitchen = vm.life.value.kitchen
    if (kitchen != null) {
        ContentCard {
            Text("接着做", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
            Text(kitchen.dishes.joinToString("、"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            kitchen.scheduledDay?.let { Text("安排在 $it", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            LinearProgressIndicator(
                progress = ((kitchen.step + 1f) / kitchen.steps.size.coerceAtLeast(1)).coerceIn(0f, 1f),
                modifier = Modifier.fillMaxWidth(),
                color = MaterialTheme.colorScheme.primary,
                trackColor = MaterialTheme.colorScheme.surfaceVariant,
            )
            Text("第 ${kitchen.step + 1} / ${kitchen.steps.size} 步", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(kitchen.steps.getOrNull(kitchen.step).orEmpty(), style = MaterialTheme.typography.bodyLarge)
            if (showForwardAction) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryAction("上一步", { vm.updateLife { if (it.kitchen == kitchen) it.copy(kitchen = kitchen.copy(step = kitchen.step - 1)) else it } }, enabled = kitchen.step > 0 && !vm.cookingInProgress.value, modifier = Modifier.weight(1f))
                PrimaryAction(
                    if (kitchen.step == kitchen.steps.lastIndex) "完成并记一餐" else "下一步",
                    vm::advanceCooking, enabled = !vm.cookingInProgress.value, modifier = Modifier.weight(1f),
                )
            } else TextAction("回到专注烹饪", { vm.page.value = AppPage.COOKING }, modifier = Modifier.fillMaxWidth())
        }
    } else if (basket.rows.isNotEmpty() && !basket.dirty && basket.rows.all { it.complete }) {
        if (basket.scheduledDay != null && basket.scheduledDay > HealthDates.today()) {
            Text("这餐安排在 ${basket.scheduledDay}，当天才能开始做。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else
        if (basket.privatePicks.isNotEmpty()) {
            Text("本餐含个人菜谱，可从我的菜谱查看做法。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (catalog != null && showForwardAction) {
            PrimaryAction("食材已备齐，开始做", { vm.startCooking(catalog) }, enabled = !vm.cookingInProgress.value)
        }
    }
}
