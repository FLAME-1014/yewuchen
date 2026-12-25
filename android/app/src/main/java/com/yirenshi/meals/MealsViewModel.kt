package com.yirenshi.meals

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal enum class AppPage { STARTING, WELCOME, AUTH, AUTH_DONE, TODAY, RECIPES, RECIPE_DETAIL, SHOPPING, COOKING, COOKED, STATS, HEALTH_HISTORY, SETTINGS, SETTINGS_ACCOUNT, SETTINGS_REMINDERS, SETTINGS_PLANS, SETTINGS_HEALTH, SETTINGS_BACKUP, SETTINGS_DATA, SETTINGS_PRIVACY, SETTINGS_RULES, RECIPE_EDITOR, RECIPE_PHOTO, PRIVATE_RECIPES }

internal data class AppNotice(val text: String, val isError: Boolean = false)

internal fun mealPhotoReferences(life: LifeData, undo: PlannerUndoToken?): Set<String> {
    val ids = life.meals.mapNotNullTo(mutableSetOf(), CookedMeal::photoId)
    undo?.meals?.mapNotNullTo(ids) { it.before?.photoId }
    return ids
}

internal class MealsViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = AppPreferences(application)
    private val healthStorage = HealthStorage(application)
    private val mealPhotoStore = MealPhotoStore(java.io.File(application.noBackupFilesDir, "meal-photos"))
    private val healthLock = Mutex()
    private var undoEntries: List<HealthEntry>? = null
    private val endpointStore = ServiceEndpointStore(application)
    private val tokenStore = SecureTokenStore(application)
    private val transport = BearerHttpTransport(endpointStore, tokenStore)
    private val accountRepository = AccountRepository(transport, tokenStore)
    private val privateRecipesRepository = PrivateRecipeRepository(application, transport)
    private val importRepository = RecipeImportRepository(transport)
    private val shoppingRepository = ShoppingListRepository(transport, privateRecipesRepository)
    private val workScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var actionRevision = 0L
    private var authAttemptRevision = 0L
    private var recipeListRevision = 0L
    private var shoppingRevision = 0L
    private val photoRevisions = mutableMapOf<String, Long>()
    private var latestResolvedCatalog: RecipeCatalog? = null
    private var catalogEndpoint: String? = null

    fun applyResolvedCatalog(catalog: RecipeCatalog?, endpoint: String) {
        if (serviceAddress.value != endpoint) return
        val previous = latestResolvedCatalog?.takeIf { catalogEndpoint == endpoint }
        catalogEndpoint = endpoint
        val merged = if (endpoint.isNotBlank() && catalog != null) {
            if (previous == null) catalog else catalog.copy(legacyRecipes = (
                catalog.legacyRecipes + previous.recipes + previous.legacyRecipes
            ).filter { candidate -> catalog.recipes.none { it.id == candidate.id } }.distinctBy { it.id })
        } else catalog
        latestResolvedCatalog = merged?.let { available ->
            val selected = life.value.basket.publicPicks.keys + life.value.kitchen?.dishes.orEmpty()
            available.withSelectedRecipes((available.legacyRecipes.filter { it.name in selected }).map { it.id }.toSet() + life.value.basket.publicPicks.keys)
        }
    }
    fun createShoppingList(
        publicSelections: Map<String, Int>,
        privateSelections: Map<String, Int>,
    ) {
        val catalog = latestResolvedCatalog ?: run {
            shoppingError.value = "公共菜谱暂不可用，请检查目录更新后重试"
            notice.value = AppNotice("公共菜谱暂不可用，请检查目录更新后重试", true)
            page.value = AppPage.SHOPPING
            return
        }
        createShoppingList(publicSelections, privateSelections, catalog)
    }

    fun resolvedCatalog(): RecipeCatalog? = latestResolvedCatalog
    fun latestCatalogSnapshot(): RecipeCatalog? = latestResolvedCatalog

    val page = androidx.compose.runtime.mutableStateOf(AppPage.STARTING)
    val pendingReminderKind = androidx.compose.runtime.mutableStateOf<HealthKind?>(null)
    fun openReminder(kind: String) {
        pendingReminderKind.value = when (kind) {
            "water" -> HealthKind.WATER
            "sleep" -> HealthKind.SLEEP
            "activity" -> HealthKind.WORKOUT
            else -> return
        }
    }
    val authUser = androidx.compose.runtime.mutableStateOf<AuthUser?>(null)
    val authExpiresAt = androidx.compose.runtime.mutableStateOf<String?>(null)
    val sessionCheckInProgress = androidx.compose.runtime.mutableStateOf(false)
    val sessionAuthenticated = androidx.compose.runtime.mutableStateOf(false)
    val authInProgress = androidx.compose.runtime.mutableStateOf(false)
    val passwordRecoveryInProgress = androidx.compose.runtime.mutableStateOf(false)
    val passwordRecoveryCompletedRevision = androidx.compose.runtime.mutableIntStateOf(0)
    val logoutInProgress = androidx.compose.runtime.mutableStateOf(false)
    val accountSecurityInProgress = androidx.compose.runtime.mutableStateOf(false)
    val accountSecurityNotice = androidx.compose.runtime.mutableStateOf<AppNotice?>(null)
    val sessionError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val privateRecipesLoading = androidx.compose.runtime.mutableStateOf(false)
    val privateRecipesError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val privateRecipes = androidx.compose.runtime.mutableStateOf<List<PrivateRecipe>>(emptyList())
    val goals = androidx.compose.runtime.mutableStateOf(DailyGoals())
    val life = androidx.compose.runtime.mutableStateOf(LifeData())
    fun snapshot() = HealthData(goals.value, healthEntries.value, life.value)
    fun makeMealPhotoDraft(bytes: ByteArray, claimedMime: String?) = mealPhotoStore.draft(bytes, claimedMime)
    fun readMealPhoto(photoId: String): StoredMealPhoto? = runCatching { mealPhotoStore.read(photoId) }.getOrNull()
    suspend fun saveQuickMealWithPhoto(
        expected: QuickMealSnapshot, slot: String, name: String, mood: Int?, energy: Int?, note: String,
        photo: MealPhotoDraft?, removePhoto: Boolean,
    ): Boolean = healthAction(false) {
        val current = life.value
        val previous = expected.meals.singleOrNull { !it.selfCooked && it.slot == slot }
        val candidate = saveQuickMeal(current, expected, slot, name, mood, energy, note)
        val staged = if (photo == null) null else withContext(Dispatchers.IO) { mealPhotoStore.write(photo) }
        val oldId = previous?.photoId
        val nextId = when { removePhoto -> null; staged != null -> staged.photoId; else -> oldId }
        val meals = candidate.meals.map { meal ->
            if (meal.day == expected.day && !meal.selfCooked && meal.slot == slot) when {
                removePhoto -> meal.withMealPhoto(null, null)
                staged != null -> meal.withMealPhoto(staged.photoId, staged.mime)
                else -> meal.copy(photoId = nextId, photoMime = previous?.photoMime,
                    photoUnavailable = previous?.photoUnavailable ?: false)
            } else meal
        }
        val saved = candidate.copy(meals = meals).also(LifeData::validate)
        try {
            persistHealth(snapshot().copy(life = saved))
        } catch (error: Exception) {
            if (staged != null && staged.photoId != oldId) withContext(Dispatchers.IO) { mealPhotoStore.remove(staged.photoId) }
            throw error
        }
        publishPlannerUndo(plannerCreateUndo(current, saved, "餐次已保存；当天生活状态按本次填写合并，未填项已保留", android.os.SystemClock.elapsedRealtime()))
        notice.value = AppNotice("餐次已保存；当天生活状态按本次填写合并，未填项已保留")
        true
    }
    suspend fun saveCookedMealPhoto(expected: CookedMeal, photo: MealPhotoDraft?, removePhoto: Boolean): Boolean = healthAction(false) {
        require(life.value.meals.firstOrNull { it.id == expected.id } == expected) { "这餐记录已变化，请重新查看" }
        val staged = if (photo == null) null else withContext(Dispatchers.IO) { mealPhotoStore.write(photo) }
        val updated = when {
            removePhoto -> expected.withMealPhoto(null, null)
            staged != null -> expected.withMealPhoto(staged.photoId, staged.mime)
            else -> expected
        }
        val next = life.value.copy(meals = life.value.meals.map { if (it.id == expected.id) updated else it }).also(LifeData::validate)
        try {
            persistHealth(snapshot().copy(life = next))
        } catch (error: Exception) {
            if (staged != null && staged.photoId != expected.photoId) withContext(Dispatchers.IO) { mealPhotoStore.remove(staged.photoId) }
            throw error
        }
        if (expected.photoId != null && expected.photoId != updated.photoId) cleanupMealPhotos()
        true
    }
    fun updateLife(change: (LifeData) -> LifeData) {
        workScope.launch { healthAction(Unit) { persistHealth(snapshot().copy(life = change(life.value))) } }
    }
    val plannerUndo = androidx.compose.runtime.mutableStateOf<PlannerUndoToken?>(null)
    suspend fun expirePlannerUndo(id: String) {
        val expected = plannerUndo.value?.takeIf { it.id == id } ?: return
        kotlinx.coroutines.delay((expected.until - android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L))
        if (plannerUndo.value?.id == id) {
            plannerUndo.value = null
            cleanupMealPhotos()
        }
    }
    private fun publishPlannerUndo(next: PlannerUndoToken?) {
        val previous = plannerUndo.value
        plannerUndo.value = next
        if (previous?.meals?.isNotEmpty() == true && previous.id != next?.id) {
            cleanupMealPhotos()
        }
        if (next?.meals?.isNotEmpty() == true) workScope.launch {
            kotlinx.coroutines.delay((next.until - android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L))
            if (plannerUndo.value?.id == next.id) {
                plannerUndo.value = null
                cleanupMealPhotos()
            }
        }
    }

    private fun cleanupMealPhotos() {
        // Callers may hold healthLock. Queue a separate job and keep the lock through the sweep.
        workScope.launch {
            healthLock.withLock {
                val referencedIds = mealPhotoReferences(life.value, plannerUndo.value)
                withContext(Dispatchers.IO) { mealPhotoStore.removeUnreferenced(referencedIds) }
            }
        }
    }
    suspend fun changePlanner(message: String, change: (LifeData) -> LifeData): Boolean = healthAction(false) {
        val before = life.value
        val after = change(before).also(LifeData::validate)
        persistHealth(snapshot().copy(life = after))
        publishPlannerUndo(plannerCreateUndo(before, after, message, android.os.SystemClock.elapsedRealtime()))
        notice.value = AppNotice(message)
        true
    }
    fun updatePlanner(message: String, change: (LifeData) -> LifeData) {
        workScope.launch { changePlanner(message, change) }
    }
    suspend fun undoPlanner(id: String): Boolean = healthAction(false) {
        val token = plannerUndo.value
        require(token != null && token.id == id) { "这次操作已被后续操作替代" }
        val restored = try {
            plannerRestoreUndo(life.value, token, android.os.SystemClock.elapsedRealtime())
        } catch (error: Exception) {
            plannerUndo.value = null
            cleanupMealPhotos()
            notice.value = AppNotice(error.message ?: "相关记录已变化，请重新查看", true)
            return@healthAction false
        }
        persistHealth(snapshot().copy(life = restored))
        plannerUndo.value = null
        cleanupMealPhotos()
        notice.value = AppNotice("已撤销这次生活记录操作")
        true
    }
    val cookingInProgress = androidx.compose.runtime.mutableStateOf(false)
    val completedMealId = androidx.compose.runtime.mutableStateOf<String?>(null)

    fun startCooking(catalog: RecipeCatalog?) {
        if (cookingInProgress.value || shoppingLoading.value) return
        val expected = basketForUser()
        val origin = page.value
        cookingInProgress.value = true
        workScope.launch {
            try {
                val saved = healthAction(false) {
                    require(basketForUser() == expected && life.value.kitchen == null && !shoppingLoading.value) { "采购状态已变，请重新查看" }
                    require(expected.scheduledDay == null || expected.scheduledDay <= HealthDates.today()) { "这餐安排在 ${expected.scheduledDay}，当天才能开做" }
                    require(!expected.dirty && expected.rows.isNotEmpty() && expected.rows.all { it.complete }) { "请先更新清单并买齐食材" }
                    require(expected.privatePicks.isEmpty()) { "本餐含个人菜谱，请从我的菜谱查看做法" }
                    val currentCatalog = latestResolvedCatalog ?: catalog
                    require(currentCatalog?.requiresShoppingReview(expected) != true) { "菜谱用量已更新，请先更新采购清单并重新核对" }
                    val available = currentCatalog?.let { (it.recipes + it.legacyRecipes).distinctBy { recipe -> recipe.id } }.orEmpty()
                    val dishes = expected.publicPicks.keys.map { id ->
                        requireNotNull(available.find { it.id == id }) { "本餐菜谱暂时无法读取，请先查看食谱" }
                    }
                    require(dishes.isNotEmpty() && dishes.all { it.steps.any(String::isNotBlank) }) { "本餐暂时没有可用做法，请先查看食谱" }
                    val steps = dishes.flatMap { recipe -> recipe.steps.filter(String::isNotBlank).map { "${recipe.name} · $it" } }
                    persistHealth(snapshot().copy(life = life.value.copy(
                        kitchen = Kitchen(freshId(), dishes.map { it.name }, steps, 0, expected.scheduledDay, expected.rows), basket = Basket(),
                    )))
                    true
                }
                if (saved && page.value == origin) page.value = AppPage.COOKING
            } finally { cookingInProgress.value = false }
        }
    }

    fun advanceCooking() {
        if (cookingInProgress.value) return
        val expected = life.value.kitchen ?: return
        cookingInProgress.value = true
        workScope.launch {
            try {
                var finished = false
                val saved = healthAction(false) {
                    require(life.value.kitchen == expected) { "烹饪进度已变，请重新查看" }
                    val next = advanceCookingState(life.value, HealthDates.today())
                    finished = next.kitchen == null
                    persistHealth(snapshot().copy(life = next))
                    if (finished) completedMealId.value = expected.id
                    true
                }
                if (saved && finished && page.value == AppPage.COOKING) page.value = AppPage.COOKED
            } finally { cookingInProgress.value = false }
        }
    }

    suspend fun saveMealReview(expected: CookedMeal, minutes: String, rating: Int?): Boolean = healthAction(false) {
        val next = life.value.withMealReview(expected, minutes, rating)
        if (next != life.value) {
            persistHealth(snapshot().copy(life = next))
            notice.value = AppNotice("已保存这餐回顾")
        }
        true
    }

    fun basketForUser(): Basket {
        val b = life.value.basket
        return if (b.privatePicks.isEmpty() || (authUser.value != null && b.owner == basketOwner())) b
            else Basket(publicPicks = b.publicPicks, dirty = true, scheduledDay = b.scheduledDay)
    }
    private fun basketOwner(): String = java.security.MessageDigest.getInstance("SHA-256").digest(
        (serviceAddress.value + "\u0000" + authUser.value?.username.orEmpty()).toByteArray(Charsets.UTF_8)
    ).joinToString("") { "%02x".format(it) }
    fun pick(id: String, delta: Int, privateRecipe: Boolean) {
        if (privateRecipe && delta > 0 && privateRecipes.value.find { it.id == id }?.canPurchase != true) {
            notice.value = AppNotice("请先补齐份数、食材用量和单位", true)
            return
        }
        shoppingRevision++
        shoppingLoading.value = false
        val owner = basketOwner()
        updateLife { state ->
            check(!privateRecipe || (authUser.value != null && owner == basketOwner())) { "请先登录对应账号" }
            val basket = basketForUser()
            val next = (if (privateRecipe) basket.privatePicks else basket.publicPicks).toMutableMap()
            val n = ((next[id] ?: 0) + delta).coerceIn(0, 12)
            if (n == 0) next.remove(id) else next[id] = n
            state.copy(basket = if (privateRecipe) basket.copy(privatePicks = next, owner = owner, dirty = true)
                else basket.copy(publicPicks = next, dirty = true))
        }
    }
    fun previousCookingStep() {
        if (cookingInProgress.value) return
        val expected = life.value.kitchen ?: return
        if (expected.step <= 0) return
        cookingInProgress.value = true
        workScope.launch {
            try {
                healthAction(Unit) {
                    require(life.value.kitchen == expected) { "烹饪进度已变，请重新查看" }
                    persistHealth(snapshot().copy(life = previousCookingState(life.value)))
                }
            } finally { cookingInProgress.value = false }
        }
    }
    fun setPublicServings(id: String, servings: Int) {
        require(servings in 0..12)
        shoppingRevision++
        shoppingLoading.value = false
        updateLife { state ->
            val basket = basketForUser()
            val picks = basket.publicPicks.toMutableMap()
            if (servings == 0) picks.remove(id) else picks[id] = servings
            state.copy(basket = basket.copy(publicPicks = picks, dirty = true))
        }
    }
    fun scheduleMeal(day: String?) = updateLife { state ->
        require(day == null || HealthDates.validDay(day)) { "请选择有效日期" }
        require(day == null || day >= HealthDates.today()) { "用餐日期不能早于今天" }
        require(state.kitchen == null) { "当前餐食已在烹饪，不能更改安排日期" }
        state.copy(basket = state.basket.copy(scheduledDay = day))
    }
    fun toggleGrocery(key: String) = updateLife { state ->
        val b = basketForUser()
        require(!b.dirty) { "份数已变，请先更新清单" }
        require(latestResolvedCatalog?.requiresShoppingReview(b) != true) { "菜谱用量已更新，请先更新采购清单并重新核对" }
        require(state.kitchen == null && !shoppingLoading.value && !cookingInProgress.value) { "烹饪或更新清单时仅可核对食材" }
        state.copy(basket = b.copy(rows = b.rows.map { if (it.key == key) it.copy(purchased = if (it.complete) "0" else it.quantity) else it }))
    }
    val healthEntries = androidx.compose.runtime.mutableStateOf(emptyList<HealthEntry>())
    val healthError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val canUndoHealth = androidx.compose.runtime.mutableStateOf(false)
    val serviceAddress = androidx.compose.runtime.mutableStateOf(endpointStore.read())
    val notice = androidx.compose.runtime.mutableStateOf<AppNotice?>(null)
    val shoppingItems = androidx.compose.runtime.mutableStateOf<List<ShoppingListItem>>(emptyList())
    val shoppingIngredientNotes = androidx.compose.runtime.mutableStateOf<List<ShoppingIngredientNote>>(emptyList())
    val shoppingPreviewNotes = androidx.compose.runtime.mutableStateOf<List<ShoppingIngredientNote>>(emptyList())
    val shoppingError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val shoppingLoading = androidx.compose.runtime.mutableStateOf(false)
    val restorePreview = androidx.compose.runtime.mutableStateOf<BackupRestorePreview?>(null)
    val restoreBusy = androidx.compose.runtime.mutableStateOf(false)
    val selectedPrivateId = androidx.compose.runtime.mutableStateOf<String?>(null)
    private var editorOrigin = AppPage.RECIPES
    private var editorOwner: RecipeOwner? = null
    val recipeEditor = androidx.compose.runtime.mutableStateOf<RecipeEditorState?>(null)
    val recipeImportUrl = androidx.compose.runtime.mutableStateOf("")
    val preparingPhoto = androidx.compose.runtime.mutableStateOf(false)
    val recipePhotoDraft = androidx.compose.runtime.mutableStateOf<RecipePhotoDraft?>(null)
    val reviewingImport = androidx.compose.runtime.mutableStateOf(false)
    val photoRetry = androidx.compose.runtime.mutableStateOf(false)
    private var reviewedDraft: RecipeEditorState? = null
    val recipeEditorOriginal = androidx.compose.runtime.mutableStateOf<RecipeEditorState?>(null)
    val recipeImportInProgress = androidx.compose.runtime.mutableStateOf(false)
    val recipeSaveInProgress = androidx.compose.runtime.mutableStateOf(false)
    val recipeMutationInProgress = androidx.compose.runtime.mutableStateOf(false)
    val discoveredImage = androidx.compose.runtime.mutableStateOf<SanitizedPhoto?>(null)

    val loadingHealth = androidx.compose.runtime.mutableStateOf(true)
    private val initialHealthLoad = workScope.launch {
        try {
            val data = withContext(Dispatchers.IO) {
                healthStorage.read().also { mealPhotoStore.removeUnreferenced(it.life.meals.mapNotNull(CookedMeal::photoId).toSet()) }
            }
            goals.value = data.goals
            life.value = data.life
            healthEntries.value = data.entries
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            healthError.value = "本机健康记录读取失败，请从设置恢复备份。"
        } finally {
            loadingHealth.value = false
        }
    }

    init {
        val base = endpointStore.read()
        val hasToken = base.isNotBlank() && runCatching { tokenStore.read(base) }.getOrNull() != null
        if (hasToken) {
            page.value = AppPage.STARTING
            preferences.cachedAccount()?.let { cached ->
                authUser.value = AuthUser("cached", cached.username, "")
                authExpiresAt.value = cached.expiresAt
            }
            validateSavedSession()
        } else {
            val cached = preferences.cachedAccount()
            if (cached != null) {
                authUser.value = AuthUser("cached", cached.username, "")
                authExpiresAt.value = cached.expiresAt
                page.value = AppPage.AUTH_DONE
                notice.value = AppNotice("登录状态已过期，请重新登录", true)
            } else {
                page.value = if (preferences.hasCompletedWelcome()) AppPage.TODAY else AppPage.WELCOME
            }
        }
        if (!hasToken && tokenStore.read(base).isNullOrBlank() && preferences.cachedAccount() == null) {
            authUser.value = null
            authExpiresAt.value = null
            sessionAuthenticated.value = false
            preferences.clearAccount()
        }
    }

    fun enterApp() {
        preferences.completeWelcome()
        authAttemptRevision += 1
        page.value = AppPage.TODAY
    }

    fun openAuth() {
        page.value = AppPage.AUTH
        if (notice.value?.isError != true) notice.value = null
    }

    fun retrySavedSession() {
        if (sessionCheckInProgress.value || accountSecurityInProgress.value) return
        sessionAuthenticated.value = false
        authAttemptRevision += 1
        validateSavedSession()
    }

    fun saveRefreshedSessionUser(user: AuthUser) {
        val expiry = preferences.cachedAccount()?.expiresAt ?: return
        preferences.saveAccount(user.username, expiry)
        authUser.value = user
    }

    fun cancelSavedSessionCheck() {
        if (sessionCheckInProgress.value) {
            authAttemptRevision += 1
            sessionCheckInProgress.value = false
            page.value = if (authUser.value != null) AppPage.AUTH_DONE
                else if (preferences.hasCompletedWelcome()) AppPage.TODAY else AppPage.WELCOME
        }
    }

    fun enterAfterAuthentication() {
        if (authUser.value != null && !sessionAuthenticated.value) {
            page.value = AppPage.TODAY
            return
        }
        page.value = AppPage.TODAY
    }

    fun recoverPassword(username: String, recoveryCode: String, newPassword: String, confirmation: String) {
        if (passwordRecoveryInProgress.value || authInProgress.value || logoutInProgress.value || accountSecurityInProgress.value) return
        val validation = validatePasswordRecoveryForm(username, recoveryCode, newPassword, confirmation)
        if (!validation.valid) {
            notice.value = AppNotice(validation.firstError.orEmpty(), true)
            return
        }
        val operation = ++authAttemptRevision
        passwordRecoveryInProgress.value = true
        notice.value = null
        workScope.launch {
            try {
                accountRepository.recoverPassword(username, recoveryCode, newPassword, confirmation)
                if (operation != authAttemptRevision) return@launch
                sessionError.value = null
                passwordRecoveryCompletedRevision.intValue++
                notice.value = AppNotice("密码已重设，请使用新密码登录。")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == authAttemptRevision) {
                    notice.value = AppNotice(passwordRecoveryFailureMessage(error), true)
                }
            } finally {
                passwordRecoveryInProgress.value = false
            }
        }
    }

    fun authenticate(username: String, password: String, register: Boolean, inviteCode: String? = null) {
        if (authInProgress.value || passwordRecoveryInProgress.value || logoutInProgress.value || accountSecurityInProgress.value) return
        val operation = ++authAttemptRevision
        authInProgress.value = true
        notice.value = null
        workScope.launch {
            try {
                val session = if (register) accountRepository.register(username, password, inviteCode?.trim()?.takeIf(String::isNotEmpty))
                    else accountRepository.login(username, password)
                if (operation != authAttemptRevision) return@launch
                sessionError.value = null
                if (authUser.value?.id != session.user.id) {
                    privateRecipes.value = emptyList()
                    selectedPrivateId.value = null
                    recipeImportUrl.value = ""
                }
                authUser.value = session.user
                authExpiresAt.value = session.expiresAt
                preferences.saveAccount(session.user.username, session.expiresAt)
                sessionAuthenticated.value = true
                preferences.completeWelcome()
                if (recipeEditor.value != null && editorOwner == recipeOwner(serviceAddress.value, session.user.id)) {
                    page.value = if (recipePhotoDraft.value != null) AppPage.RECIPE_PHOTO else AppPage.RECIPE_EDITOR
                } else {
                    recipeEditor.value = null
                    clearEditorHistory()
                    page.value = AppPage.AUTH_DONE
                }
                notice.value = AppNotice(if (register) "账号已创建并登录" else "已登录 ${session.user.username}")
                authInProgress.value = false
                loadPrivateRecipes()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == authAttemptRevision) {
                    notice.value = AppNotice(error.message ?: "连接服务失败", true)
                    sessionError.value = error.message ?: "连接服务失败"
                }
            } finally {
                if (operation == authAttemptRevision) authInProgress.value = false
            }
        }
    }

    private fun validateSavedSession() {
        val operation = ++authAttemptRevision
        sessionCheckInProgress.value = true
        workScope.launch {
            try {
                val user = accountRepository.currentUser()
                if (operation == authAttemptRevision) {
                    saveRefreshedSessionUser(user)
                    sessionAuthenticated.value = true
                    sessionError.value = null
                    notice.value = null
                    preferences.completeWelcome()
                    if (page.value == AppPage.STARTING) page.value = AppPage.TODAY
                    loadPrivateRecipes()
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == authAttemptRevision) {
                    val unauthorized = error is ApiException && error.statusCode == 401
                    sessionAuthenticated.value = false
                    if (unauthorized) {
                        sessionError.value = "登录状态已过期，请重新登录"
                        authUser.value = null
                        authExpiresAt.value = null
                        preferences.clearAccount()
                        privateRecipes.value = emptyList()
                        if (page.value == AppPage.STARTING) {
                            page.value = if (preferences.hasCompletedWelcome()) AppPage.TODAY else AppPage.WELCOME
                        }
                        notice.value = AppNotice("登录状态已过期，请重新登录", true)
                    } else {
                        sessionError.value = error.message ?: "暂时无法连接服务"
                        page.value = if (authUser.value != null) AppPage.AUTH_DONE
                            else if (preferences.hasCompletedWelcome()) AppPage.TODAY else AppPage.WELCOME
                        notice.value = AppNotice("暂时无法连接服务，本机离线功能仍可使用。${error.message.orEmpty()}", true)
                    }
                }
            } finally {
                if (operation == authAttemptRevision) sessionCheckInProgress.value = false
            }
        }
    }

    fun submitAccountSecurity(
        action: AccountSecurityAction,
        currentPassword: String,
        newPassword: String,
        confirmation: String,
        onSuccess: () -> Unit,
    ) {
        if (accountSecurityInProgress.value || authInProgress.value || logoutInProgress.value || !sessionAuthenticated.value) return
        val validation = validateAccountSecurityForm(action, currentPassword, newPassword, confirmation)
        if (!validation.valid) {
            accountSecurityNotice.value = AppNotice(validation.firstError.orEmpty(), true)
            return
        }
        val authOperation = authAttemptRevision
        val expectedSessionRevision = transport.sessionRevision()
        accountSecurityInProgress.value = true
        accountSecurityNotice.value = null
        notice.value = null
        workScope.launch {
            try {
                val result = when (action) {
                    AccountSecurityAction.CHANGE_PASSWORD -> accountRepository.changePassword(currentPassword, newPassword)
                    AccountSecurityAction.REVOKE_OTHER_SESSIONS -> accountRepository.revokeOtherSessions(currentPassword)
                }
                if (authOperation != authAttemptRevision || expectedSessionRevision != transport.sessionRevision()) return@launch
                notice.value = AppNotice(accountSecuritySuccessMessage(action, result))
                onSuccess()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (authOperation != authAttemptRevision) return@launch
                when (accountSecurityFailureDisposition(error)) {
                    AccountSecurityFailureDisposition.EXPIRE_SESSION -> expireSession()
                    AccountSecurityFailureDisposition.KEEP_SESSION ->
                        if (expectedSessionRevision == transport.sessionRevision()) {
                            // Wrong current password (403), throttling and connection errors all retain this login.
                            accountSecurityNotice.value = AppNotice(error.message ?: "账号安全操作失败，请重试", true)
                        }
                }
            } finally {
                accountSecurityInProgress.value = false
            }
        }
    }

    fun submitAccountLifecycle(
        action: AccountLifecycleAction,
        currentPassword: String,
        confirmUsername: String,
        secondConfirmed: Boolean,
        onSuccess: (List<String>?) -> Unit,
    ) {
        val user = authUser.value ?: return
        if (accountSecurityInProgress.value || authInProgress.value || passwordRecoveryInProgress.value || logoutInProgress.value || !sessionAuthenticated.value) return
        when (action) {
            AccountLifecycleAction.GENERATE_RECOVERY_CODES -> {
                val error = currentAccountPasswordError(currentPassword)
                if (error != null) { accountSecurityNotice.value = AppNotice(error, true); return }
            }
            AccountLifecycleAction.DELETE_ACCOUNT -> {
                val validation = validateAccountDeletion(currentPassword, confirmUsername, user.username, secondConfirmed, true)
                if (!validation.valid) { accountSecurityNotice.value = AppNotice(validation.firstError.orEmpty(), true); return }
            }
        }
        val operation = ++authAttemptRevision
        val expectedSessionRevision = transport.sessionRevision()
        accountSecurityInProgress.value = true
        accountSecurityNotice.value = null
        notice.value = null
        workScope.launch {
            try {
                when (action) {
                    AccountLifecycleAction.GENERATE_RECOVERY_CODES -> {
                        val codes = accountRepository.generateRecoveryCodes(currentPassword)
                        if (operation != authAttemptRevision || expectedSessionRevision != transport.sessionRevision()) return@launch
                        notice.value = AppNotice("恢复码已生成。请立即保存；新码已替换并使所有旧码失效。")
                        onSuccess(codes)
                    }
                    AccountLifecycleAction.DELETE_ACCOUNT -> {
                        val completedSessionRevision = accountRepository.deleteAccount(
                            currentPassword, confirmUsername, user.username, secondConfirmed,
                        )
                        if (operation != authAttemptRevision || completedSessionRevision != transport.sessionRevision()) return@launch
                        authAttemptRevision++
                        resetRecipeRequests()
                        authUser.value = null
                        authExpiresAt.value = null
                        preferences.clearAccount()
                        sessionAuthenticated.value = false
                        sessionError.value = null
                        privateRecipes.value = emptyList()
                        privateRecipesError.value = null
                        selectedPrivateId.value = null
                        notice.value = AppNotice("账号已注销。饮水、睡眠、运动、计划、短记、提醒及其他本机生活记录仍保存在此设备。")
                        onSuccess(null)
                    }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == authAttemptRevision) {
                    when (accountLifecycleFailureDisposition(error)) {
                        AccountLifecycleFailureDisposition.EXPIRE_SESSION -> expireSession()
                        AccountLifecycleFailureDisposition.KEEP_SESSION ->
                            accountSecurityNotice.value = AppNotice(error.message ?: "账号安全操作失败，请重试", true)
                    }
                }
            } finally {
                accountSecurityInProgress.value = false
            }
        }
    }

    fun logout() {
        if (logoutInProgress.value || accountSecurityInProgress.value) return
        logoutInProgress.value = true
        resetRecipeRequests()
        val operation = ++authAttemptRevision
        val returnPage = if (page.value in listOf(
                AppPage.SETTINGS,
                AppPage.SETTINGS_ACCOUNT,
                AppPage.SETTINGS_REMINDERS,
                AppPage.SETTINGS_HEALTH,
                AppPage.SETTINGS_BACKUP,
                AppPage.SETTINGS_DATA,
                AppPage.SETTINGS_PRIVACY,
                AppPage.SETTINGS_RULES,
            )) AppPage.SETTINGS else AppPage.TODAY
        workScope.launch {
            try {
                accountRepository.logout()
                notice.value = AppNotice("已退出登录，本机设置仍保留")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                notice.value = AppNotice(error.message ?: "退出登录失败", true)
            } finally {
                logoutInProgress.value = false
                if (operation == authAttemptRevision) {
                    authUser.value = null
                    authExpiresAt.value = null
                    preferences.clearAccount()
                    sessionAuthenticated.value = false
                    privateRecipes.value = emptyList()
                    selectedPrivateId.value = null
                    recipeEditor.value = null
                    clearEditorHistory()
                    page.value = returnPage
                }
            }
        }
    }

    fun saveServiceAddress(raw: String): Boolean {
        if (accountSecurityInProgress.value || passwordRecoveryInProgress.value) {
            notice.value = AppNotice("请等待账号安全操作完成后再修改服务地址", true)
            return false
        }
        val result = endpointStore.save(raw)
        if (result.isFailure) {
            notice.value = AppNotice(result.exceptionOrNull()?.message ?: "服务地址无效", true)
            return false
        }
        recipeEditor.value = null
        clearEditorHistory()
        selectedPrivateId.value = null
        actionRevision += 1
        authAttemptRevision += 1
        resetRecipeRequests()
        shoppingRevision += 1
        authInProgress.value = false
        sessionCheckInProgress.value = false
        privateRecipesLoading.value = false
        privateRecipesError.value = null
        shoppingLoading.value = false
        shoppingIngredientNotes.value = emptyList()
        shoppingPreviewNotes.value = emptyList()
        shoppingItems.value = emptyList()
        serviceAddress.value = result.getOrThrow()
        authUser.value = null
        authExpiresAt.value = null
        preferences.clearAccount()
        sessionAuthenticated.value = false
        privateRecipes.value = emptyList()
        notice.value = AppNotice("服务地址已保存，旧会话已清除")
        return true
    }

    fun changeGoal(kind: String, delta: Int) {
        updateGoals { current ->
            when (kind) {
                "water" -> current.copy(waterMl = (current.waterMl + delta).coerceIn(500, 5_000))
                "sleep" -> current.copy(sleepMinutes = (current.sleepMinutes + delta).coerceIn(240, 720))
                else -> current.copy(workoutMinutes = (current.workoutMinutes + delta).coerceIn(10, 120))
            }
        }
    }

    fun resetGoals() = updateGoals { DailyGoals() }

    private fun updateGoals(change: (DailyGoals) -> DailyGoals) {
        workScope.launch {
            healthAction(Unit) {
                val updated = change(goals.value)
                updated.validate()
                persistHealth(snapshot().copy(goals = updated))
                notice.value = AppNotice("每日目标已保存到本机")
            }
        }
    }

    private suspend fun <T> healthAction(onError: T, allowRecovery: Boolean = false, action: suspend () -> T): T {
        initialHealthLoad.join()
        return try {
            healthLock.withLock {
                check(allowRecovery || healthError.value == null) { healthError.value.orEmpty() }
                // Complete both the file swap and publication if the initiating screen closes.
                withContext(NonCancellable) { action() }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            notice.value = AppNotice(error.message ?: "健康记录保存失败，请检查本机存储", true)
            onError
        }
    }

    private suspend fun persistHealth(data: HealthData) {
        withContext(Dispatchers.IO) { healthStorage.write(data) }
        goals.value = data.goals
        life.value = data.life
        healthEntries.value = data.entries
        healthError.value = null
    }

    private suspend fun changeEntries(entries: List<HealthEntry>, message: String) {
        val previous = healthEntries.value
        persistHealth(snapshot().copy(entries = entries))
        undoEntries = previous
        canUndoHealth.value = true
        notice.value = AppNotice(message)
    }

    suspend fun saveHealth(entry: HealthEntry, confirmed: Boolean = false): HealthSaveResult =
        healthAction(HealthSaveResult.FAILED) {
            val next = updatedHealthEntries(healthEntries.value, entry, confirmed)
            if (next == null) HealthSaveResult.CONFIRM else {
                changeEntries(next, "已保存健康记录")
                HealthSaveResult.SAVED
            }
        }

    suspend fun deleteHealth(id: String): Boolean = healthAction(false) {
        val current = healthEntries.value
        val remaining = current.filterNot { it.id == id }
        require(remaining.size < current.size) { "该记录已删除" }
        changeEntries(remaining, "记录已删除")
        true
    }

    suspend fun undoHealth() {
        healthAction(Unit) {
            undoEntries?.let { previous ->
                persistHealth(snapshot().copy(entries = previous))
                undoEntries = null
                canUndoHealth.value = false
                notice.value = AppNotice("已撤销上一次记录修改")
            }
        }
    }

    suspend fun acceptTransfer(base: HealthData, merged: HealthData): Boolean = healthAction(false) {
        val live = snapshot()
        val persisted = withContext(Dispatchers.IO) { healthStorage.read() }
        require(migrationPreviewFresh(base, live, persisted)) { "本机资料在迁移预览后已变化，请刷新预览并重新确认" }
        persistHealth(merged)
        undoEntries = null
        canUndoHealth.value = false
        true
    }

    suspend fun refreshHealthForTransfer(): Boolean {
        initialHealthLoad.join()
        return try {
            healthLock.withLock {
                check(healthError.value == null) { healthError.value.orEmpty() }
                val data = withContext(Dispatchers.IO) { healthStorage.read() }
                goals.value = data.goals
                healthEntries.value = data.entries
                life.value = data.life
                healthError.value = null
                clearRecordUndo()
                notice.value = null
                true
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            notice.value = AppNotice(error.message ?: "无法刷新本机资料，请检查存储后重试", true)
            false
        }
    }

    suspend fun currentHealthSnapshot(): HealthData {
        initialHealthLoad.join()
        return healthLock.withLock {
            if (healthError.value != null) return@withLock snapshot()
            val persisted = withContext(Dispatchers.IO) { healthStorage.read() }
            check(persisted == snapshot()) { "本机资料已变化，请刷新预览后重新确认" }
            persisted
        }
    }

    suspend fun backupJson(): String {
        initialHealthLoad.join()
        return healthLock.withLock {
            check(healthError.value == null) { healthError.value.orEmpty() }
            val data = snapshot()
            withContext(Dispatchers.IO) { encodeMealMediaBackup(data, ReminderEngine.exportRules(getApplication()), mealPhotoStore) }
        }
    }

    suspend fun jsonOnlyBackup(): String {
        initialHealthLoad.join()
        return healthLock.withLock {
            check(healthError.value == null) { healthError.value.orEmpty() }
            withContext(Dispatchers.IO) { encodeBackup(snapshot(), ReminderEngine.exportRules(getApplication())) }
        }
    }

    private suspend fun compareBackup(backup: HealthBackup, name: String, modifiedAt: Long?, current: HealthData): BackupRestorePreview {
        initialHealthLoad.join()
        return healthLock.withLock {
            withContext(Dispatchers.IO) {
                val revision = healthStorage.revision()
                val data = if (healthError.value == null) healthStorage.read() else current
                if (healthError.value == null) check(data == current) { "本机资料在预览时已变化，请刷新本机资料后重新选择" }
                val (rules, summary) = ReminderEngine.restoreComparison(getApplication())
                BackupRestorePreview(backup, name, modifiedAt, data, revision, rules, summary)
            }
        }
    }

    private fun clearRecordUndo() {
        undoEntries = null
        canUndoHealth.value = false
        plannerUndo.value = null
    }

    fun inspectBackup(uri: android.net.Uri) {
        if (restoreBusy.value) return
        restoreBusy.value = true
        restorePreview.value = null
        workScope.launch {
            try {
                val context = getApplication<Application>()
                val (backup, metadata) = withContext(Dispatchers.IO) {
                    val raw = requireNotNull(context.contentResolver.openInputStream(uri)) { "无法读取所选文件" }
                        .use(::readHealthBackup)
                    decodeBackup(raw) to backupMetadata(context, uri)
                }
                if (page.value == AppPage.SETTINGS_BACKUP) {
                    val current = currentHealthSnapshot()
                    val preview = compareBackup(backup, metadata.first, metadata.second, current)
                    if (page.value == AppPage.SETTINGS_BACKUP) restorePreview.value = preview
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                notice.value = AppNotice("无法读取备份，请检查文件后重试。" + error.message.orEmpty(), true)
            } finally { restoreBusy.value = false }
        }
    }

    fun cancelRestore() {
        if (!restoreBusy.value) restorePreview.value = null
    }

    fun refreshRestore() {
        val old = restorePreview.value ?: return
        if (restoreBusy.value) return
        restoreBusy.value = true
        workScope.launch {
            try {
                val current = refreshCurrentHealthSnapshot()
                restorePreview.value = compareBackup(old.backup, old.fileName, old.modifiedAt, current)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                restorePreview.value = old.invalidate().copy(error = "无法读取当前资料，请稍后再刷新。")
            } finally { restoreBusy.value = false }
        }
    }

    private suspend fun refreshCurrentHealthSnapshot(): HealthData = healthAction(HealthData(goals.value, healthEntries.value, life.value)) {
        val data = withContext(Dispatchers.IO) { healthStorage.read() }
        goals.value = data.goals
        healthEntries.value = data.entries
        life.value = data.life
        healthError.value = null
        clearRecordUndo()
        data
    }

    fun confirmRestore(preview: BackupRestorePreview) {
        if (restoreBusy.value || restorePreview.value !== preview || !preview.acknowledged || preview.stale) return
        restoreBusy.value = true
        workScope.launch {
            try {
                val backup = preview.backup
                val saved = healthAction(false, allowRecovery = backup.entries != null) {
                    val live = snapshot()
                    val data = withContext(Dispatchers.IO) {
                        val result = preview.checkedData(live, healthStorage.revision())
                        var restoredData = result
                        ReminderEngine.restoreWithJournal(getApplication(), backup.reminderRules, preview.reminders) {
                            restoredData = restoreMealMedia(backup, result, mealPhotoStore) { restored -> healthStorage.write(restored) }
                        }
                        restoredData
                    }
                    shoppingRevision++
                    shoppingLoading.value = false
                    goals.value = data.goals
                    healthEntries.value = data.entries
                    life.value = data.life
                    healthError.value = null
                    clearRecordUndo()
                    val unavailablePhotos = unavailableBackupPhotoCount(backup)
                    notice.value = AppNotice(when {
                        unavailablePhotos > 0 -> "已恢复本机资料；有 ${unavailablePhotos} 张餐次附件不可用，可重新选择照片或重新导出含照片备份后重试"
                        backup.reminderRules != null -> "已恢复本机资料。请在设置中重新启用需要的提醒"
                        backup.entries == null -> "已恢复每日目标，保留本机健康记录"
                        else -> "已恢复备份中的本机资料"
                    })
                    true
                }
                restorePreview.value = when {
                    saved -> null
                    notice.value?.text == RESTORE_CONFLICT -> preview.invalidate()
                    else -> preview.copy(error = "恢复失败，已保留预览。请检查本机存储后重试。")
                }
            } finally { restoreBusy.value = false }
        }
    }

    private fun resetRecipeRequests() {
        recipeImportUrl.value = ""
        recipeListRevision++
        photoRevisions.clear()
        privateRecipesLoading.value = false
        recipeMutationInProgress.value = false
        recipeSaveInProgress.value = false
        recipeImportInProgress.value = false
        privateRecipesError.value = null
    }

    private fun expireSession() {
        val pendingImportUrl = recipeImportUrl.value
        resetRecipeRequests()
        recipeImportUrl.value = pendingImportUrl
        sessionAuthenticated.value = false
        privateRecipes.value = emptyList()
        privateRecipesError.value = "登录状态已过期，请重新登录"
        notice.value = AppNotice("登录状态已过期，请重新登录", true)
    }

    fun loadPrivateRecipes() {
        if (!sessionAuthenticated.value || recipeSaveInProgress.value || recipeMutationInProgress.value || recipeImportInProgress.value) return
        val expectedRevision = transport.sessionRevision()
        val operation = ++recipeListRevision
        privateRecipesLoading.value = true
        workScope.launch {
            try {
                val result = privateRecipesRepository.list()
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    privateRecipes.value = result
                    privateRecipesError.value = null
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && error is ApiException && error.statusCode == 401) {
                    expireSession()
                } else if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    privateRecipesError.value = when {
                        error is ApiException && error.statusCode >= 500 -> "服务暂时不可用（${error.statusCode}），稍后重试"
                        else -> error.message ?: "私有菜谱暂时无法读取"
                    }
                }
            } finally {
                if (operation == recipeListRevision) privateRecipesLoading.value = false
            }
        }
    }

    fun importRecipe(url: String) {
        if (recipeImportInProgress.value || recipeMutationInProgress.value || privateRecipesLoading.value || !sessionAuthenticated.value || privateRecipes.value.size >= 500) return
        val origin = page.value
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        notice.value = null
        recipeImportInProgress.value = true
        workScope.launch {
            try {
                val draft = importRepository.importDraft(url)
                if (page.value == origin && operation == recipeListRevision && expectedRevision == transport.sessionRevision()) editImportedDraft(draft)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    if (error is ApiException && error.statusCode == 401) {
                        expireSession()
                    } else {
                        notice.value = AppNotice("导入菜谱失败：${error.message ?: "请检查服务连接"}", true)
                    }
                }
            } finally {
                if (operation == recipeListRevision) recipeImportInProgress.value = false
            }
        }
    }

    fun editImportedDraft(draft: ImportedRecipeDraft) {
        val editor = RecipeEditorState(
            recipeId = null,
            name = draft.name,
            category = draft.category.orEmpty(),
            servings = draft.servings?.toString().orEmpty(),
            timeMinutes = draft.timeMinutes?.toString().orEmpty(),
            ingredients = draft.ingredients.map { it.toInput() }.ifEmpty { listOf(IngredientInput()) },
            steps = draft.steps,
            source = draft.source,
            difficulty = draft.difficulty,
            mealSlots = draft.mealSlots,
        )
        startEditor(editor)
    }

    fun newPrivateRecipe() {
        val editor = RecipeEditorState(null, "", "", "", "", listOf(IngredientInput()), emptyList(), null, null, emptyList())
        startEditor(editor)
    }

    fun editPrivateRecipe(recipe: PrivateRecipe) {
        val editor = RecipeEditorState(
            recipeId = recipe.id,
            name = recipe.name,
            category = recipe.category.orEmpty(),
            servings = recipe.servings?.toString().orEmpty(),
            timeMinutes = recipe.timeMinutes?.toString().orEmpty(),
            ingredients = recipe.ingredients.map { it.toInput() }.ifEmpty { listOf(IngredientInput()) },
            steps = recipe.steps,
            source = recipe.source,
            difficulty = recipe.difficulty,
            mealSlots = recipe.mealSlots,
        )
        startEditor(editor)
    }

    private fun startEditor(editor: RecipeEditorState) {
        if (!sessionAuthenticated.value || recipeMutationInProgress.value || logoutInProgress.value) return
        clearEditorHistory()
        reviewingImport.value = editor.imported
        editorOrigin = page.value
        editorOwner = recipeOwner(serviceAddress.value, authUser.value?.id)
        notice.value = null
        recipeEditor.value = editor
        recipeEditorOriginal.value = editor
        page.value = AppPage.RECIPE_EDITOR
    }

    private fun clearEditorHistory() {
        recipePhotoDraft.value = null
        preparingPhoto.value = false
        recipeEditorOriginal.value = null
        reviewedDraft = null
        reviewingImport.value = false
        photoRetry.value = false
    }

    fun editReviewedDraft() {
        if (recipeSaveInProgress.value || !reviewingImport.value) return
        reviewedDraft = recipeEditor.value
        reviewingImport.value = false
        notice.value = null
    }

    fun editorChanged(): Boolean {
        val snapshot = if (reviewingImport.value) recipeEditorOriginal.value else reviewedDraft ?: recipeEditorOriginal.value
        return recipeEditor.value != snapshot
    }

    fun discardEditorChanges() {
        val snapshot = reviewedDraft
        if (!reviewingImport.value && snapshot != null) {
            recipeEditor.value = snapshot
            reviewingImport.value = true
            notice.value = null
        } else closeRecipeEditor()
    }

    fun updateRecipeEditor(state: RecipeEditorState) {
        if (recipeSaveInProgress.value || recipeMutationInProgress.value) return
        if (reviewingImport.value || state.recipeId != recipeEditor.value?.recipeId) return
        notice.value = null
        photoRetry.value = photoRetry.value && state.photoChange != null && state.copy(photoChange = null) == recipeEditorOriginal.value
        recipeEditor.value = state
    }

    fun openRecipePhoto() {
        val editor = recipeEditor.value ?: return
        if (reviewingImport.value || recipeSaveInProgress.value || preparingPhoto.value || !sessionAuthenticated.value) return
        recipePhotoDraft.value = RecipePhotoDraft(editor)
        notice.value = null
        page.value = AppPage.RECIPE_PHOTO
    }

    fun stageRecipePhoto(change: RecipePhotoChange?, opened: RecipePhotoDraft) {
        val current = recipePhotoDraft.value ?: return
        if (current.editor !== opened.editor || !sessionAuthenticated.value || editorOwner != recipeOwner(serviceAddress.value, authUser.value?.id)) return
        recipePhotoDraft.value = current.copy(change = change)
        notice.value = null
    }

    fun closeRecipePhoto(apply: Boolean) {
        if (preparingPhoto.value || recipeSaveInProgress.value) return
        val photo = recipePhotoDraft.value ?: return
        val editor = recipeEditor.value ?: return
        if (apply) {
            if (!sessionAuthenticated.value || editorOwner != recipeOwner(serviceAddress.value, authUser.value?.id)) return
            val updated = runCatching { photo.applyTo(editor) }.getOrElse {
                notice.value = AppNotice(it.message ?: "请重新打开照片页", true)
                return
            }
            updateRecipeEditor(updated)
        }
        recipePhotoDraft.value = null
        notice.value = null
        page.value = AppPage.RECIPE_EDITOR
    }

    fun closeRecipeEditor() {
        if (notice.value?.isError == true) notice.value = null
        recipeEditor.value = null
        clearEditorHistory()
        page.value = editorOrigin
    }

    fun saveRecipeEditor() {
        if (recipePhotoDraft.value != null || preparingPhoto.value || recipeSaveInProgress.value || recipeMutationInProgress.value) return
        val editor = recipeEditor.value ?: return
        if (editorOwner != recipeOwner(serviceAddress.value, authUser.value?.id) || !sessionAuthenticated.value) return
        if (editor.imported && !reviewingImport.value) {
            reviewingImport.value = true
            notice.value = null
            return
        }
        privateRecipesLoading.value = false
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        recipeSaveInProgress.value = true
        notice.value = null
        workScope.launch {
            var savingPhoto = false
            fun checkSession() {
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) {
                    throw CancellationException("菜谱会话已更改")
                }
            }
            try {
                editor.save(
                    acknowledged = recipeEditorOriginal.value,
                    photoOnlyRetry = photoRetry.value,
                    saveText = { id, draft ->
                        val saved = if (id == null) privateRecipesRepository.create(draft)
                            else privateRecipesRepository.update(id, draft)
                        checkSession()
                        if (privateRecipes.value.none { it.id == saved.id }) privateRecipes.value = listOf(saved) + privateRecipes.value
                        else replacePrivateRecipe(saved)
                        selectedPrivateId.value = saved.id
                        if (saved.id in basketForUser().privatePicks) pick(saved.id, if (saved.canPurchase) 0 else -12, true)
                        saved.id
                    },
                    onTextSaved = { saved ->
                        recipeEditor.value = saved
                        recipeEditorOriginal.value = saved.copy(photoChange = null)
                        reviewingImport.value = false
                        reviewedDraft = null
                    },
                    savePhoto = { id, change ->
                        checkSession()
                        savingPhoto = true
                        photoRetry.value = true
                        selectedPrivateId.value = id
                        val updated = when (change) {
                            is RecipePhotoChange.Replace -> privateRecipesRepository.uploadPhoto(id, change.photo)
                            RecipePhotoChange.Remove -> privateRecipesRepository.deletePhoto(id)
                        }
                        checkSession()
                        if (privateRecipes.value.none { it.id == updated.id }) privateRecipes.value = listOf(updated) + privateRecipes.value
                        else replacePrivateRecipe(updated)
                    },
                )
                privateRecipesError.value = null
                if (editor.source != null) recipeImportUrl.value = ""
                notice.value = AppNotice("已保存 ${editor.name}")
                closeRecipeEditor()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && error is ApiException && error.statusCode == 401) {
                    expireSession()
                } else if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    val reason = error.message ?: "请检查服务连接"
                    notice.value = AppNotice(if (savingPhoto) "菜谱已保存，照片未更新。可单独重试照片。$reason" else "保存菜谱失败：$reason", true)
                }
            } finally {
                if (operation == recipeListRevision) recipeSaveInProgress.value = false
            }
        }
    }

    fun deleteRecipe(recipeId: String) {
        if (recipeMutationInProgress.value || recipeSaveInProgress.value) return
        recipeMutationInProgress.value = true
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                privateRecipesRepository.delete(recipeId)
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) return@launch
                privateRecipes.value = privateRecipes.value.filterNot { it.id == recipeId }
                if (recipeId in basketForUser().privatePicks) pick(recipeId, -12, true)
                if (selectedPrivateId.value == recipeId) selectedPrivateId.value = null
                if (recipeEditor.value?.recipeId == recipeId) closeRecipeEditor()
                privateRecipesError.value = null
                notice.value = AppNotice("菜谱已删除")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && error is ApiException && error.statusCode == 401) {
                    expireSession()
                } else if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("删除菜谱失败：${error.message ?: "请检查服务连接"}", true)
                }
            } finally {
                if (operation == recipeListRevision) recipeMutationInProgress.value = false
            }
        }
    }

    fun fetchPhoto(recipeId: String, onPhoto: (SanitizedPhoto) -> Unit) {
        val operation = (photoRevisions[recipeId] ?: 0L) + 1
        photoRevisions[recipeId] = operation
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                val photo = privateRecipesRepository.getPhoto(recipeId)
                if (photoRevisions[recipeId] == operation && expectedRevision == transport.sessionRevision()) onPhoto(photo)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (photoRevisions[recipeId] == operation && error is ApiException && error.statusCode == 401) {
                    expireSession()
                } else if (photoRevisions[recipeId] == operation && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("获取照片失败：${error.message ?: "请检查服务连接"}", true)
                }
            }
        }
    }

    fun discoverPrivatePhoto(recipeId: String) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                val photo = privateRecipesRepository.getPhoto(recipeId)
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    discoveredImage.value = photo
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                if (operation == recipeListRevision) discoveredImage.value = null
            }
        }
    }

    private fun createShoppingList(
        publicSelections: Map<String, Int>,
        privateSelections: Map<String, Int>,
        catalog: RecipeCatalog,
    ) {
        val operation = ++shoppingRevision
        val expectedRevision = transport.sessionRevision()
        val selectedPublicIds = publicSelections.keys + basketForUser().publicPicks.keys + (life.value.kitchen?.let { currentKitchen ->
            (latestResolvedCatalog ?: catalog).recipes.filter { it.name in currentKitchen.dishes }.map { it.id }.toSet()
        } ?: emptySet())
        val resolvedCatalog = (latestResolvedCatalog ?: catalog).withSelectedRecipes(selectedPublicIds)
        fun publish(rows: List<ShoppingListItem>, notes: List<ShoppingIngredientNote> = emptyList()) {
            updateLife { state ->
                val b = basketForUser()
                if (operation == shoppingRevision && expectedRevision == transport.sessionRevision() &&
                    b.publicPicks == publicSelections && b.privatePicks == privateSelections
                ) {
                    shoppingIngredientNotes.value = notes
                    state.copy(basket = b.regenerate(rows))
                } else state
            }
        }
        page.value = AppPage.SHOPPING
        shoppingError.value = null
        shoppingLoading.value = false
        if (privateSelections.isEmpty()) {
            runCatching {
                resolvedCatalog.shoppingList(publicSelections).map { ShoppingListItem(it.name, it.quantity, it.unit) } to
                    resolvedCatalog.ingredientNotes(publicSelections)
            }
                .onSuccess { (rows, notes) ->
                    shoppingItems.value = rows
                    shoppingPreviewNotes.value = notes
                    publish(rows, notes)
                }
                .onFailure { shoppingError.value = it.message ?: "无法计算公共菜谱清单" }
            return
        }
        if (authUser.value == null) {
            shoppingError.value = "请先登录，再生成含个人菜谱的清单"
            return
        }
        shoppingLoading.value = true
        workScope.launch {
            try {
                val publicRows = publicSelections.map { (id, servings) -> PublicRecipeSelection(id, servings) }
                val privateRows = privateSelections.map { (id, servings) -> PrivateRecipeSelection(id, servings) }
                val request = ShoppingListRequest(
                    selections = publicRows,
                    privateSelections = privateRows.takeIf { it.isNotEmpty() },
                )
                val response = shoppingRepository.create(request)
                if (operation == shoppingRevision && expectedRevision == transport.sessionRevision()) {
                    shoppingItems.value = response.items
                    shoppingPreviewNotes.value = response.ingredientNotes
                    publish(response.items, response.ingredientNotes)
                    shoppingError.value = null
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == shoppingRevision && expectedRevision == transport.sessionRevision()) {
                    shoppingPreviewNotes.value = resolvedCatalog.ingredientNotes(publicSelections)
                    shoppingError.value = "本次清单未生成。${error.message.orEmpty()}"
                }
            } finally {
                if (operation == shoppingRevision) shoppingLoading.value = false
            }
        }
    }

    private fun replacePrivateRecipe(recipe: PrivateRecipe) {
        privateRecipes.value = privateRecipes.value.map { if (it.id == recipe.id) recipe else it }
    }

    private fun runRequest(
        label: String,
        onFailure: (String) -> Unit,
        action: suspend () -> Unit,
    ) {
        val operation = ++actionRevision
        notice.value = null
        workScope.launch {
            try {
                action()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == actionRevision) onFailure("${label}失败：${error.message ?: "请检查服务连接"}")
            }
        }
    }

    override fun onCleared() {
        workScope.cancel()
    }
}
