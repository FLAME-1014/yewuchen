package com.yirenshi.meals

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun QuickMealsSection(vm: MealsViewModel, day: String) {
    var session by rememberSaveable(day) { mutableStateOf("") }
    var snapshot by rememberSaveable(day) { mutableStateOf("") }
    var initialSlot by rememberSaveable(day) { mutableStateOf("breakfast") }
    var deleting by rememberSaveable(day) { mutableStateOf<String?>(null) }
    val ready = !vm.loadingHealth.value && vm.healthError.value == null
    fun open(slot: String) {
        snapshot = journalJson.encodeToString(QuickMealSnapshot.serializer(), quickMealSnapshot(vm.life.value, day))
        initialSlot = slot
        session = freshId()
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (day == HealthDates.today()) "今天吃过的餐食" else "当天餐食", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        if (day <= HealthDates.today()) TextAction("快捷补记一餐", { open(currentMealSlot()) }, enabled = ready)
        Text("补记会显示在当天餐食中，不计入自炊统计。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (vm.plannerUndo.value?.meals?.isNotEmpty() == true) PlannerUndoBar(vm)
        vm.life.value.meals.filter { it.day == day }.asReversed().forEach { meal ->
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (meal.mealTitle.isBlank()) Text("仅记录了餐次", style = MaterialTheme.typography.bodyLarge)
                else Text(meal.mealTitle, style = MaterialTheme.typography.bodyLarge)
                Text(meal.mealLabel, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (meal.photoId != null) MealPhotoPreview(vm, meal.photoId, meal.photoUnavailable)
                if (meal.selfCooked) Text(meal.reviewSummary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                else {
                    TextAction("编辑${mealSlotLabel(meal.slot)}补记", { open(requireNotNull(meal.slot)) }, enabled = ready)
                    TextAction("删除${mealSlotLabel(meal.slot)}补记", { deleting = journalJson.encodeToString(CookedMeal.serializer(), meal) }, enabled = ready)
                }
            }
        }
    }
    if (session.isNotEmpty()) QuickMealForm(vm, session, snapshot, initialSlot, { snapshot = it }, { session = "" })
    deleting?.let { raw ->
        val meal = journalJson.decodeFromString(CookedMeal.serializer(), raw)
        PlannerDeleteDialog(vm, "删除${mealSlotLabel(meal.slot)}补记？", "将删除「${meal.mealTitle.ifBlank { "仅记录了餐次" }}」。当天生活状态和其他餐食会保留。",
            "补记已删除", { deleting = null }) { deleteQuickMeal(it, meal) }
    }
}

@Composable
private fun QuickMealForm(
    vm: MealsViewModel, session: String, rawSnapshot: String, initialSlot: String,
    updateSnapshot: (String) -> Unit, close: () -> Unit,
) {
    val expected = journalJson.decodeFromString(QuickMealSnapshot.serializer(), rawSnapshot)
    fun original(slot: String) = expected.meals.singleOrNull { !it.selfCooked && it.slot == slot }?.manualMealName.orEmpty()
    var slot by rememberSaveable(session) { mutableStateOf(initialSlot) }
    var breakfast by rememberSaveable(session) { mutableStateOf(original("breakfast")) }
    var lunch by rememberSaveable(session) { mutableStateOf(original("lunch")) }
    var dinner by rememberSaveable(session) { mutableStateOf(original("dinner")) }
    var mood by rememberSaveable(session) { mutableStateOf(0) }
    var energy by rememberSaveable(session) { mutableStateOf(0) }
    var note by rememberSaveable(session) { mutableStateOf("") }
    var photoSelection by remember(session) { mutableStateOf(MealPhotoFormSelection()) }
    val existingMeal = expected.meals.singleOrNull { !it.selfCooked && it.slot == slot }
    val name = when (slot) { "breakfast" -> breakfast; "lunch" -> lunch; else -> dinner }
    val conflict = quickMealConflict(expected.meals, slot)
    val stale = quickMealSnapshot(vm.life.value, expected.day) != expected
    val dirty = breakfast != original("breakfast") || lunch != original("lunch") || dinner != original("dinner") || mood > 0 || energy > 0 || note.isNotEmpty() || photoSelection.draft != null || photoSelection.remove
    PlannerFormDialog(vm, "快捷补记一餐", dirty, conflict == null && !stale, close, save = {
        vm.saveQuickMealWithPhoto(expected, slot, name, mood.takeIf { it > 0 }, energy.takeIf { it > 0 }, note,
            photoSelection.draft, photoSelection.remove)
    }) {
        Text(expected.day, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            mealSlots.forEach { value -> FilterChip(slot == value, { slot = value }, { Text(mealSlotLabel(value)) }, modifier = Modifier.heightIn(min = 48.dp)) }
        }
        OutlinedTextField(name, { value -> when (slot) { "breakfast" -> breakfast = value; "lunch" -> lunch = value; else -> dinner = value } },
            label = { Text("餐食描述") }, placeholder = { Text("例如：楼下的牛肉面") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        MealPhotoControls(vm, existingMeal?.takeIf { !photoSelection.remove }?.photoId, existingMeal?.takeIf { !photoSelection.remove }?.photoMime,
            existingMeal?.photoUnavailable == true && !photoSelection.remove && photoSelection.draft == null,
            photoSelection.draft, enabled = !stale, selectionFailure = photoSelection.failure,
            onDraft = { photoSelection = photoSelection.selected(it) },
            onFailure = { photoSelection = photoSelection.failed(it) },
            onRemove = { photoSelection = photoSelection.removed() })
        Text("保存为补记 · 非自炊。已有补记会用原编号编辑，只保存当前所选餐次。", style = MaterialTheme.typography.bodySmall)
        conflict?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (conflict != null) expected.meals.forEach { Text("${it.mealLabel} · ${it.mealTitle}", style = MaterialTheme.typography.bodySmall) }
        if (stale) {
            Text("当天餐次或状态已变化，输入已保留。重新读取后请核对再保存。", color = MaterialTheme.colorScheme.error)
            TextAction("重新读取当天记录（保留输入）", {
                updateSnapshot(journalJson.encodeToString(QuickMealSnapshot.serializer(), quickMealSnapshot(vm.life.value, expected.day)))
            })
        }
        Text("当天生活状态 · 选填", style = MaterialTheme.typography.titleSmall)
        expected.state?.let {
            Text("已保存：心情 ${it.mood ?: "未填"} · 精力 ${it.energy ?: "未填"}${if (it.note.isBlank()) "" else " · ${it.note}"}", style = MaterialTheme.typography.bodySmall)
        }
        PlannerScoreField("心情", mood, "不修改心情") { mood = it }
        PlannerScoreField("精力", energy, "不修改精力") { energy = it }
        OutlinedTextField(note, { note = it }, label = { Text("当天短记（选填）") }, modifier = Modifier.fillMaxWidth())
        Text("未填写的状态保留原值。清空或删除已有状态，请到当天状态编辑。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
