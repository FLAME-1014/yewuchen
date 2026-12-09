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

internal enum class AppPage { STARTING, WELCOME, AUTH, AUTH_DONE, TODAY, RECIPES, SHOPPING, STATS, HEALTH_HISTORY, SETTINGS, SETTINGS_ACCOUNT, SETTINGS_REMINDERS, SETTINGS_HEALTH, SETTINGS_BACKUP, SETTINGS_DATA, SETTINGS_PRIVACY, SETTINGS_RULES, PRIVATE_RECIPES, RECIPE_EDITOR }

internal data class AppNotice(val text: String, val isError: Boolean = false)

internal data class RecipeEditorState(
    val recipeId: String?,
    val name: String,
    val category: String,
    val servings: String,
    val timeMinutes: String,
    val ingredients: String,
    val steps: String,
    val source: ImportedRecipeSource?,
    val difficulty: String?,
    val mealSlots: List<String>,
)

internal class MealsViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = AppPreferences(application)
    private val healthStorage = HealthStorage(application)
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
    val logoutInProgress = androidx.compose.runtime.mutableStateOf(false)
    val privateRecipesLoading = androidx.compose.runtime.mutableStateOf(false)
    val privateRecipesError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val privateRecipes = androidx.compose.runtime.mutableStateOf<List<PrivateRecipe>>(emptyList())
    val goals = androidx.compose.runtime.mutableStateOf(DailyGoals())
    val life = androidx.compose.runtime.mutableStateOf(LifeData())
    fun snapshot() = HealthData(goals.value, healthEntries.value, life.value)
    fun updateLife(change: (LifeData) -> LifeData) {
        workScope.launch { healthAction(Unit) { persistHealth(snapshot().copy(life = change(life.value))) } }
    }
    fun basketForUser(): Basket {
        val b = life.value.basket
        return if (b.privatePicks.isEmpty() || (authUser.value != null && b.owner == basketOwner())) b
            else Basket(publicPicks = b.publicPicks, dirty = true)
    }
    private fun basketOwner(): String = java.security.MessageDigest.getInstance("SHA-256").digest(
        (serviceAddress.value + "\u0000" + authUser.value?.username.orEmpty()).toByteArray(Charsets.UTF_8)
    ).joinToString("") { "%02x".format(it) }
    fun pick(id: String, delta: Int, privateRecipe: Boolean) {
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
    fun toggleGrocery(key: String) = updateLife { state ->
        val b = basketForUser()
        require(!b.dirty) { "份数已变，请先更新清单" }
        state.copy(basket = b.copy(rows = b.rows.map { if (it.key == key) it.copy(purchased = if (it.complete) "0" else it.quantity) else it }))
    }
    val healthEntries = androidx.compose.runtime.mutableStateOf(emptyList<HealthEntry>())
    val healthError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val canUndoHealth = androidx.compose.runtime.mutableStateOf(false)
    val serviceAddress = androidx.compose.runtime.mutableStateOf(endpointStore.read())
    val notice = androidx.compose.runtime.mutableStateOf<AppNotice?>(null)
    val shoppingItems = androidx.compose.runtime.mutableStateOf<List<ShoppingListItem>>(emptyList())
    val shoppingError = androidx.compose.runtime.mutableStateOf<String?>(null)
    val shoppingLoading = androidx.compose.runtime.mutableStateOf(false)
    val confirmedBackup = androidx.compose.runtime.mutableStateOf<HealthBackup?>(null)
    val recipeEditor = androidx.compose.runtime.mutableStateOf<RecipeEditorState?>(null)
    val discoveredImage = androidx.compose.runtime.mutableStateOf<SanitizedPhoto?>(null)

    val loadingHealth = androidx.compose.runtime.mutableStateOf(true)
    private val initialHealthLoad = workScope.launch {
        try {
            val data = withContext(Dispatchers.IO) { healthStorage.read() }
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
        notice.value = null
    }

    fun retrySavedSession() {
        if (sessionCheckInProgress.value) return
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

    fun authenticate(username: String, password: String, register: Boolean, inviteCode: String? = null) {
        val operation = ++authAttemptRevision
        authInProgress.value = true
        notice.value = null
        workScope.launch {
            try {
                val session = if (register) accountRepository.register(username, password, inviteCode?.trim()?.takeIf(String::isNotEmpty))
                    else accountRepository.login(username, password)
                if (operation != authAttemptRevision) return@launch
                authUser.value = session.user
                authExpiresAt.value = session.expiresAt
                preferences.saveAccount(session.user.username, session.expiresAt)
                sessionAuthenticated.value = true
                preferences.completeWelcome()
                page.value = AppPage.AUTH_DONE
                notice.value = AppNotice("已登录 ${session.user.username}")
                authInProgress.value = false
                loadPrivateRecipes()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == authAttemptRevision) {
                    notice.value = AppNotice(error.message ?: "连接服务失败", true)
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
                        authUser.value = null
                        authExpiresAt.value = null
                        preferences.clearAccount()
                        privateRecipes.value = emptyList()
                        if (page.value == AppPage.STARTING) {
                            page.value = if (preferences.hasCompletedWelcome()) AppPage.TODAY else AppPage.WELCOME
                        }
                        notice.value = AppNotice("登录状态已过期，请重新登录", true)
                    } else {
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

    fun logout() {
        if (logoutInProgress.value) return
        logoutInProgress.value = true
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
                    page.value = returnPage
                }
            }
        }
    }

    fun saveServiceAddress(raw: String): Boolean {
        val result = endpointStore.save(raw)
        if (result.isFailure) {
            notice.value = AppNotice(result.exceptionOrNull()?.message ?: "服务地址无效", true)
            return false
        }
        actionRevision += 1
        authAttemptRevision += 1
        recipeListRevision += 1
        shoppingRevision += 1
        authInProgress.value = false
        sessionCheckInProgress.value = false
        privateRecipesLoading.value = false
        privateRecipesError.value = null
        shoppingLoading.value = false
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
        require(snapshot() == base) { "预览后本机资料已变化，请重新核对后确认" }
        persistHealth(merged)
        undoEntries = null
        canUndoHealth.value = false
        true
    }

    suspend fun backupJson(): String {
        initialHealthLoad.join()
        return healthLock.withLock {
            check(healthError.value == null) { healthError.value.orEmpty() }
            val data = snapshot()
            withContext(Dispatchers.IO) { encodeBackup(data, ReminderEngine.exportRules(getApplication())) }
        }
    }

    suspend fun inspectBackup(raw: String): Boolean = try {
        confirmedBackup.value = withContext(Dispatchers.IO) { decodeBackup(raw) }
        true
    } catch (error: CancellationException) {
        throw error
    } catch (error: Exception) {
        confirmedBackup.value = null
        notice.value = AppNotice(error.message ?: "无法读取备份，现有资料已保留", true)
        false
    }

    fun cancelRestore() {
        confirmedBackup.value = null
    }

    fun confirmRestore(
        acknowledgedIrreversible: Boolean = false,
        previewSnapshot: HealthData? = null,
        reminderRulesSnapshot: String? = null,
    ) {
        if (!acknowledgedIrreversible || previewSnapshot == null || reminderRulesSnapshot == null) return
        val backup = confirmedBackup.value ?: return
        confirmedBackup.value = null
        workScope.launch {
            healthAction(Unit, allowRecovery = backup.entries != null) {
                check(snapshot() == previewSnapshot) { "预览后本机资料已变化，请重新选择备份并核对" }
                shoppingRevision++
                shoppingLoading.value = false
                val data = HealthData(backup.goals, backup.entries ?: healthEntries.value, backup.life ?: life.value)
                withContext(Dispatchers.IO) {
                    ReminderEngine.restoreWithJournal(getApplication(), backup.reminderRules, reminderRulesSnapshot) {
                        healthStorage.write(data)
                    }
                }
                goals.value = data.goals
                healthEntries.value = data.entries
                life.value = data.life
                healthError.value = null
                undoEntries = null
                canUndoHealth.value = false
                notice.value = AppNotice(when {
                    backup.reminderRules != null -> "已恢复本机资料。请在设置中重新启用需要的提醒"
                    backup.entries == null -> "已恢复每日目标，保留本机健康记录"
                    else -> "已恢复备份中的本机资料"
                })
            }
        }
    }

    fun loadPrivateRecipes() {
        if (authUser.value == null) return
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
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    privateRecipesError.value = error.message ?: "私有菜谱暂时无法读取"
                }
            } finally {
                if (operation == recipeListRevision) privateRecipesLoading.value = false
            }
        }
    }

    fun importRecipe(url: String) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        notice.value = null
        workScope.launch {
            try {
                val draft = importRepository.importDraft(url)
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) editImportedDraft(draft)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("导入菜谱失败：${error.message ?: "请检查服务连接"}", true)
                }
            }
        }
    }

    fun editImportedDraft(draft: ImportedRecipeDraft) {
        recipeEditor.value = RecipeEditorState(
            recipeId = null,
            name = draft.name,
            category = draft.category.orEmpty(),
            servings = draft.servings?.toString().orEmpty(),
            timeMinutes = draft.timeMinutes?.toString().orEmpty(),
            ingredients = draft.ingredients.joinToString("\n") { item ->
                val quantity = item.quantity?.stripTrailingZeros()?.toPlainString().orEmpty()
                listOf(item.name, quantity, item.unit.orEmpty(), if (item.pending) "待确认" else "").joinToString(" | ")
            },
            steps = draft.steps.joinToString("\n") { it.text },
            source = draft.source,
            difficulty = draft.difficulty,
            mealSlots = draft.mealSlots,
        )
        page.value = AppPage.RECIPE_EDITOR
    }

    fun newPrivateRecipe() {
        recipeEditor.value = RecipeEditorState(null, "", "", "", "", "", "", null, null, emptyList())
        page.value = AppPage.RECIPE_EDITOR
    }

    fun editPrivateRecipe(recipe: PrivateRecipe) {
        recipeEditor.value = RecipeEditorState(
            recipeId = recipe.id,
            name = recipe.name,
            category = recipe.category.orEmpty(),
            servings = recipe.servings?.toString().orEmpty(),
            timeMinutes = recipe.timeMinutes?.toString().orEmpty(),
            ingredients = recipe.ingredients.joinToString("\n") { item ->
                val quantity = item.quantity?.stripTrailingZeros()?.toPlainString().orEmpty()
                listOf(item.name, quantity, item.unit.orEmpty(), if (item.pending) "待确认" else "").joinToString(" | ")
            },
            steps = recipe.steps.joinToString("\n") { it.text },
            source = recipe.source,
            difficulty = recipe.difficulty,
            mealSlots = recipe.mealSlots,
        )
        page.value = AppPage.RECIPE_EDITOR
    }

    fun updateRecipeEditor(state: RecipeEditorState) {
        recipeEditor.value = state
    }

    fun closeRecipeEditor() {
        recipeEditor.value = null
        page.value = AppPage.RECIPES
    }

    fun saveRecipeEditor() {
        val editor = recipeEditor.value ?: return
        try {
            val parsedIngredients = editor.ingredients.lineSequence().map(String::trim).filter(String::isNotEmpty).map { line ->
                val fields = line.split('|').map(String::trim)
                require(fields.size in 1..4) { "食材请按“名称 | 用量 | 单位 | 待确认”逐行填写" }
                val name = fields[0]
                require(name.isNotBlank()) { "食材名称不能为空" }
                val quantity = fields.getOrNull(1)?.takeIf(String::isNotBlank)?.toBigDecimalOrNull()
                val unit = fields.getOrNull(2)?.takeIf(String::isNotBlank)
                val pending = fields.getOrNull(3)?.equals("待确认") == true || quantity == null
                ImportedIngredientDraft(line, name, if (pending) null else quantity, unit, pending, null)
            }.toList()
            val draft = RecipeDraftReview(
                ImportedRecipeDraft(
                    name = editor.name,
                    category = editor.category.takeIf(String::isNotBlank),
                    difficulty = editor.difficulty,
                    mealSlots = editor.mealSlots,
                    servings = editor.servings.toIntOrNull(),
                    servingsText = null,
                    timeMinutes = editor.timeMinutes.toIntOrNull(),
                    ingredients = parsedIngredients,
                    steps = editor.steps.lineSequence().map(String::trim).filter(String::isNotEmpty)
                        .map { ImportedStepDraft(it, null) }.toList(),
                    source = editor.source ?: ImportedRecipeSource("", null, null, null, null),
                    pendingFields = emptyList(),
                    notes = emptyList(),
                ),
            ).confirm(
                ConfirmedRecipeDraft(
                    name = editor.name.trim(),
                    category = editor.category.trim().takeIf(String::isNotEmpty),
                    difficulty = editor.difficulty,
                    mealSlots = editor.mealSlots,
                    servings = editor.servings.toIntOrNull(),
                    timeMinutes = editor.timeMinutes.toIntOrNull(),
                    ingredients = parsedIngredients,
                    steps = editor.steps.lineSequence().map(String::trim).filter(String::isNotEmpty)
                        .map { ImportedStepDraft(it, null) }.toList(),
                    source = editor.source,
                ),
            )
            saveRecipe(draft, editor.recipeId) {
                recipeEditor.value = null
                page.value = AppPage.RECIPES
            }
        } catch (error: Exception) {
            notice.value = AppNotice(error.message ?: "菜谱内容不完整", true)
        }
    }

    fun saveRecipe(draft: ConfirmedRecipeDraft, recipeId: String?, onSaved: () -> Unit = {}) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                val saved = if (recipeId == null) privateRecipesRepository.create(draft)
                    else privateRecipesRepository.update(recipeId, draft)
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) return@launch
                privateRecipes.value = privateRecipes.value.filterNot { it.id == saved.id } + saved
                privateRecipesError.value = null
                notice.value = AppNotice("已保存 ${saved.name}")
                onSaved()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("保存菜谱失败：${error.message ?: "请检查服务连接"}", true)
                }
            }
        }
    }

    fun deleteRecipe(recipeId: String) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                privateRecipesRepository.delete(recipeId)
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) return@launch
                privateRecipes.value = privateRecipes.value.filterNot { it.id == recipeId }
                privateRecipesError.value = null
                notice.value = AppNotice("菜谱已删除")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("删除菜谱失败：${error.message ?: "请检查服务连接"}", true)
                }
            }
        }
    }

    fun uploadPhoto(recipeId: String, photo: SanitizedPhoto) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                val updated = privateRecipesRepository.uploadPhoto(recipeId, photo)
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) return@launch
                replacePrivateRecipe(updated)
                notice.value = AppNotice("照片已上传")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("上传照片失败：${error.message ?: "请检查服务连接"}", true)
                }
            }
        }
    }

    fun removePhoto(recipeId: String) {
        val operation = ++recipeListRevision
        val expectedRevision = transport.sessionRevision()
        workScope.launch {
            try {
                val updated = privateRecipesRepository.deletePhoto(recipeId)
                if (operation != recipeListRevision || expectedRevision != transport.sessionRevision()) return@launch
                replacePrivateRecipe(updated)
                notice.value = AppNotice("照片已删除")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == recipeListRevision && expectedRevision == transport.sessionRevision()) {
                    notice.value = AppNotice("删除照片失败：${error.message ?: "请检查服务连接"}", true)
                }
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
                if (photoRevisions[recipeId] == operation && expectedRevision == transport.sessionRevision()) {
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

    fun createShoppingList(
        publicSelections: Map<String, Int>,
        privateSelections: Map<String, Int>,
        catalog: RecipeCatalog,
    ) {
        val operation = ++shoppingRevision
        val expectedRevision = transport.sessionRevision()
        fun publish(rows: List<ShoppingListItem>) = updateLife { state ->
            val b = basketForUser()
            if (operation == shoppingRevision && expectedRevision == transport.sessionRevision() && b.publicPicks == publicSelections && b.privatePicks == privateSelections)
                state.copy(basket = b.regenerate(rows)) else state
        }
        page.value = AppPage.SHOPPING
        shoppingError.value = null
        shoppingLoading.value = false
        if (privateSelections.isEmpty()) {
            runCatching { catalog.shoppingList(publicSelections).map { ShoppingListItem(it.name, it.quantity, it.unit) } }
                .onSuccess { rows -> shoppingItems.value = rows; publish(rows) }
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
                    publish(response.items)
                    shoppingError.value = null
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (operation == shoppingRevision && expectedRevision == transport.sessionRevision()) {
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
