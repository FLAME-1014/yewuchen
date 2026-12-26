package com.yirenshi.meals

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.util.UUID

internal val journalJson = Json { encodeDefaults = true }
internal fun freshId() = UUID.randomUUID().toString()

@Serializable internal data class Plan(val id: String, val day: String, val title: String, val done: Boolean)
@Serializable internal data class LifeSeries(
    val id: String,
    val title: String,
    val kind: String,
    val startDay: String,
    val endDay: String,
    val weekdays: List<Int>,
)
@Serializable internal data class LifeOccurrence(val seriesId: String, val day: String, val status: String)
@Serializable internal data class LifeState(val day: String, val mood: Int?, val energy: Int?, val note: String)
@OptIn(ExperimentalSerializationApi::class)
@Serializable internal data class CookedMeal(
    val id: String, val day: String, val dishes: List<String>,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val actualMinutes: Int? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val rating: Int? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val selfCooked: Boolean = true,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val manualMealName: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val slot: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val photoId: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val photoMime: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val photoUnavailable: Boolean = false,
)
@Serializable internal data class Kitchen(
    val id: String, val dishes: List<String>, val steps: List<String>, val step: Int,
    val scheduledDay: String? = null, val groceries: List<Grocery> = emptyList(),
)
@Serializable internal data class Grocery(val name: String, val unit: String, val quantity: String, val purchased: String) {
    val key get() = "${name.length}:$name$unit"
    val complete get() = purchased.toBigDecimal() >= quantity.toBigDecimal()
}
@Serializable internal data class Basket(
    val publicPicks: Map<String, Int> = emptyMap(), val privatePicks: Map<String, Int> = emptyMap(),
    val owner: String = "", val rows: List<Grocery> = emptyList(), val dirty: Boolean = false,
    val scheduledDay: String? = null,
) {
    fun regenerate(items: List<ShoppingListItem>): Basket {
        val previous = rows.associateBy { it.name to it.unit }
        return copy(dirty = false, rows = items.map { item ->
            val quantity = item.quantity.stripTrailingZeros().toPlainString()
            val bought = previous[item.name to item.unit]?.purchased?.toBigDecimal() ?: java.math.BigDecimal.ZERO
            Grocery(item.name, item.unit, quantity, bought.min(item.quantity).stripTrailingZeros().toPlainString())
        })
    }
}
@Serializable internal data class LifeData(
    val favorites: Set<String> = emptySet(), val basket: Basket = Basket(), val kitchen: Kitchen? = null,
    val meals: List<CookedMeal> = emptyList(), val plans: List<Plan> = emptyList(),
    val series: List<LifeSeries> = emptyList(), val occurrences: List<LifeOccurrence> = emptyList(),
    val states: List<LifeState> = emptyList(),
) {
    fun validate() {
        require(favorites.none(String::isBlank))
        require((basket.publicPicks.values + basket.privatePicks.values).all { it in 1..12 })
        require(basket.privatePicks.isEmpty() || basket.owner.isNotBlank())
        require(basket.rows.distinctBy { it.key }.size == basket.rows.size)
        basket.rows.forEach { require(it.name.isNotBlank() && it.unit.isNotBlank() && it.quantity.toBigDecimal().signum() > 0 && it.purchased.toBigDecimal().signum() >= 0) }
        basket.scheduledDay?.let { require(HealthDates.validDay(it)) }
        kitchen?.let {
            require(it.id.isNotBlank() && it.steps.isNotEmpty() && it.step in it.steps.indices && it.dishes.isNotEmpty())
            it.scheduledDay?.let { day -> require(HealthDates.validDay(day)) }
            require(it.groceries.distinctBy(Grocery::key).size == it.groceries.size)
            it.groceries.forEach { row ->
                require(row.name.isNotBlank() && row.unit.isNotBlank() && row.quantity.toBigDecimal().signum() > 0 && row.purchased.toBigDecimal().signum() >= 0)
            }
        }
        require(meals.distinctBy { it.id }.size == meals.size)
        meals.forEach { meal ->
            require(meal.id.isNotBlank() && HealthDates.validDay(meal.day))
            require(meal.slot == null || meal.slot in mealSlots)
            require(meal.selfCooked || (meal.slot in mealSlots && meal.manualMealName != null))
            require(meal.dishes.isNotEmpty() || meal.isUnnamedQuickMeal)
            meal.validateReview()
            meal.validateMealPhoto()
        }
        require(plans.distinctBy { it.id }.size == plans.size && plans.all { it.id.isNotBlank() && it.title.isNotBlank() && HealthDates.validDay(it.day) })
        require(series.distinctBy { it.id }.size == series.size)
        require(series.all { row ->
            row.id.isNotBlank() && row.title.isNotBlank() && row.kind in setOf("plan", "habit") &&
                HealthDates.validDay(row.startDay) &&
                (row.endDay.isEmpty() || HealthDates.validDay(row.endDay) && row.endDay >= row.startDay) &&
                row.weekdays.isNotEmpty() && row.weekdays.size == row.weekdays.distinct().size &&
                row.weekdays.all { it in 1..7 }
        })
        require(occurrences.distinctBy { it.seriesId to it.day }.size == occurrences.size)
        require(occurrences.all { row ->
            row.seriesId.isNotBlank() && HealthDates.validDay(row.day) && row.status in setOf("done", "skipped") &&
                series.firstOrNull { it.id == row.seriesId }?.let { plannerSeriesOccurs(it, row.day) } == true
        })
        require(states.distinctBy { it.day }.size == states.size)
        require(states.all { row ->
            HealthDates.validDay(row.day) && row.mood.let { it == null || it in 1..5 } &&
                row.energy.let { it == null || it in 1..5 } &&
                (row.mood != null || row.energy != null || row.note.isNotBlank())
        })
    }
}
