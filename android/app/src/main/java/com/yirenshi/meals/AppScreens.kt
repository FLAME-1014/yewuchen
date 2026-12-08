package com.yirenshi.meals

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.io.IOException

@Composable
internal fun MealsApp(viewModel: MealsViewModel) {
    var publicSelectionsEncoded by rememberSaveable { mutableStateOf("") }
    var privateSelectionsEncoded by rememberSaveable { mutableStateOf("") }
    var boughtEncoded by rememberSaveable { mutableStateOf("") }
    val publicSelections = remember(publicSelectionsEncoded) { decodeServingsMap(publicSelectionsEncoded) }
    val privateSelections = remember(privateSelectionsEncoded) { decodeServingsMap(privateSelectionsEncoded) }
    val boughtItems = remember(boughtEncoded) { boughtEncoded.split('|').filter(String::isNotBlank).toSet() }
    var selectedPrivateRecipeId by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingLogout by rememberSaveable { mutableStateOf(false) }
    var showingSettingsFromAuth by rememberSaveable { mutableStateOf(false) }

    val context = LocalContext.current
    val catalog = remember(context) {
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
    val todayListState = androidx.compose.foundation.lazy.rememberLazyListState()
    val shoppingListState = androidx.compose.foundation.lazy.rememberLazyListState()
    val recipeListState = androidx.compose.foundation.lazy.rememberLazyListState()

    BackHandler(enabled = viewModel.page.value != AppPage.TODAY && viewModel.page.value != AppPage.WELCOME) {
        when (viewModel.page.value) {
            AppPage.AUTH -> viewModel.enterApp()
            AppPage.STARTING -> viewModel.cancelSavedSessionCheck()
            AppPage.AUTH_DONE -> viewModel.enterAfterAuthentication()
            AppPage.SETTINGS -> viewModel.page.value = if (showingSettingsFromAuth) AppPage.AUTH else AppPage.TODAY
            AppPage.RECIPE_EDITOR -> viewModel.closeRecipeEditor()
            else -> viewModel.page.value = AppPage.TODAY
        }
    }

    when (viewModel.page.value) {
        AppPage.STARTING -> LoadingOrMessage(true, "正在检查登录状态…")
        AppPage.WELCOME -> WelcomeScreen(viewModel::enterApp, viewModel::openAuth)
        AppPage.AUTH -> AuthScreen(
            loading = viewModel.authInProgress.value,
            notice = viewModel.notice.value,
            serviceAddress = viewModel.serviceAddress.value,
            onAuthenticate = viewModel::authenticate,
            onSkip = { viewModel.enterApp(); showingSettingsFromAuth = false },
            onDismissNotice = { viewModel.notice.value = null },
            onSettings = { showingSettingsFromAuth = true; viewModel.page.value = AppPage.SETTINGS },
        )
        AppPage.AUTH_DONE -> AuthDoneScreen(
            viewModel.authUser.value,
            viewModel.authExpiresAt.value,
            viewModel.sessionAuthenticated.value,
            viewModel.sessionCheckInProgress.value,
            viewModel::retrySavedSession,
            viewModel::enterAfterAuthentication,
            viewModel::logout,
        )
        AppPage.RECIPE_EDITOR -> {
            val editor = viewModel.recipeEditor.value
            if (editor != null) RecipeEditorScreen(editor, viewModel::updateRecipeEditor, viewModel::saveRecipeEditor, viewModel::closeRecipeEditor)
        }
        AppPage.SETTINGS -> SettingsScreen(
            viewModel = viewModel,
            onBack = { viewModel.page.value = if (showingSettingsFromAuth) AppPage.AUTH else AppPage.TODAY },
            onSignIn = { showingSettingsFromAuth = true; viewModel.openAuth() },
            onLogout = { pendingLogout = true },
        )
        else -> {
            if (catalog == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("随包菜谱暂时无法读取，请检查应用资源。", color = MaterialTheme.colorScheme.error)
                }
            } else {
                MainNavigation(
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
                    shoppingItems = viewModel.shoppingItems.value,
                    shoppingLoading = viewModel.shoppingLoading.value,
                    shoppingError = viewModel.shoppingError.value,
                    goals = viewModel.goals.value,
                    notice = viewModel.notice.value,
                    setPage = { viewModel.page.value = it },
                    onSettings = { showingSettingsFromAuth = false; viewModel.page.value = AppPage.SETTINGS },
                    onRefreshPrivate = viewModel::loadPrivateRecipes,
                    onAddPublic = { id, delta ->
                        publicSelectionsEncoded = updateServingsMap(publicSelections, id, delta)
                        boughtEncoded = ""
                    },
                    onAddPrivate = { id, delta ->
                        privateSelectionsEncoded = updateServingsMap(privateSelections, id, delta)
                        boughtEncoded = ""
                    },
                    onToggleBought = { item ->
                        val changed = boughtItems.toMutableSet().apply { if (!add(item)) remove(item) }
                        boughtEncoded = changed.joinToString("|")
                    },
                    onGenerateList = { viewModel.createShoppingList(publicSelections, privateSelections, catalog) },
                    onSignIn = viewModel::openAuth,
                    onImport = viewModel::importRecipe,
                    onCreateRecipe = viewModel::newPrivateRecipe,
                    onEditRecipe = viewModel::editPrivateRecipe,
                    onDeleteRecipe = viewModel::deleteRecipe,
                    onDismissNotice = { viewModel.notice.value = null },
                    viewModel = viewModel,
                    selectedPrivateRecipeId = selectedPrivateRecipeId,
                    onSelectPrivateRecipe = { selectedPrivateRecipeId = it },
                )
            }
        }
    }

    if (pendingLogout) ConfirmDialog(
        title = "退出登录",
        message = "退出只清除账号会话。每日目标仍保存在本机，私有菜谱保留在服务端。",
        confirmText = "确认退出",
        onConfirm = { pendingLogout = false; viewModel.logout() },
        onDismiss = { pendingLogout = false },
        destructive = true,
    )
}

@Composable
private fun MainNavigation(
    page: AppPage,
    todayListState: androidx.compose.foundation.lazy.LazyListState,
    shoppingListState: androidx.compose.foundation.lazy.LazyListState,
    recipeListState: androidx.compose.foundation.lazy.LazyListState,
    catalog: RecipeCatalog,
    privateRecipes: List<PrivateRecipe>,
    privateLoading: Boolean,
    privateError: String?,
    publicSelections: Map<String, Int>,
    privateSelections: Map<String, Int>,
    boughtItems: Set<String>,
    shoppingItems: List<ShoppingListItem>,
    shoppingLoading: Boolean,
    shoppingError: String?,
    goals: DailyGoals,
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
    selectedPrivateRecipeId: String?,
    onSelectPrivateRecipe: (String?) -> Unit,
) {
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.statusBars,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                listOf(AppPage.TODAY to "今日", AppPage.RECIPES to "食谱", AppPage.SHOPPING to "采购", AppPage.STATS to "统计")
                    .forEach { (target, label) ->
                        NavigationBarItem(
                            selected = page == target,
                            onClick = { setPage(target) },
                            icon = { Text(when (target) { AppPage.TODAY -> "今"; AppPage.RECIPES -> "谱"; AppPage.SHOPPING -> "购"; else -> "记" }) },
                            label = { Text(label) },
                        )
                    }
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
            FeedbackBanner(notice, onDismissNotice)
            when (page) {
                AppPage.RECIPES -> RecipesScreen(
                    recipeListState,
                    catalog, privateRecipes, privateLoading, privateError, publicSelections, privateSelections,
                    onAddPublic, onAddPrivate, onRefreshPrivate, onSignIn, onImport, onCreateRecipe,
                    onEditRecipe, onDeleteRecipe, viewModel, selectedPrivateRecipeId, onSelectPrivateRecipe,
                    onSettings,
                )
                AppPage.SHOPPING -> ShoppingScreen(
                    shoppingListState,
                    shoppingItems, shoppingError, shoppingLoading, boughtItems, publicSelections, privateSelections,
                    onToggleBought, onGenerateList, onEditRecipes = { setPage(AppPage.RECIPES) }, onSettings = onSettings,
                )
                AppPage.STATS -> StatsScreen(goals, onSettings)
                else -> TodayScreen(
                    todayListState,
                    catalog, publicSelections, privateSelections, privateRecipes, goals, boughtItems,
                    onSettings, onRecipes = { setPage(AppPage.RECIPES) }, onShopping = { setPage(AppPage.SHOPPING) },
                    onAddPublic, onGenerateList,
                )
            }
        }
    }
}

@Composable
private fun TodayScreen(
    listState: androidx.compose.foundation.lazy.LazyListState,
    catalog: RecipeCatalog,
    publicSelections: Map<String, Int>,
    privateSelections: Map<String, Int>,
    privateRecipes: List<PrivateRecipe>,
    goals: DailyGoals,
    boughtItems: Set<String>,
    onSettings: () -> Unit,
    onRecipes: () -> Unit,
    onShopping: () -> Unit,
    onAddPublic: (String, Int) -> Unit,
    onGenerateList: () -> Unit,
) {
    val selectedPublic = catalog.recipes.firstOrNull { publicSelections.containsKey(it.id) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = listState,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            AppHeader("今天", "一个人，也要好好吃饭。", trailing = { TextAction("设置", onSettings) })
        }
        item {
            selectedPublic?.let { recipe ->
                val recipeImage = BitmapFactory.decodeResource(LocalContext.current.resources, R.drawable.dish_tomato_egg)
                ContentCard {
                    Text("今晚做这道", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
                    if (recipeImage != null) Image(
                        recipeImage.asImageBitmap(),
                        contentDescription = recipe.name,
                        modifier = Modifier.fillMaxWidth().height(192.dp).clip(RoundedCornerShape(12.dp)),
                        contentScale = ContentScale.Crop,
                    )
                    Text(recipe.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("${recipe.baseServings} 人份 · 已选 ${publicSelections[recipe.id]} 份", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    PrimaryAction("生成采购清单", onGenerateList)
                }
            } ?: ContentCard {
                Text("今天想吃什么？", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("从本机菜谱里挑一道，采购数量会按份数计算。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                PrimaryAction("去选菜", onRecipes)
            }
        }
        item {
            val totals = runCatching { catalog.shoppingList(publicSelections) }.getOrDefault(emptyList())
            val pending = totals.filterNot { boughtItems.contains(it.name) }
            ContentCard {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("采购", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    TextAction(if (pending.isEmpty()) "查看清单" else "还差 ${pending.size} 样", onShopping)
                }
                if (totals.isEmpty()) Text("选好菜后，食材和数量会出现在这里。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                else totals.take(4).forEach { item ->
                    Text("${item.name}　${item.quantity.stripTrailingZeros().toPlainString()} ${item.unit}${if (boughtItems.contains(item.name)) " · 已买" else ""}")
                }
            }
        }
        item {
            ContentCard {
                Text("身体", style = MaterialTheme.typography.titleMedium)
                Text("每日目标仅保存在本机", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("饮水")
                    Text("${goals.waterMl} mL", color = V3Colors.Water)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("睡眠")
                    Text("${goals.sleepMinutes / 60} 小时 ${goals.sleepMinutes % 60} 分", color = V3Colors.Sleep)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("运动")
                    Text("${goals.workoutMinutes} 分钟", color = V3Colors.Workout)
                }
                Text("本 Android 版本尚无健康记录模型。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (privateSelections.isNotEmpty()) Text("采购选择中有 ${privateSelections.size} 道个人菜谱。", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun RecipesScreen(
    listState: androidx.compose.foundation.lazy.LazyListState,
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
    selectedPrivateRecipeId: String?,
    onSelectPrivateRecipe: (String?) -> Unit,
    onSettings: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var importUrl by rememberSaveable { mutableStateOf("") }
    val filtered = catalog.recipes.filter { recipe ->
        query.isBlank() || recipe.name.contains(query.trim(), true) || recipe.ingredients.any { it.name.contains(query.trim(), true) }
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        state = listState,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            AppHeader("食谱", "离线公共菜谱 · 个人菜谱", trailing = { TextAction("设置", onSettings) })
            OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text("搜索菜名或食材") }, singleLine = true)
        }
        item { SectionTitle("今天想做") }
        items(filtered, key = { "public-${it.id}" }) { recipe ->
            val count = publicSelections[recipe.id] ?: 0
            ContentCard {
                Text(recipe.name, style = MaterialTheme.typography.titleMedium)
                Text("${recipe.baseServings} 人份 · ${recipe.ingredients.size} 种食材", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.End) {
                    if (count > 0) {
                        TextAction("−", { onAddPublic(recipe.id, -1) })
                        Text("$count 份")
                        TextAction("＋", { onAddPublic(recipe.id, 1) })
                    } else SecondaryAction("选这道菜", { onAddPublic(recipe.id, 1) })
                }
            }
        }
        item {
            SectionTitle("我的菜谱")
            if (privateLoading) LoadingOrMessage(true, "正在读取个人菜谱…")
            else if (!privateError.isNullOrBlank()) ContentCard {
                Text(privateError, color = MaterialTheme.colorScheme.error)
                TextAction("重试", onRefreshPrivate)
                TextAction("登录账号", onSignIn)
            }
            else if (privateRecipes.isEmpty()) ContentCard {
                Text(if (privateError == null) "还没有个人菜谱" else "个人菜谱暂不可用", style = MaterialTheme.typography.titleMedium)
                Text("登录后可导入公开链接，检查并保存到个人账号。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (privateError == null) SecondaryAction("登录", onSignIn)
                    TextAction("刷新", onRefreshPrivate)
                }
            }
        }
        items(privateRecipes, key = { "private-${it.id}" }) { recipe ->
            val count = privateSelections[recipe.id] ?: 0
            val sharePhoto = rememberPrivateSharePhoto(recipe, viewModel)
            ContentCard {
                if (recipe.photo != null) PrivateRecipePhoto(recipe.id, recipe.name, viewModel, Modifier.heightIn(max = 220.dp))
                Text(recipe.name, style = MaterialTheme.typography.titleMedium)
                Text(
                    if (recipe.servings == null) "个人菜谱 · 缺少基准份数，暂不可采购"
                    else "个人菜谱 · ${recipe.servings} 人份",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (count > 0) {
                        TextAction("−", { onAddPrivate(recipe.id, -1) })
                        Text("$count 份")
                        TextAction("＋", { if (count < 12) onAddPrivate(recipe.id, 1) })
                    } else SecondaryAction("加入采购", { onAddPrivate(recipe.id, 1) }, enabled = recipe.servings != null)
                    Spacer(Modifier.weight(1f))
                    TextAction("编辑", { onEditRecipe(recipe) })
                    ShareRecipeAction(recipe, sharePhoto.value)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    RecipePhotoAction(recipe.id, recipe.photo != null, viewModel)
                    TextAction("删除菜谱", { onDeleteRecipe(recipe.id) })
                }
            }
        }
        item {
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
                PrimaryAction("读取可导入菜谱", { onImport(importUrl) }, enabled = importUrl.startsWith("http://") || importUrl.startsWith("https://"))
                Text("读入后可编辑名称、食材、用量和步骤。只有按下保存，才会创建或更新菜谱。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                SecondaryAction("新建个人菜谱", onCreateRecipe)
                if (selectedPrivateRecipeId != null) Text("当前已选个人菜谱，可在采购页查看合并后的食材。")
            }
        }
    }
}

@Composable
private fun ShoppingScreen(
    listState: androidx.compose.foundation.lazy.LazyListState,
    shoppingItems: List<ShoppingListItem>,
    error: String?,
    loading: Boolean,
    bought: Set<String>,
    publicSelections: Map<String, Int>,
    privateSelections: Map<String, Int>,
    onToggleBought: (String) -> Unit,
    onRegenerate: () -> Unit,
    onEditRecipes: () -> Unit,
    onSettings: () -> Unit,
) {
    val pending = shoppingItems.filterNot { bought.contains(it.name) }
    val purchased = shoppingItems.filter { bought.contains(it.name) }

    LazyColumn(
        Modifier.fillMaxSize(),
        state = listState,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item { AppHeader("采购", "${bought.size.coerceAtMost(shoppingItems.size)}/${shoppingItems.size} · 还差 ${pending.size} 样", trailing = { TextAction("设置", onSettings) }) }
        if (loading) item { LoadingOrMessage(true, "正在更新合并清单…") }
        if (!error.isNullOrBlank()) item {
            Surface(color = MaterialTheme.colorScheme.secondaryContainer, shape = RoundedCornerShape(16.dp)) {
                Text(error, modifier = Modifier.fillMaxWidth().padding(12.dp), color = MaterialTheme.colorScheme.onSecondaryContainer)
            }
        }
        if (shoppingItems.isEmpty()) item {
            ContentCard {
                Text("清单还是空的", style = MaterialTheme.typography.titleMedium)
                Text("选几道菜，采购会按份数汇总同名食材。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                PrimaryAction("去选菜", onEditRecipes)
            }
        }
        if (pending.isNotEmpty()) item { SectionTitle("待买 ${pending.size}") }
        items(pending, key = { "pending-${it.name}-${it.unit}" }) { item -> ShoppingItemRow(item, false) { onToggleBought(item.name) } }
        if (purchased.isNotEmpty()) item { SectionTitle("已买 ${purchased.size}") }
        items(purchased, key = { "bought-${it.name}-${it.unit}" }) { item -> ShoppingItemRow(item, true) { onToggleBought(item.name) } }
        if (shoppingItems.isNotEmpty()) item {
            PrimaryAction("重新生成清单", onRegenerate, enabled = publicSelections.isNotEmpty() || privateSelections.isNotEmpty())
        }
    }
}

@Composable
private fun ShoppingItemRow(item: ShoppingListItem, isBought: Boolean, onToggle: () -> Unit) {
    ContentCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextAction(if (isBought) "已买" else "待买", onToggle)
            Text(item.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
            Text("${item.quantity.stripTrailingZeros().toPlainString()} ${item.unit}", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun StatsScreen(goals: DailyGoals, onSettings: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        AppHeader("统计", "本周", trailing = { TextAction("设置", onSettings) })
        ContentCard {
            Text("还没有本机记录", style = MaterialTheme.typography.titleLarge)
            Text("当前 Android 工程没有健康记录数据模型，因此这里不展示模拟的饮水、睡眠、运动或自炊统计。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ContentCard {
            Text("每日目标", style = MaterialTheme.typography.titleMedium)
            Text("饮水 ${goals.waterMl} mL · 睡眠 ${goals.sleepMinutes} 分钟 · 运动 ${goals.workoutMinutes} 分钟")
        }
    }
}

@Composable
private fun RecipeEditorScreen(
    state: RecipeEditorState,
    onChange: (RecipeEditorState) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize().imePadding(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item { AppHeader(if (state.recipeId == null) "检查导入草稿" else "编辑菜谱", "保存前请检查名称、食材用量和步骤。") }
        item { OutlinedTextField(state.name, { onChange(state.copy(name = it)) }, Modifier.fillMaxWidth(), label = { Text("菜名") }, singleLine = true) }
        item { OutlinedTextField(state.category, { onChange(state.copy(category = it)) }, Modifier.fillMaxWidth(), label = { Text("分类") }, singleLine = true) }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(state.servings, { onChange(state.copy(servings = it.filter(Char::isDigit).take(2))) }, Modifier.weight(1f), label = { Text("基准份数") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                OutlinedTextField(state.timeMinutes, { onChange(state.copy(timeMinutes = it.filter(Char::isDigit).take(3))) }, Modifier.weight(1f), label = { Text("用时（分）") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
            }
        }
        item { OutlinedTextField(state.ingredients, { onChange(state.copy(ingredients = it)) }, Modifier.fillMaxWidth().heightIn(min = 180.dp), label = { Text("食材，每行：名称 | 用量 | 单位 | 待确认") }, minLines = 5) }
        item { OutlinedTextField(state.steps, { onChange(state.copy(steps = it)) }, Modifier.fillMaxWidth().heightIn(min = 180.dp), label = { Text("做法，每步一行") }, minLines = 5) }
        item {
            Text("提示：缺少用量或单位的食材可以保存为待确认，但不能加入采购清单。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        item { PrimaryAction("保存菜谱", onSave) }
        item { SecondaryAction("取消", onCancel, modifier = Modifier.fillMaxWidth()) }
    }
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
