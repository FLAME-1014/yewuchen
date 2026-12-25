package com.yirenshi.meals

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.produceState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import java.io.IOException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun MealsApp(viewModel: MealsViewModel) {
    val basket = viewModel.basketForUser()
    val publicSelections = basket.publicPicks
    val privateSelections = basket.privatePicks
    val boughtItems = basket.rows.filter { it.complete }.map { it.key }.toSet()
    var showingSettingsFromAuth by rememberSaveable { mutableStateOf(false) }
    var authOrigin by rememberSaveable { mutableStateOf(AppPage.TODAY) }
    var authDestination by rememberSaveable { mutableStateOf<AppPage?>(null) }
    var privateOrigin by rememberSaveable { mutableStateOf(AppPage.SETTINGS) }
    val backFromAuth: () -> Unit = {
        if (!viewModel.authInProgress.value) {
            viewModel.notice.value = null
            viewModel.sessionError.value = null
            viewModel.page.value = if (authOrigin in listOf(AppPage.RECIPE_EDITOR, AppPage.RECIPE_PHOTO) && viewModel.recipeEditor.value == null) AppPage.RECIPES else authOrigin
            authDestination = null
        }
    }
    val finishAuth: () -> Unit = {
        val destination = if (viewModel.sessionAuthenticated.value) authDestination ?: authOrigin else authOrigin
        authDestination = null
        if (destination in listOf(AppPage.WELCOME, AppPage.RECIPE_EDITOR, AppPage.RECIPE_PHOTO)) viewModel.enterAfterAuthentication()
        else viewModel.page.value = destination
    }
    val today by produceState(initialValue = HealthDates.today()) {
        while (true) {
            value = HealthDates.today()
            delay(30_000L)
        }
    }
    var historyDay by rememberSaveable { mutableStateOf(today) }
    var historyFrom by rememberSaveable { mutableStateOf(AppPage.TODAY) }
    val openHistory: (String) -> Unit = { day ->
        historyDay = day
        historyFrom = viewModel.page.value
        viewModel.page.value = AppPage.HEALTH_HISTORY
    }

    val context = LocalContext.current
    androidx.compose.runtime.LaunchedEffect(viewModel.pendingReminderKind.value, viewModel.page.value) {
        if (viewModel.pendingReminderKind.value != null && viewModel.page.value !in listOf(AppPage.STARTING, AppPage.HEALTH_HISTORY)) {
            openHistory(HealthDates.today())
        } else if (viewModel.pendingReminderKind.value != null) {
            historyDay = HealthDates.today()
        }
    }
    val bundledCatalog = remember(context) {
        try {
            loadRecipeCatalog(context.assets)
        } catch (_: IOException) {
            null
        } catch (_: org.json.JSONException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }
    val catalogRepository = remember(context) { CatalogRepository(context) }
    var catalog by remember(bundledCatalog) { mutableStateOf(bundledCatalog) }
    var catalogRefreshing by remember { mutableStateOf(false) }
    val catalogScope = androidx.compose.runtime.rememberCoroutineScope()
    val latestCatalog = androidx.compose.runtime.rememberUpdatedState(bundledCatalog)
    androidx.compose.runtime.LaunchedEffect(viewModel.serviceAddress.value, bundledCatalog) {
        val endpoint = viewModel.serviceAddress.value
        val fallback = viewModel.latestCatalogSnapshot() ?: bundledCatalog
        if (endpoint.isBlank() || fallback == null) {
            catalog = fallback?.offlineFallback()
            viewModel.applyResolvedCatalog(catalog, endpoint)
        } else {
            catalog = catalogRepository.load(endpoint, fallback)
            viewModel.applyResolvedCatalog(catalog, endpoint)
        }
    }
    val refreshCatalog: () -> Unit = {
        val endpoint = viewModel.serviceAddress.value
        if (!catalogRefreshing && endpoint.isNotBlank() && bundledCatalog != null) {
            catalogRefreshing = true
            catalogScope.launch {
                try {
                    catalog = catalogRepository.load(endpoint, latestCatalog.value ?: bundledCatalog!!)
                    viewModel.applyResolvedCatalog(catalog, endpoint)
                }
                finally { catalogRefreshing = false }
            }
        }
    }
    val todayListState = androidx.compose.foundation.lazy.rememberLazyListState()
    val shoppingListState = androidx.compose.foundation.lazy.rememberLazyListState()
    val recipeListState = androidx.compose.foundation.lazy.rememberLazyListState()
    val pageState = rememberSaveableStateHolder()
    val mainPageState = rememberSaveableStateHolder()
    val selectedPrivateRecipeId by viewModel.selectedPrivateId
    var selectedPublicRecipeId by rememberSaveable { mutableStateOf<String?>(null) }
    var recipeConfirm by rememberSaveable { mutableStateOf<String?>(null) }

    BackHandler(enabled = viewModel.page.value != AppPage.TODAY && viewModel.page.value != AppPage.WELCOME) {
        when (viewModel.page.value) {
            AppPage.AUTH -> backFromAuth()
            AppPage.STARTING -> viewModel.cancelSavedSessionCheck()
            AppPage.AUTH_DONE -> finishAuth()
            AppPage.RECIPE_DETAIL -> { selectedPublicRecipeId = null; viewModel.page.value = AppPage.RECIPES }
            AppPage.COOKING -> viewModel.page.value = AppPage.SHOPPING
            AppPage.COOKED -> viewModel.page.value = AppPage.TODAY
            AppPage.SETTINGS_PLANS -> viewModel.page.value = AppPage.SETTINGS
            AppPage.SETTINGS, AppPage.SETTINGS_ACCOUNT, AppPage.SETTINGS_REMINDERS, AppPage.SETTINGS_HEALTH, AppPage.SETTINGS_BACKUP,
            AppPage.SETTINGS_DATA, AppPage.SETTINGS_PRIVACY, AppPage.SETTINGS_RULES ->
                viewModel.page.value = if (showingSettingsFromAuth) {
                    showingSettingsFromAuth = false
                    AppPage.AUTH
                } else if (viewModel.page.value == AppPage.SETTINGS) {
                    AppPage.TODAY
                } else AppPage.SETTINGS
            AppPage.RECIPE_EDITOR -> {
                if (viewModel.recipeSaveInProgress.value || viewModel.recipeMutationInProgress.value || viewModel.preparingPhoto.value) return@BackHandler
                if (viewModel.editorChanged()) recipeConfirm = "leave" else viewModel.discardEditorChanges()
            }
            AppPage.RECIPE_PHOTO -> viewModel.closeRecipePhoto(false)
            AppPage.PRIVATE_RECIPES -> if (selectedPrivateRecipeId != null) viewModel.selectedPrivateId.value = null else viewModel.page.value = privateOrigin
            AppPage.RECIPES -> if (selectedPrivateRecipeId != null) viewModel.selectedPrivateId.value = null else viewModel.page.value = AppPage.TODAY
            AppPage.HEALTH_HISTORY -> viewModel.page.value = historyFrom
            else -> viewModel.page.value = AppPage.TODAY
        }
    }

    Column(Modifier.fillMaxSize()) {
    androidx.compose.foundation.layout.Box(Modifier.weight(1f).fillMaxWidth()) {
    when (viewModel.page.value) {
        AppPage.STARTING -> LoadingOrMessage(true, "正在检查登录状态…")
        AppPage.WELCOME -> WelcomeScreen(viewModel::enterApp) {
            authOrigin = AppPage.WELCOME
            viewModel.openAuth()
        }
        AppPage.AUTH -> AuthScreen(
            loading = viewModel.authInProgress.value || viewModel.passwordRecoveryInProgress.value,
            notice = viewModel.notice.value ?: viewModel.sessionError.value?.let { AppNotice(it, true) },
            serviceAddress = viewModel.serviceAddress.value,
            onAuthenticate = viewModel::authenticate,
            onBack = backFromAuth,
            onSkip = { if (authOrigin in listOf(AppPage.WELCOME, AppPage.TODAY)) viewModel.enterApp() else backFromAuth() },
            onDismissNotice = { viewModel.notice.value = null; viewModel.sessionError.value = null },
            onSettings = { showingSettingsFromAuth = true; viewModel.page.value = AppPage.SETTINGS_DATA },
            passwordRecoveryCompletedRevision = viewModel.passwordRecoveryCompletedRevision.intValue,
            onRecoverPassword = viewModel::recoverPassword,
        )
        AppPage.AUTH_DONE -> AuthDoneScreen(
            viewModel.authUser.value,
            viewModel.authExpiresAt.value,
            viewModel.sessionAuthenticated.value,
            viewModel.sessionCheckInProgress.value,
            viewModel::retrySavedSession,
            onContinue = finishAuth,
            onLogout = viewModel::logout,
            onSignIn = viewModel::openAuth,
            continueLabel = if (viewModel.sessionAuthenticated.value && authDestination == AppPage.PRIVATE_RECIPES) "进入我的菜谱" else if (authOrigin in listOf(AppPage.SETTINGS, AppPage.SETTINGS_ACCOUNT)) "返回设置" else if (authOrigin == AppPage.RECIPES) "返回食谱" else "进入今日",
            notice = viewModel.notice.value ?: viewModel.sessionError.value?.let { AppNotice(it, true) },
        )
        AppPage.HEALTH_HISTORY -> Column(Modifier.fillMaxSize()) {
            FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null }
            androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth().weight(1f)) {
                HealthHistory(viewModel, historyDay, { historyDay = it }, { viewModel.page.value = historyFrom })
            }
        }
        AppPage.RECIPE_EDITOR -> {
            val editor = viewModel.recipeEditor.value
            val sessionExpired = !viewModel.sessionAuthenticated.value
            if (sessionExpired && editor != null) {
                ContentCard {
                    Text("登录状态已失效", style = MaterialTheme.typography.titleMedium)
                    Text("重新登录原账号可继续编辑。切换账号或更换服务地址会清除草稿。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    PrimaryAction("重新登录", { authOrigin = AppPage.RECIPE_EDITOR; viewModel.openAuth() })
                }
            } else if (editor != null && viewModel.reviewingImport.value) {
                ImportReviewScreen(editor, viewModel, onCancel = {
                    if (viewModel.editorChanged()) recipeConfirm = "leave" else viewModel.discardEditorChanges()
                })
            } else if (editor != null) RecipeEditorScreen(
                editor, viewModel, viewModel::updateRecipeEditor, viewModel::saveRecipeEditor,
                viewModel.recipeSaveInProgress.value || viewModel.recipeMutationInProgress.value || viewModel.preparingPhoto.value,
                notice = viewModel.notice.value,
                onCancel = { if (viewModel.editorChanged()) recipeConfirm = "leave" else viewModel.discardEditorChanges() },
                onDelete = { recipeConfirm = "delete" },
            )
        }
        AppPage.RECIPE_PHOTO -> {
            val draft = viewModel.recipePhotoDraft.value
            if (!viewModel.sessionAuthenticated.value && viewModel.recipeEditor.value != null) {
                ContentCard {
                    Text("登录状态已失效", style = MaterialTheme.typography.titleMedium)
                    Text("照片选择与文字草稿已保留，重新登录原账号后可继续。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    PrimaryAction("重新登录", { authOrigin = AppPage.RECIPE_PHOTO; viewModel.openAuth() })
                    TextAction("返回编辑", { viewModel.closeRecipePhoto(false) })
                }
            } else if (draft != null) RecipePhotoScreen(draft, viewModel) { viewModel.closeRecipePhoto(false) }
        }
        AppPage.PRIVATE_RECIPES -> if (!viewModel.sessionAuthenticated.value) {
            LaunchedEffect(viewModel.page.value, viewModel.sessionAuthenticated.value) { if (viewModel.page.value == AppPage.PRIVATE_RECIPES) { authOrigin = privateOrigin; authDestination = AppPage.PRIVATE_RECIPES; viewModel.openAuth() } }
        } else Column(Modifier.fillMaxSize()) {
            FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null }
            // Include the configured service in the key: two services may issue
            // the same user/recipe IDs, but their list scroll and draft state are
            // independent.
            pageState.SaveableStateProvider("private-${recipeOwner(viewModel.serviceAddress.value, viewModel.authUser.value?.id) ?: "guest"}") {
                PrivateRecipeListScreen(
                    recipes = viewModel.privateRecipes.value,
                    loading = viewModel.privateRecipesLoading.value,
                    error = viewModel.privateRecipesError.value,
                    onRefresh = viewModel::loadPrivateRecipes,
                    onSignIn = { authOrigin = viewModel.page.value; viewModel.openAuth() },
                    onCreate = viewModel::newPrivateRecipe,
                    onImport = viewModel::importRecipe,
                    importInProgress = viewModel.recipeImportInProgress.value,
                    privateSelections = privateSelections,
                    viewModel = viewModel,
                    onOpen = { viewModel.selectedPrivateId.value = it },
                    onEdit = viewModel::editPrivateRecipe,
                    onAdd = { id, delta -> viewModel.pick(id, delta, true) },
                    onDelete = viewModel::deleteRecipe,
                    mutationInProgress = viewModel.recipeMutationInProgress.value,
                    onBack = { viewModel.page.value = privateOrigin },
                )
            }
        }
        AppPage.SETTINGS, AppPage.SETTINGS_ACCOUNT, AppPage.SETTINGS_REMINDERS, AppPage.SETTINGS_PLANS, AppPage.SETTINGS_HEALTH, AppPage.SETTINGS_BACKUP,
        AppPage.SETTINGS_DATA, AppPage.SETTINGS_PRIVACY, AppPage.SETTINGS_RULES -> SettingsScreen(
            viewModel = viewModel,
            onBack = {
                viewModel.page.value = if (showingSettingsFromAuth) {
                    showingSettingsFromAuth = false
                    AppPage.AUTH
                } else if (viewModel.page.value == AppPage.SETTINGS) {
                    AppPage.TODAY
                } else AppPage.SETTINGS
            },
            onSignIn = { showingSettingsFromAuth = false; authOrigin = viewModel.page.value; viewModel.openAuth() },
            onLogout = viewModel::logout,
            onOpenPage = { viewModel.page.value = it },
            onOpenRecipes = {
                privateOrigin = viewModel.page.value
                viewModel.selectedPrivateId.value = null
                if (viewModel.sessionAuthenticated.value) {
                    viewModel.page.value = AppPage.PRIVATE_RECIPES
                    viewModel.loadPrivateRecipes()
                } else {
                    authOrigin = viewModel.page.value
                    authDestination = AppPage.PRIVATE_RECIPES
                    viewModel.openAuth()
                }
            },
            onOpenShopping = { viewModel.page.value = AppPage.SHOPPING },
        )
        else -> mainPageState.SaveableStateProvider("main-page-${viewModel.page.value.name}") { MainNavigation(
            page = viewModel.page.value,
            todayListState = todayListState,
            shoppingListState = shoppingListState,
            recipeListState = recipeListState,
            catalog = catalog,
            privateRecipes = viewModel.privateRecipes.value,
            privateLoading = viewModel.privateRecipesLoading.value,
            privateError = viewModel.privateRecipesError.value,
            privateSelections = privateSelections,
            publicSelections = publicSelections,
            boughtItems = boughtItems,
            shoppingItems = basket.rows.map { ShoppingListItem(it.name, it.quantity.toBigDecimal(), it.unit) },
            shoppingIngredientNotes = viewModel.shoppingPreviewNotes.value,
            catalogRefreshing = catalogRefreshing,
            shoppingLoading = viewModel.shoppingLoading.value,
            shoppingError = viewModel.shoppingError.value,
            today = today,
            onHistory = openHistory,
            stats = {
                pageState.SaveableStateProvider("health-stats") {
                    HealthStats(viewModel, today, openHistory) { viewModel.page.value = AppPage.SETTINGS }
                }
            },
            notice = viewModel.notice.value,
            setPage = {
                if (it == AppPage.PRIVATE_RECIPES && !viewModel.sessionAuthenticated.value) {
                    privateOrigin = viewModel.page.value
                    authOrigin = viewModel.page.value
                    authDestination = AppPage.PRIVATE_RECIPES
                    viewModel.openAuth()
                } else if (it == AppPage.PRIVATE_RECIPES) {
                    privateOrigin = viewModel.page.value
                    viewModel.selectedPrivateId.value = null
                    viewModel.page.value = it
                    viewModel.loadPrivateRecipes()
                } else viewModel.page.value = it
            },
            onSettings = { showingSettingsFromAuth = false; viewModel.page.value = AppPage.SETTINGS },
            onRefreshPrivate = viewModel::loadPrivateRecipes,
            onAddPublic = { id, delta -> viewModel.pick(id, delta, false) },
            onAddPrivate = { id, delta -> viewModel.pick(id, delta, true) },
            onToggleBought = viewModel::toggleGrocery,
            onGenerateList = { viewModel.createShoppingList(publicSelections, privateSelections) },
            onSignIn = {
                authOrigin = viewModel.page.value
                viewModel.openAuth()
            },
            onImport = viewModel::importRecipe,
            onCreateRecipe = viewModel::newPrivateRecipe,
            onEditRecipe = viewModel::editPrivateRecipe,
            onDeleteRecipe = viewModel::deleteRecipe,
            selectedPrivateRecipeId = selectedPrivateRecipeId,
            onOpenPrivateRecipe = { viewModel.selectedPrivateId.value = it },
            onBackPrivateRecipe = { viewModel.selectedPrivateId.value = null },
            selectedPublicRecipeId = selectedPublicRecipeId,
            onOpenPublicRecipe = { id -> selectedPublicRecipeId = id; viewModel.page.value = AppPage.RECIPE_DETAIL },
            onBackPublicRecipe = { selectedPublicRecipeId = null; viewModel.page.value = AppPage.RECIPES },
            onDismissNotice = { viewModel.notice.value = null },
            viewModel = viewModel,
            onRefreshCatalog = refreshCatalog,
        ) }
    }
    }
    }

    when (recipeConfirm) {
        "leave" -> AlertDialog(
            onDismissRequest = { recipeConfirm = null },
            title = { Text("放弃这次修改？") },
            text = { Text(if (viewModel.photoRetry.value) "菜谱已保存，离开将放弃待处理的照片修改。" else "尚未保存的菜谱内容会丢失。") },
            confirmButton = { TextButton(onClick = { recipeConfirm = null; viewModel.discardEditorChanges() }) { Text("放弃修改") } },
            dismissButton = { TextButton(onClick = { recipeConfirm = null }) { Text("继续编辑") } },
        )
        "delete" -> AlertDialog(
            onDismissRequest = { recipeConfirm = null },
            title = { Text("删除这篇菜谱？") },
            text = { Text("删除后无法恢复，关联的照片也会一并删除。") },
            confirmButton = { TextButton(onClick = { recipeConfirm = null; viewModel.recipeEditor.value?.recipeId?.let(viewModel::deleteRecipe) }) { Text("删除菜谱") } },
            dismissButton = { TextButton(onClick = { recipeConfirm = null }) { Text("取消") } },
        )
        null -> Unit
    }

}

@Composable
private fun MainNavigation(
    page: AppPage,
    todayListState: androidx.compose.foundation.lazy.LazyListState,
    shoppingListState: androidx.compose.foundation.lazy.LazyListState,
    recipeListState: androidx.compose.foundation.lazy.LazyListState,
    catalog: RecipeCatalog?,
    privateRecipes: List<PrivateRecipe>,
    privateLoading: Boolean,
    privateError: String?,
    publicSelections: Map<String, Int>,
    privateSelections: Map<String, Int>,
    boughtItems: Set<String>,
    shoppingItems: List<ShoppingListItem>,
    shoppingIngredientNotes: List<ShoppingIngredientNote>,
    catalogRefreshing: Boolean,
    shoppingLoading: Boolean,
    shoppingError: String?,
    today: String,
    onHistory: (String) -> Unit,
    stats: @Composable () -> Unit,
    notice: AppNotice?,
    setPage: (AppPage) -> Unit,
    onSettings: () -> Unit,
    onRefreshPrivate: () -> Unit,
    onAddPublic: (String, Int) -> Unit,
    onAddPrivate: (String, Int) -> Unit,
    onToggleBought: (String) -> Unit,
    onGenerateList: () -> Unit,
    onSignIn: () -> Unit,
    onImport: (String) -> Unit,
    onCreateRecipe: () -> Unit,
    onEditRecipe: (PrivateRecipe) -> Unit,
    onDeleteRecipe: (String) -> Unit,
    onDismissNotice: () -> Unit,
    viewModel: MealsViewModel,
    onRefreshCatalog: () -> Unit,
    selectedPrivateRecipeId: String?,
    onOpenPrivateRecipe: (String?) -> Unit,
    onBackPrivateRecipe: () -> Unit,
    selectedPublicRecipeId: String?,
    onOpenPublicRecipe: (String) -> Unit,
    onBackPublicRecipe: () -> Unit,
) {
    val savedBasket = viewModel.basketForUser()
    val basket = if (catalog?.requiresShoppingReview(savedBasket) == true) savedBasket.copy(dirty = true) else savedBasket
    val kitchen = viewModel.life.value.kitchen
    val recipes = catalog?.let { (it.recipes + it.legacyRecipes).distinctBy { recipe -> recipe.id } }.orEmpty()
    val action = mealPrimaryAction(
        kitchenActive = kitchen != null,
        hasSelections = publicSelections.isNotEmpty() || privateSelections.isNotEmpty(),
        hasRows = shoppingItems.isNotEmpty(),
        basketDirty = basket.dirty,
        pendingItems = basket.rows.any { !it.complete },
        hasPrivateRecipes = privateSelections.isNotEmpty(),
        recipesAvailable = publicSelections.isNotEmpty() && publicSelections.keys.all { id -> recipes.any { it.id == id && it.steps.any(String::isNotBlank) } },
        scheduledDay = basket.scheduledDay,
        today = today,
    )
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.statusBars,
        bottomBar = {
            if (page !in setOf(AppPage.RECIPE_DETAIL, AppPage.COOKING, AppPage.COOKED)) {
            Column {
                if (page == AppPage.TODAY || page == AppPage.SHOPPING) {
                    MealActionBar(
                        page = page, action = action, pending = basket.rows.count { !it.complete },
                        scheduledDay = basket.scheduledDay,
                        kitchen = kitchen, loading = shoppingLoading,
                        saving = viewModel.cookingInProgress.value,
                        dataReady = !viewModel.loadingHealth.value && viewModel.healthError.value == null,
                        onPick = { setPage(AppPage.RECIPES) }, onGenerate = onGenerateList,
                        onShop = { setPage(AppPage.SHOPPING) }, onStart = { viewModel.startCooking(catalog) },
                        onResumeCooking = { setPage(AppPage.COOKING) },
                        onPrivate = { setPage(AppPage.PRIVATE_RECIPES) },
                    )
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                NavigationBar(containerColor = MaterialTheme.colorScheme.background, tonalElevation = 0.dp) {
                    listOf(AppPage.TODAY to "今日", AppPage.RECIPES to "食谱", AppPage.SHOPPING to "采购", AppPage.STATS to "统计")
                        .forEach { (target, label) ->
                            val selected = page == target || (target == AppPage.RECIPES && page == AppPage.PRIVATE_RECIPES)
                            NavigationBarItem(
                                selected = selected,
                                onClick = { setPage(target) },
                                icon = { NavigationGlyph(target, selected) },
                                label = { Text(label, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal) },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = MaterialTheme.colorScheme.secondary,
                                    selectedTextColor = MaterialTheme.colorScheme.secondary,
                                    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    indicatorColor = Color.Transparent,
                                ),
                            )
                        }
                }
            }
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
            FeedbackBanner(notice, onDismissNotice)
            when (page) {
                AppPage.RECIPES -> if (catalog == null) Text("随包菜谱暂时无法读取，请检查应用资源。") else RecipesScreen(
                    recipeListState, today,
                    catalog, privateRecipes, privateLoading, privateError, publicSelections, privateSelections,
                    onAddPublic, onAddPrivate, onRefreshPrivate, onSignIn, onImport, onCreateRecipe,
                    onEditRecipe, onDeleteRecipe, viewModel,
                    onSettings, catalogRefreshing, onRefreshCatalog,
                    selectedPrivateRecipeId, onOpenPrivateRecipe, onBackPrivateRecipe, setPage, onOpenPublicRecipe,
                )
                AppPage.RECIPE_DETAIL -> {
                    val recipe = recipes.firstOrNull { it.id == selectedPublicRecipeId }
                    if (recipe == null) TextAction("菜谱暂不可用，返回列表", onBackPublicRecipe)
                    else PublicRecipeDetailScreen(
                        recipe = recipe, selectedServings = publicSelections[recipe.id] ?: 0,
                        legacy = catalog?.legacyRecipes?.any { it.id == recipe.id } == true,
                        favorite = recipe.id in viewModel.life.value.favorites,
                        busy = viewModel.loadingHealth.value || viewModel.healthError.value != null || viewModel.shoppingLoading.value,
                        onBack = onBackPublicRecipe,
                        onToggleFavorite = { viewModel.updateLife { life -> life.copy(favorites = if (recipe.id in life.favorites) life.favorites - recipe.id else life.favorites + recipe.id) } },
                        onSetServings = { target -> viewModel.setPublicServings(recipe.id, target) },
                        onAdd = { servings ->
                            val current = publicSelections[recipe.id] ?: 0
                            if (current == 0) viewModel.setPublicServings(recipe.id, servings)
                        },
                        onRemove = { viewModel.setPublicServings(recipe.id, 0) },
                        onShopping = { setPage(AppPage.SHOPPING) },
                    )
                }
                AppPage.SHOPPING -> ShoppingScreen(
                    shoppingListState,
                    kitchen?.groceries?.map { ShoppingListItem(it.name, it.quantity.toBigDecimal(), it.unit) } ?: shoppingItems,
                    shoppingError, shoppingLoading, kitchen?.groceries?.filter { it.complete }?.map { it.key }?.toSet() ?: boughtItems,
                    if (kitchen == null) publicSelections else emptyMap(), if (kitchen == null) privateSelections else emptyMap(),
                    onToggleBought, onEditRecipes = { setPage(AppPage.RECIPES) }, onSettings = onSettings,
                    kitchen = { KitchenPanel(viewModel, catalog, showForwardAction = false) }, currentKitchen = kitchen, dirty = kitchen == null && basket.dirty,
                    readOnly = kitchen != null || viewModel.cookingInProgress.value || viewModel.loadingHealth.value || viewModel.healthError.value != null,
                    catalog = catalog, privateRecipes = privateRecipes, ingredientNotes = if (kitchen == null) shoppingIngredientNotes else emptyList(),
                    scheduledDay = basket.scheduledDay, onScheduleMeal = viewModel::scheduleMeal,
                    savedBasket = basket, today = today,
                )
                AppPage.COOKING -> CookingScreen(
                    kitchen = kitchen, catalog = catalog, busy = viewModel.cookingInProgress.value,
                    onPause = { setPage(AppPage.SHOPPING) }, onCheckGroceries = { setPage(AppPage.SHOPPING) },
                    onPrevious = viewModel::previousCookingStep,
                    onAdvance = viewModel::advanceCooking,
                )
                AppPage.COOKED -> {
                    val meal = viewModel.completedMealId.value?.let { id -> viewModel.life.value.meals.firstOrNull { it.id == id } }
                    MealCompletionScreen(meal, catalog, viewModel, onSaveReview = viewModel::saveMealReview) { viewModel.page.value = AppPage.TODAY }
                }
                AppPage.STATS -> stats()
                else -> TodayScreen(
                    todayListState,
                    catalog, basket, privateRecipes, kitchen,
                    today = today, mealRecords = { if (!viewModel.loadingHealth.value && viewModel.healthError.value == null) QuickMealsSection(viewModel, today) },
                    onSettings = onSettings, onRecipes = { setPage(AppPage.RECIPES) },
                    onShopping = { setPage(AppPage.SHOPPING) }, onHistory = { setPage(AppPage.STATS) },
                    onToggleBought = onToggleBought,
                    canToggle = !basket.dirty && !shoppingLoading && kitchen == null && !viewModel.cookingInProgress.value && !viewModel.loadingHealth.value && viewModel.healthError.value == null,
                    onScheduleMeal = viewModel::scheduleMeal,
                    dayState = { if (!viewModel.loadingHealth.value && viewModel.healthError.value == null) PlannerStateEditor(viewModel, today) },
                    health = {
                        Column(verticalArrangement = Arrangement.spacedBy(20.dp)) {
                            DayAgenda(viewModel, today, onHistory)
                            ReminderInbox(viewModel::openReminder)
                            HealthToday(viewModel, today, onHistory)
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun RecipesScreen(
    listState: androidx.compose.foundation.lazy.LazyListState,
    today: String,
    catalog: RecipeCatalog,
    privateRecipes: List<PrivateRecipe>,
    privateLoading: Boolean,
    privateError: String?,
    publicSelections: Map<String, Int>,
    privateSelections: Map<String, Int>,
    onAddPublic: (String, Int) -> Unit,
    onAddPrivate: (String, Int) -> Unit,
    onRefreshPrivate: () -> Unit,
    onSignIn: () -> Unit,
    onImport: (String) -> Unit,
    onCreateRecipe: () -> Unit,
    onEditRecipe: (PrivateRecipe) -> Unit,
    onDeleteRecipe: (String) -> Unit,
    viewModel: MealsViewModel,
    onSettings: () -> Unit,
    catalogRefreshing: Boolean,
    onRefreshCatalog: () -> Unit,
    selectedPrivateRecipeId: String?,
    onOpenPrivateRecipe: (String?) -> Unit,
    onBackPrivateRecipe: () -> Unit,
    setPage: (AppPage) -> Unit,
    onOpenPublicRecipe: (String) -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var importUrl by viewModel.recipeImportUrl
    var advancedFilters by rememberSaveable { mutableStateOf(false) }
    var pantryExpanded by rememberSaveable { mutableStateOf(false) }
    var difficulty by rememberSaveable { mutableStateOf("all") }
    var mealSlot by rememberSaveable { mutableStateOf("all") }
    var chosen by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    var limit by rememberSaveable { mutableStateOf("") }
    var favoritesOnly by rememberSaveable { mutableStateOf(false) }
    var confirmDeleteId by rememberSaveable { mutableStateOf<String?>(null) }
    var recommendationId by rememberSaveable { mutableStateOf<String?>(null) }
    var recommendationKey by rememberSaveable { mutableStateOf("") }
    var showRecommendation by rememberSaveable { mutableStateOf(false) }
    var showRecentCooked by rememberSaveable { mutableStateOf(false) }
    val selectedPrivateRecipe = privateRecipes.firstOrNull { it.id == selectedPrivateRecipeId }
    if (selectedPrivateRecipe != null) {
        PrivateRecipeDetailScreen(
            recipe = selectedPrivateRecipe,
            selectedServings = privateSelections[selectedPrivateRecipe.id] ?: 0,
            viewModel = viewModel,
            onBack = onBackPrivateRecipe,
            onEdit = { onEditRecipe(selectedPrivateRecipe) },
            onDelete = { confirmDeleteId = selectedPrivateRecipe.id },
            onAddPrivate = { id, delta -> onAddPrivate(id, delta) },
        )
        if (confirmDeleteId != null) AlertDialog(
            onDismissRequest = { confirmDeleteId = null },
            title = { Text("删除这篇菜谱？") },
            text = { Text("删除后无法恢复，关联照片也会一并删除。") },
            confirmButton = { TextButton(onClick = { confirmDeleteId?.let(onDeleteRecipe); confirmDeleteId = null; onBackPrivateRecipe() }) { Text("删除") } },
            dismissButton = { TextButton(onClick = { confirmDeleteId = null }) { Text("取消") } },
        )
        return
    }
    fun ingredients(recipe: Recipe) = (recipe.ingredients.map { it.name } + recipe.extraIngredientNames).distinct()
    fun missing(recipe: Recipe) = ingredients(recipe).filterNot(chosen::contains)
    val filtered = catalog.recipes.filter { recipe ->
        (query.isBlank() || recipe.name.contains(query.trim(), true) || ingredients(recipe).any { it.contains(query.trim(), true) }) &&
            (chosen.isEmpty() || ingredients(recipe).any { it in chosen }) && (limit.isEmpty() || recipe.minutes <= (limit.toIntOrNull() ?: 0)) &&
            (difficulty == "all" || recipe.difficulty == difficulty) &&
            (mealSlot == "all" || mealSlot in recipe.mealSlots) &&
            (!favoritesOnly || recipe.id in viewModel.life.value.favorites)
    }.sortedWith(compareBy<Recipe> { if (chosen.isEmpty()) 0 else missing(it).size }.thenBy { it.minutes }.thenBy { it.id })
    val showFeature = query.isBlank() && chosen.isEmpty() && limit.isBlank() && !favoritesOnly && difficulty == "all" && mealSlot == "all"
    val featured = catalog.recipes.firstOrNull { it.id == "shredded-cabbage" && it.imageAsset != null }
        ?: catalog.recipes.firstOrNull { it.imageAsset != null }
    val listRecipes = filtered.filterNot { showFeature && it.id == featured?.id }
    val recentCookedIds = recentlyCookedRecipeIds(viewModel.life.value.meals, catalog.recipes, today)
    val recentIdsKey = recentCookedIds.sorted().joinToString("|")
    val candidateIdsKey = filtered.joinToString("|") { it.id }
    val recommendationStateKey = "$today#$candidateIdsKey#$recentIdsKey"
    val recentCooked = recentCookedRecipes(viewModel.life.value.meals, catalog.recipes, today)
    LaunchedEffect(recommendationStateKey) {
        recommendationId = nextRecipeRecommendation(filtered, recentCookedIds)?.id
        recommendationKey = recommendationStateKey
    }
    val recommendation = if (recommendationKey == recommendationStateKey) {
        filtered.firstOrNull { it.id == recommendationId }
    } else null
    LazyColumn(
        Modifier.fillMaxSize(),
        state = listState,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        item {
            AppHeader("食谱", trailing = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextAction(if (catalogRefreshing) "更新中" else "更新目录", onRefreshCatalog, enabled = !catalogRefreshing)
                    TextAction("设置", onSettings)
                }
            })
            OutlinedTextField(
                query, { query = it }, Modifier.fillMaxWidth(),
                label = { Text("搜索菜名或食材") }, singleLine = true,
                shape = RoundedCornerShape(12.dp),
            )
        }
        if (!showFeature) item { SectionTitle("找到 ${filtered.size} 道") }
        if (publicSelections.isNotEmpty() || privateSelections.isNotEmpty()) item {
            MealDateAction(viewModel.basketForUser().scheduledDay, viewModel::scheduleMeal,
                enabled = viewModel.life.value.kitchen == null && !viewModel.loadingHealth.value && viewModel.healthError.value == null)
        }
        item {
            Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                androidx.compose.material3.FilterChip(showFeature, {
                    difficulty = "all"; mealSlot = "all"; limit = ""; favoritesOnly = false; chosen = arrayListOf()
                }, { Text("全部") })
                androidx.compose.material3.FilterChip(limit == "15", { limit = if (limit == "15") "" else "15" }, { Text("15 分钟内") })
                androidx.compose.material3.FilterChip(difficulty == "easy", { difficulty = if (difficulty == "easy") "all" else "easy" }, { Text("新手") })
                androidx.compose.material3.FilterChip(favoritesOnly, { favoritesOnly = !favoritesOnly }, { Text("收藏") })
            }
            Row(Modifier.fillMaxWidth()) {
                TextAction(if (pantryExpanded) "收起食材" else "手边食材找菜", { pantryExpanded = !pantryExpanded }, modifier = Modifier.weight(1f))
                TextAction(if (advancedFilters) "收起筛选" else "更多筛选", { advancedFilters = !advancedFilters }, modifier = Modifier.weight(1f))
            }
            if (pantryExpanded) IngredientFilters(catalog.ingredients, chosen, { chosen = ArrayList(if (it in chosen) chosen - it else chosen + it) }, limit, { limit = it }, favoritesOnly, { favoritesOnly = !favoritesOnly })
            if (advancedFilters) {
                Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("all" to "全部难度", "easy" to "简单", "medium" to "中等", "hard" to "进阶").forEach { (key, label) ->
                        androidx.compose.material3.FilterChip(difficulty == key, { difficulty = key }, { Text(label) })
                    }
                }
                Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("all" to "全部餐次", "breakfast" to "早餐", "lunch" to "午餐", "dinner" to "晚餐").forEach { (key, label) ->
                        androidx.compose.material3.FilterChip(mealSlot == key, { mealSlot = key }, { Text(label) })
                    }
                }
            }
        }
        if (filtered.isNotEmpty()) item(key = "recommendation-entry") {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                if (!showRecommendation || filtered.size > 1) {
                    TextAction(if (showRecommendation) "换一道" else "帮我选一道", {
                        if (!showRecommendation) {
                            recommendationId = nextRecipeRecommendation(filtered, recentCookedIds)?.id
                        } else {
                            recommendationId = nextRecipeRecommendation(filtered, recentCookedIds, recommendationId)?.id
                        }
                        recommendationKey = recommendationStateKey
                        showRecommendation = true
                    })
                }
            }
        }
        if (showRecommendation && recommendation != null) item(key = "recommendation-${recommendationStateKey}") {
            ContentCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RecipeCover(recommendation.id, recommendation.name, recommendation.imageAsset, Modifier.size(56.dp).clickable { onOpenPublicRecipe(recommendation.id) })
                    Column(Modifier.weight(1f).clickable { onOpenPublicRecipe(recommendation.id) }, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("这道试试", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
                        Text(recommendation.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text("${recommendation.minutes} 分钟 · ${recommendation.baseServings} 人份", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextAction("查看做法", { onOpenPublicRecipe(recommendation.id) })
                }
            }
        }
        if (recentCooked.isNotEmpty()) item(key = "recent-cooked") {
            ContentCard {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("最近做过", Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    TextAction(if (showRecentCooked) "收起" else "展开", { showRecentCooked = !showRecentCooked })
                }
                if (showRecentCooked) recentCooked.forEach { entry ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 40.dp).clickable { onOpenPublicRecipe(entry.recipe.id) }.padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(entry.recipe.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                        Text(entry.day.replace('-', '.'), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        if (showFeature && featured != null) item(key = "featured-${featured.id}") {
            Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 12.dp)) {
                RecipeCover(featured.id, featured.name, featured.imageAsset,
                    Modifier.fillMaxWidth().height(184.dp).clickable { onOpenPublicRecipe(featured.id) })
                Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).clickable { onOpenPublicRecipe(featured.id) }) {
                        Text(featured.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                        Text("${featured.category} · ${featured.minutes} 分钟 · 原方 ${featured.baseServings} 人份",
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if ((publicSelections[featured.id] ?: 0) > 0) TextAction("已选 · 详情", { onOpenPublicRecipe(featured.id) })
                    else SecondaryAction("看做法", { onOpenPublicRecipe(featured.id) })
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        item { SectionTitle(if (showFeature) "再看看这些" else "菜谱列表") }
        if (filtered.isEmpty()) item { Text("没有符合条件的菜谱，可以减少筛选条件。") }
        items(listRecipes, key = { "public-${it.id}" }) { recipe ->
            val count = publicSelections[recipe.id] ?: 0
            Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    RecipeCover(recipe.id, recipe.name, recipe.imageAsset, Modifier.size(72.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(recipe.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text("${recipe.minutes} 分钟 · ${recipe.baseServings} 人份", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                        if (chosen.isNotEmpty()) {
                            Text(
                                missing(recipe).takeIf { it.isNotEmpty() }?.joinToString("、", prefix = "还缺 ") ?: "手边食材已齐",
                                color = if (missing(recipe).isEmpty()) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant,
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                    if (count > 0) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            TextAction("＋", { onAddPublic(recipe.id, 1) })
                            Text("$count 份", style = MaterialTheme.typography.labelMedium)
                            TextAction("−", { onAddPublic(recipe.id, -1) })
                        }
                    } else {
                        SecondaryAction("加入", { onAddPublic(recipe.id, 1) })
                    }
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextAction("查看做法与食材", { onOpenPublicRecipe(recipe.id) }, modifier = Modifier.padding(start = 80.dp))
                    if (recipe.id in viewModel.life.value.favorites) Text("已收藏", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium)
                    Spacer(Modifier.weight(1f))
                    if (chosen.isNotEmpty()) Text("缺 ${missing(recipe).size} 种", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
        if (catalog.legacyRecipes.isNotEmpty()) item {
            SectionTitle("历史餐食")
            Text("下架菜谱保留在这里供历史回查与回购，不参与当前发现筛选。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
        items(catalog.legacyRecipes, key = { "legacy-${it.id}" }) { recipe ->
            val selected = publicSelections[recipe.id] ?: 0
            Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RecipeCover(recipe.id, recipe.name, recipe.imageAsset, Modifier.size(72.dp))
                    Column(Modifier.weight(1f)) {
                        Text(recipe.name, style = MaterialTheme.typography.titleMedium)
                        Text("历史菜谱 · 旧记录可回查", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                    if (selected > 0) {
                        TextAction("−", { onAddPublic(recipe.id, -1) })
                        Text("$selected 份")
                        TextAction("＋", { onAddPublic(recipe.id, 1) })
                    } else SecondaryAction("回购", { onAddPublic(recipe.id, 1) })
                }
                TextAction("查看旧菜谱详情", { onOpenPublicRecipe(recipe.id) }, modifier = Modifier.padding(start = 80.dp))
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
        item {
            SectionTitle("我的菜谱 · ${privateRecipes.size}/500")
            Text("账号私有保存；生活与健康记录仍留在本机。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            if (privateLoading) LoadingOrMessage(true, "正在读取个人菜谱…")
            else if (!privateError.isNullOrBlank()) ContentCard {
                val unauthorized = privateError.contains("401") || privateError.contains("过期") || privateError.contains("令牌")
                Text(if (unauthorized) "账号登录状态已过期" else "暂时无法读取个人菜谱", color = if (unauthorized) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
                Text("${privateError}。本机生活记录不受影响。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextAction("重试", onRefreshPrivate)
                if (unauthorized) TextAction("重新登录", onSignIn)
            }
            else if (privateRecipes.isEmpty()) ContentCard {
                Text(if (privateError == null) "还没有个人菜谱" else "个人菜谱暂不可用", style = MaterialTheme.typography.titleMedium)
                Text("登录后可导入公开链接，检查并保存到个人账号。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!viewModel.sessionAuthenticated.value) SecondaryAction("登录", onSignIn)
                    TextAction("刷新", onRefreshPrivate)
                }
            }
            if (privateRecipes.size >= 500) Text("每个账号最多保存 500 道菜谱。删除一篇后即可新增。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            if (viewModel.sessionAuthenticated.value) TextAction("打开我的菜谱", { setPage(AppPage.PRIVATE_RECIPES) }, modifier = Modifier.fillMaxWidth())
        }
        items(privateRecipes, key = { "private-${it.id}" }) { recipe ->
            val count = privateSelections[recipe.id] ?: 0
            val sharePhoto = rememberPrivateSharePhoto(recipe, viewModel)
            ContentCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (recipe.photo != null) PrivateRecipePhoto(sharePhoto.value, recipe.name, Modifier.size(76.dp))
                    Column(Modifier.weight(1f)) {
                        Text(recipe.name, style = MaterialTheme.typography.titleMedium)
                        Text(
                            if (!recipe.canPurchase) "份数或用量待确认，暂不可采购"
                            else "个人菜谱 · ${recipe.servings} 人份",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextAction("详情", { onOpenPrivateRecipe(recipe.id) })
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (count > 0) {
                        TextAction("−", { onAddPrivate(recipe.id, -1) })
                        Text("$count 份")
                        TextAction("＋", { onAddPrivate(recipe.id, 1) }, enabled = recipe.canPurchase && count < 12)
                    } else SecondaryAction("加入采购", { onAddPrivate(recipe.id, 1) }, enabled = recipe.canPurchase)
                    Spacer(Modifier.weight(1f))
                    TextAction("编辑", { onEditRecipe(recipe) })
                    ShareRecipeAction(recipe, sharePhoto.value)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextAction("管理照片", { onEditRecipe(recipe); viewModel.openRecipePhoto() })
                    TextAction("删除菜谱", { confirmDeleteId = recipe.id })
                }
            }
        }
        if (viewModel.sessionAuthenticated.value) item {
            SectionTitle("导入并保存")
            ContentCard {
                OutlinedTextField(
                    importUrl,
                    { importUrl = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("菜谱公开链接") },
                    placeholder = { Text("https://…") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    singleLine = true,
                )
                PrimaryAction(
                    if (viewModel.recipeImportInProgress.value) "正在读取…" else "读取可导入菜谱",
                    { onImport(importUrl.trim()) },
                    enabled = privateRecipes.size < 500 && !viewModel.recipeImportInProgress.value && (importUrl.startsWith("http://") || importUrl.startsWith("https://")),
                )
                Text("先核对解析草稿，再由你确认保存。未识别的用量会保留为待确认，不能加入采购。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SecondaryAction("新建个人菜谱", onCreateRecipe, enabled = privateRecipes.size < 500)
            }
        }
    }
    if (confirmDeleteId != null) AlertDialog(
        onDismissRequest = { confirmDeleteId = null },
        title = { Text("删除这篇菜谱？") },
        text = { Text("删除后无法恢复，关联照片也会一并删除。") },
        confirmButton = { TextButton(onClick = { confirmDeleteId?.let(onDeleteRecipe); confirmDeleteId = null }) { Text("删除") } },
        dismissButton = { TextButton(onClick = { confirmDeleteId = null }) { Text("取消") } },
    )
}

@Composable
private fun MealActionBar(
    page: AppPage,
    action: MealPrimaryAction,
    pending: Int,
    scheduledDay: String?,
    kitchen: Kitchen?,
    loading: Boolean,
    saving: Boolean,
    dataReady: Boolean,
    onPick: () -> Unit,
    onGenerate: () -> Unit,
    onShop: () -> Unit,
    onStart: () -> Unit,
    onResumeCooking: () -> Unit,
    onPrivate: () -> Unit,
) {
    val label = when (action) {
        MealPrimaryAction.PICK -> "去选菜"
        MealPrimaryAction.UPDATE_LIST -> if (loading) "正在更新清单…" else "更新采购清单"
        MealPrimaryAction.SHOP -> if (page == AppPage.SHOPPING) "买齐后开始做 · 还差 $pending 项" else "去采购 · $pending 项待买"
        MealPrimaryAction.START -> "食材已备齐，开始做"
        MealPrimaryAction.WAIT_SCHEDULED -> "$scheduledDay 开始做"
        MealPrimaryAction.RESUME -> if (saving) "正在保存进度…" else "继续烹饪 · 第 ${(kitchen?.step ?: 0) + 1} 步"
        MealPrimaryAction.VIEW_RECIPES -> "查看我的菜谱"
        MealPrimaryAction.UNAVAILABLE -> "查看本餐菜谱"
    }
    val enabled = when (action) {
        MealPrimaryAction.UPDATE_LIST -> dataReady && !loading && !saving
        MealPrimaryAction.RESUME -> dataReady && !saving
        MealPrimaryAction.START -> dataReady && !loading && !saving
        MealPrimaryAction.WAIT_SCHEDULED -> false
        MealPrimaryAction.SHOP -> page != AppPage.SHOPPING && !loading && !saving
        else -> !saving
    }
    Surface(color = MaterialTheme.colorScheme.background) {
        PrimaryAction(
            text = label,
            onClick = when (action) {
                MealPrimaryAction.PICK, MealPrimaryAction.UNAVAILABLE, MealPrimaryAction.WAIT_SCHEDULED -> onPick
                MealPrimaryAction.UPDATE_LIST -> onGenerate
                MealPrimaryAction.SHOP -> onShop
                MealPrimaryAction.START -> onStart
                MealPrimaryAction.RESUME -> onResumeCooking
                MealPrimaryAction.VIEW_RECIPES -> onPrivate
            },
            enabled = enabled,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun NavigationGlyph(page: AppPage, selected: Boolean) {
    val resource = when (page) {
        AppPage.TODAY -> if (selected) R.drawable.v41_tab_today_selected else R.drawable.v41_tab_today
        AppPage.RECIPES -> if (selected) R.drawable.v41_tab_recipes_selected else R.drawable.v41_tab_recipes
        AppPage.SHOPPING -> if (selected) R.drawable.v41_tab_shopping_selected else R.drawable.v41_tab_shopping
        else -> if (selected) R.drawable.v41_tab_stats_selected else R.drawable.v41_tab_stats
    }
    Icon(painterResource(resource), contentDescription = null, modifier = Modifier.size(24.dp))
}

@Composable
private fun ImportReviewScreen(state: RecipeEditorState, viewModel: MealsViewModel, onCancel: () -> Unit) {
    val saving = viewModel.recipeSaveInProgress.value
    val steps = state.steps.filter { it.text.isNotBlank() }
    val slots = remember(state.mealSlots) { recipeMealSlotsLabel(state.mealSlots) }
    val difficulty = remember(state.difficulty) { recipeDifficultyLabel(state.difficulty) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            AppHeader("核对导入草稿", "尚未保存。请核对来源、菜名、份数和用量。")
            Text(state.name.ifBlank { "菜名未填写" }, style = MaterialTheme.typography.headlineSmall)
            Text(listOfNotNull(state.category.ifBlank { null }, state.servings.ifBlank { null }?.let { "$it 人份" },
                state.timeMinutes.ifBlank { null }?.let { "$it 分钟" }).joinToString(" · ").ifBlank { "原方份数未填写" })
            Text("$slots · 难度$difficulty", color = MaterialTheme.colorScheme.onSurfaceVariant)
            state.source?.let { source ->
                Text(source.title ?: source.site ?: "来源", style = MaterialTheme.typography.titleSmall)
                Text(source.url, color = MaterialTheme.colorScheme.primary)
            }
            (state.photoChange as? RecipePhotoChange.Replace)?.let {
                PrivateRecipePhoto(it.photo, state.name, Modifier.fillMaxWidth().height(200.dp))
            }
        }
        item { SectionTitle("食材") }
        items(state.ingredients.size) { index ->
            val ingredient = state.ingredients[index]
            Text(if (ingredient.pending) "${ingredient.raw.ifBlank { ingredient.name }} · 待确认"
                else "${ingredient.name} · ${ingredient.quantity} ${ingredient.unit}")
        }
        if (state.servings.isBlank() || state.ingredients.any { it.pending || it.unit.isBlank() }) item {
            Text("缺少份数或用量的菜谱仍可保存，补齐后才能加入采购。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        item { SectionTitle("做法") }
        if (steps.isEmpty()) item { Text("做法还未填写。") }
        items(steps.size) { index ->
            val step = steps[index]
            step.section?.takeIf(String::isNotBlank)?.let { Text(it, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold) }
            Text("${index + 1}. ${step.text}")
        }
        item {
            viewModel.notice.value?.takeIf { it.isError }?.let { Text(it.text, color = MaterialTheme.colorScheme.error) }
            SecondaryAction("编辑并补充信息", viewModel::editReviewedDraft, Modifier.fillMaxWidth(), enabled = !saving)
            PrimaryAction(if (saving) "正在保存…" else "确认保存", viewModel::saveRecipeEditor, enabled = !saving)
            TextAction("修改网址", onCancel, enabled = !saving)
        }
    }
}

@Composable
private fun RecipeEditorScreen(
    state: RecipeEditorState,
    viewModel: MealsViewModel,
    onChange: (RecipeEditorState) -> Unit,
    onSave: () -> Unit,
    saving: Boolean,
    notice: AppNotice?,
    onCancel: () -> Unit,
    onDelete: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize().imePadding(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            AppHeader(if (state.recipeId == null) if (state.imported) "编辑导入草稿" else "新增菜谱" else "编辑菜谱", "保存前请检查名称、食材用量和步骤。")
            if (notice?.isError == true) ContentCard { Text(notice.text, color = MaterialTheme.colorScheme.error) }
            if (state.imported) {
                Text("导入内容仍是草稿；确认保存后才会加入账号私有菜谱。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("模糊用量不会被系统补猜，请逐项核对。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!state.source?.url.isNullOrBlank()) ContentCard {
                Text("来源", style = MaterialTheme.typography.titleSmall)
                Text(state.source?.title ?: state.source?.site ?: state.source?.url.orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                state.source?.url?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
            }
        }
        item { OutlinedTextField(state.name, { onChange(state.copy(name = it)) }, Modifier.fillMaxWidth(), label = { Text("菜名") }, singleLine = true) }
        item { OutlinedTextField(state.category, { onChange(state.copy(category = it)) }, Modifier.fillMaxWidth(), label = { Text("分类") }, singleLine = true) }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(state.servings, { onChange(state.copy(servings = it.filter(Char::isDigit).take(2))) }, Modifier.weight(1f), label = { Text("原方份数") }, placeholder = { Text("可留空，1–12") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                OutlinedTextField(state.timeMinutes, { onChange(state.copy(timeMinutes = it.filter(Char::isDigit).take(3))) }, Modifier.weight(1f), label = { Text("用时 / 分钟") }, placeholder = { Text("可留空") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("难度", style = MaterialTheme.typography.titleSmall)
                Row(Modifier.horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(null to "未填写", "easy" to "简单", "medium" to "适中", "hard" to "较难").forEach { (key, label) ->
                        androidx.compose.material3.FilterChip(
                            selected = state.difficulty == key,
                            onClick = { onChange(state.copy(difficulty = key)) },
                            label = { Text(label) },
                        )
                    }
                }
                Text("适合餐次", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 6.dp))
                Row(Modifier.horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("breakfast" to "早餐", "lunch" to "午餐", "dinner" to "晚餐").forEach { (key, label) ->
                        androidx.compose.material3.FilterChip(
                            selected = key in state.mealSlots,
                            onClick = { onChange(state.copy(mealSlots = if (key in state.mealSlots) state.mealSlots - key else state.mealSlots + key)) },
                            label = { Text(label) },
                        )
                    }
                }
            }
        }
        item { RecipePhotoEditor(state, viewModel, enabled = !saving) }
        if (state.ingredients.any { it.pending }) item {
            ContentCard {
                Text("有待确认的用量", style = MaterialTheme.typography.titleSmall)
                Text("这些配料会保留原文，生成采购清单前需要补全用量与单位。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        items(state.ingredients.size) { index ->
            val ingredient = state.ingredients[index]
            fun update(value: IngredientInput) = onChange(state.copy(ingredients = state.ingredients.toMutableList().apply { set(index, value) }))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("食材 ${index + 1}", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                TextAction("删除食材", { onChange(state.copy(ingredients = state.ingredients.filterIndexed { i, _ -> i != index })) }, enabled = state.ingredients.size > 1 && !saving)
            }
            OutlinedTextField(ingredient.name, { update(ingredient.copy(name = it)) }, Modifier.fillMaxWidth(), label = { Text("食材名称") }, singleLine = true)
            androidx.compose.material3.FilterChip(ingredient.pending, { update(ingredient.copy(pending = !ingredient.pending)) }, { Text("用量不确定，保留原文") })
            if (ingredient.pending) {
                OutlinedTextField(ingredient.raw, { update(ingredient.copy(raw = it)) }, Modifier.fillMaxWidth(), label = { Text("原文，例如盐少许") }, singleLine = true)
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(ingredient.quantity, { update(ingredient.copy(quantity = it)) }, Modifier.weight(1f), label = { Text("数量") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true)
                    OutlinedTextField(ingredient.unit, { update(ingredient.copy(unit = it)) }, Modifier.weight(1f), label = { Text("单位") }, singleLine = true)
                }
                if (ingredient.raw.isNotBlank()) Text("原文：${ingredient.raw}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item { TextAction("添加食材", { onChange(state.copy(ingredients = state.ingredients + IngredientInput())) }, enabled = !saving && state.ingredients.size < 60) }
        items(state.steps.size) { index ->
            val step = state.steps[index]
            OutlinedTextField(
                value = step.section.orEmpty(),
                onValueChange = { value -> onChange(state.copy(steps = state.steps.toMutableList().apply { set(index, step.copy(section = value.ifEmpty { null })) })) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("第 ${index + 1} 步小节名（可选）") },
                placeholder = { Text("例如：准备食材") },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(step.text, { value -> onChange(state.copy(steps = state.steps.toMutableList().apply { set(index, step.copy(text = value)) })) }, Modifier.fillMaxWidth(), label = { Text("步骤 ${index + 1}") })
            TextAction("删除步骤", { onChange(state.copy(steps = state.steps.filterIndexed { i, _ -> i != index })) }, enabled = !saving)
        }
        item { TextAction("添加步骤", { onChange(state.copy(steps = state.steps + ImportedStepDraft("", null))) }, enabled = !saving && state.steps.size < 60) }
        if (!state.source?.url.isNullOrBlank()) item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                SectionTitle("来源")
                Text(state.source?.title ?: state.source?.site ?: state.source?.url.orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                state.source?.url?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
            }
        }
        item { Text("标记“待确认”的食材保留原文，但不能加入采购清单。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (notice?.isError == true) item { Text(notice.text, color = MaterialTheme.colorScheme.error) }
        item {
            PrimaryAction(when {
                viewModel.preparingPhoto.value -> "处理照片中…"
                saving -> "正在保存…"
                state.imported -> "完成编辑，返回核对"
                viewModel.photoRetry.value -> "重试照片更新"
                else -> "保存菜谱"
            }, onSave, enabled = !saving)
        }
        if (state.recipeId != null) item { SecondaryAction("删除菜谱", onDelete, modifier = Modifier.fillMaxWidth(), enabled = !saving) }
        item { SecondaryAction("取消", onCancel, modifier = Modifier.fillMaxWidth(), enabled = !saving) }
    }
}

@Composable
private fun PrivateRecipeListScreen(
    recipes: List<PrivateRecipe>,
    loading: Boolean,
    error: String?,
    onRefresh: () -> Unit,
    onSignIn: () -> Unit,
    onCreate: () -> Unit,
    onImport: (String) -> Unit,
    importInProgress: Boolean,
    privateSelections: Map<String, Int>,
    viewModel: MealsViewModel,
    onOpen: (String?) -> Unit,
    onEdit: (PrivateRecipe) -> Unit,
    onAdd: (String, Int) -> Unit,
    onDelete: (String) -> Unit,
    mutationInProgress: Boolean,
    onBack: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var url by viewModel.recipeImportUrl
    var deleteId by rememberSaveable { mutableStateOf<String?>(null) }
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    val categories = recipes.mapNotNull { it.category?.takeIf(String::isNotBlank) }.distinct()
    val filtered = recipes.filter { (category == null || it.category == category) && it.name.contains(query.trim(), ignoreCase = true) }
    val selected = recipes.find { it.id == viewModel.selectedPrivateId.value }
    if (selected != null) {
        PrivateRecipeDetailScreen(selected, privateSelections[selected.id] ?: 0, viewModel,
            { onOpen(null) }, { onEdit(selected) }, { deleteId = selected.id }, onAdd)
    } else LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            AppHeader(
                "我的菜谱",
                "${recipes.size}/500 · 保存自己的做法，下次照着做。",
                trailing = { Row { TextAction("返回", onBack); TextAction("新增", onCreate, enabled = recipes.size < 500) } },
            )
            Text("账号菜谱与照片保存在服务端；生活和健康记录仍留在本机。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
        if (!error.isNullOrBlank()) item {
            ContentCard {
                val unauthorized = error.contains("401") || error.contains("登录") || error.contains("令牌") || error.contains("过期")
                Text(if (unauthorized) "登录状态已失效" else "暂时无法读取菜谱", style = MaterialTheme.typography.titleMedium)
                Text("$error。本机记录照常可用。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (unauthorized) PrimaryAction("重新登录", onSignIn)
                else PrimaryAction("重新读取", onRefresh)
            }
        }
        if (loading && recipes.isEmpty()) item { LoadingOrMessage(true, "正在读取你的菜谱…") }
        if (loading && recipes.isNotEmpty()) item { Text("正在更新列表…", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall) }
        if (!loading && error == null && recipes.isNotEmpty()) item {
            OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text("搜索菜名") }, singleLine = true)
            Row(Modifier.horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                androidx.compose.material3.FilterChip(category == null, { category = null }, { Text("全部") })
                categories.forEach { value -> androidx.compose.material3.FilterChip(category == value, { category = value }, { Text(value) }) }
            }
            Text("${filtered.size} 道 · 按创建时间排序", style = MaterialTheme.typography.bodySmall)
        }
        if (!loading && error == null && recipes.isEmpty()) item {
            Column(Modifier.fillMaxWidth().padding(vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("存下第一道拿手菜", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                Text("手动写下常做的菜，或从公开网页导入后核对保存。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                PrimaryAction("手动新增", onCreate, modifier = Modifier.fillMaxWidth(.72f))
            }
        }
        if (!loading && error == null && recipes.isNotEmpty() && filtered.isEmpty()) item {
            ContentCard { Text("没有找到这道菜"); TextAction("清除筛选", { query = ""; category = null }) }
        }
        items(filtered, key = { "owned-${it.id}" }) { recipe ->
            val photoState = rememberPrivateSharePhoto(recipe, viewModel)
            Column(Modifier.fillMaxWidth()) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 92.dp).padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (recipe.photo != null) PrivateRecipePhoto(photoState.value, recipe.name, Modifier.size(72.dp))
                    Column(Modifier.weight(1f)) {
                        Text(recipe.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text(listOfNotNull(recipe.category, recipe.servings?.let { "$it 人份" }, recipe.timeMinutes?.let { "$it 分钟" }).joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                        Text("${recipeMealSlotsLabel(recipe.mealSlots)} · 难度${recipeDifficultyLabel(recipe.difficulty)}", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                        if (recipe.ingredients.any { it.pending || it.quantity == null || it.unit.isNullOrBlank() }) Text("有待确认用量", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                    TextAction("详情", { onOpen(recipe.id) })
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    val amount = privateSelections[recipe.id] ?: 0
                    if (amount == 0) SecondaryAction(
                        "加入采购", { onAdd(recipe.id, 1) },
                        enabled = recipe.canPurchase,
                    ) else {
                        TextAction("−", { onAdd(recipe.id, -1) })
                        Text("$amount 份")
                        TextAction("＋", { onAdd(recipe.id, 1) }, enabled = recipe.canPurchase && amount < 12)
                    }
                    Spacer(Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                    TextAction("编辑", { onEdit(recipe) })
                    ShareRecipeAction(recipe, photoState.value)
                    TextAction(if (mutationInProgress) "处理中…" else "删除", { deleteId = recipe.id }, enabled = !mutationInProgress)
                }
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
        if (!loading && error == null) item {
            if (recipes.size >= 500) {
                ContentCard { Text("菜谱数量已达上限", style = MaterialTheme.typography.titleMedium); Text("每个账号最多保存 500 道。删除一篇后即可新增或导入。", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            ContentCard {
                Text("从公开网址导入", style = MaterialTheme.typography.titleMedium)
                Text("先读取可编辑草稿，核对来源、食材和步骤后才会保存。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(url, { url = it }, Modifier.fillMaxWidth(), label = { Text("公开菜谱网址") }, placeholder = { Text("https://…") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), singleLine = true)
                PrimaryAction(
                    if (importInProgress) "正在读取…" else "获取草稿",
                    { onImport(url.trim()) },
                    enabled = recipes.size < 500 && !importInProgress && (url.startsWith("https://") || url.startsWith("http://")),
                )
                SecondaryAction("手动新增", onCreate, enabled = recipes.size < 500)
            }
        }
    }
    if (deleteId != null) AlertDialog(
        onDismissRequest = { deleteId = null },
        title = { Text("删除这篇菜谱？") },
        text = { Text("菜谱和关联照片会从当前账号移除，已经记录的本机生活资料不受影响。") },
        confirmButton = { TextButton(onClick = { deleteId?.let(onDelete); deleteId = null }, enabled = !mutationInProgress) { Text("确认删除") } },
        dismissButton = { TextButton(onClick = { deleteId = null }) { Text("取消") } },
    )
}

@Composable
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
private fun PrivateRecipeDetailScreen(
    recipe: PrivateRecipe,
    selectedServings: Int,
    viewModel: MealsViewModel,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onAddPrivate: (String, Int) -> Unit,
) {
    val sharePhoto = rememberPrivateSharePhoto(recipe, viewModel)
    val uriHandler = LocalUriHandler.current
    var deleteRequested by rememberSaveable(recipe.id) { mutableStateOf(false) }
    val metadata = listOfNotNull(
        recipe.category,
        recipe.servings?.let { "原方 $it 人份" } ?: "原方份数未填写",
        recipe.timeMinutes?.let { "约 $it 分钟" },
    ).joinToString(" · ")
    androidx.compose.material3.Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            Column(
                Modifier.fillMaxWidth().imePadding().padding(horizontal = 20.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                // Secondary level: purchase and share stay available but never compete with the
                // approved primary action. The G detail view has no primary purchase action.
                if (selectedServings > 0) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        TextAction("−", { onAddPrivate(recipe.id, -1) }, modifier = Modifier.weight(1f))
                        Text("本餐 $selectedServings 人份", modifier = Modifier.weight(1.4f), style = MaterialTheme.typography.bodyMedium)
                        TextAction("＋", { onAddPrivate(recipe.id, 1) }, modifier = Modifier.weight(1f), enabled = recipe.canPurchase && selectedServings < 12)
                        ShareRecipeAction(recipe, sharePhoto.value)
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryAction(
                            RecipeDetailAction.PURCHASE.label,
                            { onAddPrivate(recipe.id, 1) },
                            Modifier.weight(1f),
                            enabled = recipe.canPurchase,
                        )
                        ShareRecipeAction(recipe, sharePhoto.value)
                    }
                }
                // Approved G detail footer: 删除 secondary, then 编辑菜谱 as the single primary action.
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    SecondaryAction(RecipeDetailAction.DELETE.label, { deleteRequested = true })
                    PrimaryAction(
                        RecipeDetailAction.EDIT.label,
                        onEdit,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                TextAction("返回", onBack)
                Text(recipe.name, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                Text(metadata, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("${recipeMealSlotsLabel(recipe.mealSlots)} · 难度${recipeDifficultyLabel(recipe.difficulty)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (recipe.photo != null) PrivateRecipePhoto(sharePhoto.value, recipe.name, Modifier.fillMaxWidth().heightIn(min = 160.dp, max = 240.dp))
                else ContentCard { Text("还没有菜谱照片", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                TextAction("管理照片", { onEdit(); viewModel.openRecipePhoto() })
            }
            item { SectionTitle("食材 · ${recipe.ingredients.size} 项") }
            items(recipe.ingredients.size) { index ->
                val ingredient = recipe.ingredients[index]
                QuietRow(minimumHeight = 48.dp) {
                    Text(ingredient.name, Modifier.weight(1f))
                    Text(
                        if (ingredient.pending || ingredient.quantity == null || ingredient.unit.isNullOrBlank()) "${ingredient.raw.ifBlank { "用量待确认" }} · 待确认"
                        else {
                            val baseServings = recipe.servings?.takeIf { selectedServings > 0 }
                            val quantity = baseServings?.let {
                                scaledIngredientQuantity(ingredient.quantity, it, selectedServings)
                            } ?: ingredient.quantity
                            "${quantity.stripTrailingZeros().toPlainString()} ${ingredient.unit}"
                        },
                        color = if (ingredient.pending || ingredient.quantity == null || ingredient.unit.isNullOrBlank()) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    )
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            item { SectionTitle("做法") }
            if (recipe.steps.isEmpty()) item { Text("做法还未填写。", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(recipe.steps.size) { index ->
                val step = recipe.steps[index]
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                    Text("${index + 1}", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleSmall, modifier = Modifier.width(28.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        step.section?.trim()?.takeIf(String::isNotBlank)?.let { Text(it, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold) }
                        Text(step.text, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
            if (recipe.source != null) item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SectionTitle("来源")
                    Text(recipe.source.title ?: recipe.source.site ?: "查看原文", style = MaterialTheme.typography.bodyMedium)
                    TextButton(onClick = { runCatching { uriHandler.openUri(recipe.source.url) } }) { Text("查看原文") }
                }
            } else item { Text("自己整理的做法", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall) }
            if (!recipe.canPurchase) item {
                ContentCard {
                    Text("暂不能加入采购", style = MaterialTheme.typography.titleSmall)
                    Text("补齐基准份数及所有配料的确定用量和单位后，即可按份数生成清单。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    if (deleteRequested) AlertDialog(
        onDismissRequest = { deleteRequested = false },
        title = { Text("删除这篇菜谱？") },
        text = { Text("菜谱和关联照片会从当前账号移除，已经记录的本机生活资料不受影响。") },
        confirmButton = { TextButton(onClick = { deleteRequested = false; onDelete() }) { Text("确认删除") } },
        dismissButton = { TextButton(onClick = { deleteRequested = false }) { Text("取消") } },
    )
}

private fun blankRecipeDraft() = ImportedRecipeDraft(
    name = "",
    category = null,
    difficulty = null,
    mealSlots = emptyList(),
    servings = null,
    servingsText = null,
    timeMinutes = null,
    ingredients = listOf(ImportedIngredientDraft("", "", null, null, true, null)),
    steps = emptyList(),
    source = ImportedRecipeSource("", null, null, null, null),
    pendingFields = emptyList(),
    notes = emptyList(),
)

private fun decodeServingsMap(encoded: String): Map<String, Int> = encoded.split(';').mapNotNull { row ->
    val split = row.lastIndexOf('=')
    if (split <= 0) null else row.substring(0, split).takeIf(String::isNotBlank)?.let { id ->
        row.substring(split + 1).toIntOrNull()?.takeIf { it > 0 }?.let { id to it }
    }
}.toMap()

private fun updateServingsMap(current: Map<String, Int>, id: String, delta: Int): String {
    val updated = current.toMutableMap()
    val quantity = (updated[id] ?: 0) + delta
    if (quantity <= 0) updated.remove(id) else updated[id] = quantity.coerceAtMost(12)
    return updated.entries.joinToString(";") { "${it.key}=${it.value}" }
}
