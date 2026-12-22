package com.yirenshi.meals

internal fun advanceCookingState(life: LifeData, today: String): LifeData {
    val kitchen = requireNotNull(life.kitchen) { "当前没有进行中的这餐" }
    require(HealthDates.validDay(today))
    return if (kitchen.step < kitchen.steps.lastIndex) {
        life.copy(kitchen = kitchen.copy(step = kitchen.step + 1))
    } else {
        life.copy(
            kitchen = null,
            meals = (life.meals + CookedMeal(
                kitchen.id, kitchen.scheduledDay ?: today, kitchen.dishes,
            )).distinctBy(CookedMeal::id),
        )
    }
}

internal fun previousCookingState(life: LifeData): LifeData {
    val kitchen = life.kitchen ?: return life
    return if (kitchen.step > 0) life.copy(kitchen = kitchen.copy(step = kitchen.step - 1)) else life
}
