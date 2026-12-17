package com.yirenshi.meals

fun main() {
    val old = """{"basket":{"publicPicks":{"old-recipe":1}},"kitchen":{"id":"old-meal","dishes":["旧菜"],"steps":["第一步","第二步"],"step":1}}"""
    val legacy = journalJson.decodeFromString(LifeData.serializer(), old).also(LifeData::validate)
    check(legacy.basket.scheduledDay == null && legacy.kitchen?.scheduledDay == null)
    check(legacy.kitchen?.step == 1 && legacy.kitchen?.steps?.last() == "第二步")
    check(legacy.kitchen?.groceries?.isEmpty() == true) { "Older cooking snapshots remain readable without grocery details" }
    val day = HealthDates.shift(HealthDates.today(), 1)
    val planned = legacy.copy(basket = legacy.basket.copy(scheduledDay = day))
    val roundtrip = journalJson.decodeFromString(LifeData.serializer(), journalJson.encodeToString(LifeData.serializer(), planned))
    check(roundtrip == planned)
    check(planned.basket.regenerate(listOf(ShoppingListItem("番茄", 1.toBigDecimal(), "个"))).scheduledDay == day)
    val kitchen = legacy.kitchen!!.copy(scheduledDay = day)
    check(kitchen.copy(step = 0).scheduledDay == day)
    val kitchenWithGroceries = kitchen.copy(groceries = listOf(Grocery("番茄", "个", "2", "2")))
    val kitchenRoundTrip = journalJson.decodeFromString(Kitchen.serializer(), journalJson.encodeToString(Kitchen.serializer(), kitchenWithGroceries))
    check(kitchenRoundTrip == kitchenWithGroceries) { "The purchased grocery snapshot survives a kitchen save/reload" }
    check(runCatching { legacy.copy(basket = legacy.basket.copy(scheduledDay = "2026-02-30")).validate() }.isFailure)
    println("8 meal date compatibility assertions passed")
}
