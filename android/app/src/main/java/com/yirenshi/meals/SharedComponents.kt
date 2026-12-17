package com.yirenshi.meals

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.Image
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers

@Composable
internal fun AppPageFrame(
    content: @Composable () -> Unit,
) {
    Surface(color = MaterialTheme.colorScheme.background, modifier = Modifier.fillMaxWidth()) {
        content()
    }
}

@Composable
internal fun AppHeader(
    title: String,
    subtitle: String? = null,
    trailing: @Composable (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
            subtitle?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, lineHeight = 21.sp) }
        }
        trailing?.invoke()
    }
}

@Composable
internal fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().heightIn(min = 44.dp).padding(top = 8.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
internal fun QuietPageColumn(
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.fillMaxWidth().padding(contentPadding), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

@Composable
internal fun PrimaryAction(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    containerColor: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.primary,
    contentColor: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.onPrimary,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = if (modifier == Modifier) Modifier.fillMaxWidth().heightIn(min = 50.dp) else modifier.heightIn(min = 50.dp),
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = containerColor, contentColor = contentColor),
    ) {
        Text(text)
    }
}

@Composable
internal fun SecondaryAction(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    OutlinedButton(onClick = onClick, enabled = enabled, modifier = modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Text(text)
    }
}

@Composable
internal fun TextAction(text: String, onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier) {
    TextButton(onClick = onClick, enabled = enabled, modifier = modifier.heightIn(min = 48.dp)) {
        Text(text)
    }
}

@Composable
internal fun ContentCard(content: @Composable () -> Unit) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            content()
        }
    }
}

@Composable
internal fun QuietRow(
    modifier: Modifier = Modifier,
    minimumHeight: androidx.compose.ui.unit.Dp = 56.dp,
    content: @Composable RowScope.() -> Unit,
) {
    Row(modifier.fillMaxWidth().heightIn(min = minimumHeight).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, content = content)
}

@Composable
internal fun FeedbackBanner(notice: AppNotice?, dismiss: () -> Unit) {
    if (notice == null) return
    val background = if (notice.isError) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.secondaryContainer
    val textColor = if (notice.isError) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer
    Surface(color = background, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(notice.text, color = textColor, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            TextAction("关闭", dismiss)
        }
    }
}

@Composable
internal fun LoadingOrMessage(loading: Boolean, message: String, retry: (() -> Unit)? = null) {
    if (loading) {
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
            Spacer(Modifier.size(12.dp))
            Text(message, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    } else {
        Column(Modifier.fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(message, color = MaterialTheme.colorScheme.onSurfaceVariant)
            retry?.let { TextAction("重试", it) }
        }
    }
}

@Composable
internal fun ConfirmDialog(
    title: String,
    message: String,
    confirmText: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = true)) {
        Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxWidth().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(title, style = MaterialTheme.typography.titleLarge)
                Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextAction("取消", onDismiss)
                    if (destructive) {
                        TextAction(confirmText, onConfirm)
                    } else {
                        PrimaryAction(confirmText, onConfirm, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
internal fun RecipePhotoEditor(
    editor: RecipeEditorState,
    viewModel: MealsViewModel,
    enabled: Boolean,
) {
    val current = viewModel.privateRecipes.value.find { it.id == editor.recipeId }
    val preview = when (val change = editor.photoChange) {
        is RecipePhotoChange.Replace -> change.photo
        RecipePhotoChange.Remove -> null
        null -> if (current?.photo != null) rememberPrivateSharePhoto(current, viewModel).value else null
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("菜谱照片", style = MaterialTheme.typography.titleMedium)
        if (preview != null) PrivateRecipePhoto(preview, editor.name, Modifier.fillMaxWidth().heightIn(min = 120.dp, max = 210.dp))
        Text(when (editor.photoChange) {
            RecipePhotoChange.Remove -> "保存菜谱时将移除原照片。"
            is RecipePhotoChange.Replace -> "已选择新照片，保存菜谱时更新。"
            null -> "可以稍后再加照片。"
        }, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextAction(if (current?.photo != null || preview != null) "管理照片" else "添加照片", viewModel::openRecipePhoto, enabled = enabled)
    }
}

@Composable
internal fun RecipePhotoScreen(
    draft: RecipePhotoDraft,
    viewModel: MealsViewModel,
    onBack: () -> Unit,
) {
    val editor = draft.editor
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    val scope = rememberCoroutineScope()
    val current = viewModel.privateRecipes.value.find { it.id == editor.recipeId }
    val change = draft.change
    val existing = current?.photo != null
    val removeConfirm = remember { androidx.compose.runtime.mutableStateOf(false) }
    val enabled = !viewModel.preparingPhoto.value
    val preview = when (change) {
        is RecipePhotoChange.Replace -> change.photo
        RecipePhotoChange.Remove -> null
        null -> if (current != null && existing) rememberPrivateSharePhoto(current, viewModel).value else null
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            viewModel.preparingPhoto.value = true
            try {
                val photo = transfer.sanitizeToCache(uri).getOrElse {
                    viewModel.notice.value = AppNotice(it.message ?: "照片处理失败，请重新选择", true)
                    return@launch
                }
                viewModel.stageRecipePhoto(RecipePhotoChange.Replace(photo), draft)
            } finally {
                viewModel.preparingPhoto.value = false
            }
        }
    }
    Column(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                AppHeader("菜谱照片", "先预览照片，确认后返回编辑。保存菜谱时一并更新。", trailing = { TextAction("返回", onBack, enabled = enabled) })
                if (preview != null) PrivateRecipePhoto(preview, editor.name, Modifier.fillMaxWidth().heightIn(min = 180.dp, max = 320.dp))
                else Text(if (change == RecipePhotoChange.Remove) "已选择移除照片，原照片尚未更改。" else "还没有菜谱照片。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(editor.name.ifBlank { "新的菜谱" }, style = MaterialTheme.typography.titleLarge)
            }
            item {
                viewModel.notice.value?.takeIf { it.isError }?.let { Text(it.text, color = MaterialTheme.colorScheme.error) }
                Text(if (viewModel.preparingPhoto.value) "正在处理照片…" else "支持 JPEG、PNG、WebP，每张最多 5 MiB。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                SecondaryAction(if (existing || preview != null) "选择其他照片" else "选择照片", {
                    picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }, Modifier.fillMaxWidth(), enabled = enabled)
                if (existing || preview != null) TextAction("移除照片", { removeConfirm.value = true }, enabled = enabled)
                if (draft.changed) TextAction("撤销这次选择", { viewModel.stageRecipePhoto(editor.photoChange, draft) }, enabled = enabled)
            }
        }
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryAction("返回编辑", onBack, Modifier.fillMaxWidth(), enabled = enabled)
            PrimaryAction(when (change) {
                RecipePhotoChange.Remove -> "确认移除，返回编辑"
                is RecipePhotoChange.Replace -> "使用这张照片"
                null -> "不添加照片，返回编辑"
            }, { viewModel.closeRecipePhoto(true) }, enabled = enabled && draft.changed)
        }
    }
    if (removeConfirm.value) androidx.compose.material3.AlertDialog(
        onDismissRequest = { removeConfirm.value = false },
        title = { Text("移除菜谱照片？") },
        text = { Text("确认后返回编辑，保存菜谱时才会更新账号照片。文字草稿会保留。") },
        confirmButton = { TextButton(onClick = {
            viewModel.stageRecipePhoto(if (existing) RecipePhotoChange.Remove else null, draft)
            removeConfirm.value = false
        }) { Text("确认移除") } },
        dismissButton = { TextButton(onClick = { removeConfirm.value = false }) { Text("取消") } },
    )
}

@Composable
internal fun PrivateRecipePhoto(
    photo: SanitizedPhoto?,
    name: String,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val bitmapState = remember(photo) { androidx.compose.runtime.mutableStateOf<android.graphics.Bitmap?>(null) }
    LaunchedEffect(photo) {
        if (photo != null) bitmapState.value = withContext(Dispatchers.IO) {
            runCatching { context.contentResolver.openInputStream(photo.contentUri)?.use(BitmapFactory::decodeStream) }.getOrNull()
        }
    }
    val bitmap = bitmapState.value
    if (bitmap != null && !bitmap.isRecycled) {
        Image(bitmap.asImageBitmap(), contentDescription = "$name 的菜谱照片", modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
    }
}

@Composable
internal fun WelcomeArtwork(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val bitmap = remember {
        BitmapFactory.decodeResource(context.resources, R.drawable.welcome_dish)
    }
    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "番茄炒蛋",
            modifier = modifier.clip(RoundedCornerShape(20.dp)),
            contentScale = ContentScale.Crop,
        )
    } else {
        Box(modifier.clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceVariant))
    }
}

@Composable
internal fun ShareRecipeAction(recipe: PrivateRecipe, photo: SanitizedPhoto?) {
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    TextAction("分享菜谱", { transfer.shareRecipe(recipe.shareContent(), photo) })
}

@Composable
internal fun rememberPrivateSharePhoto(recipe: PrivateRecipe, viewModel: MealsViewModel): androidx.compose.runtime.State<SanitizedPhoto?> {
    // The same recipe ID can exist on different configured services. Keep the
    // cached preview scoped to the endpoint as well as the recipe revision.
    val owner = recipeOwner(viewModel.serviceAddress.value, viewModel.authUser.value?.id)
    val state = remember(owner, recipe.id, recipe.photo, recipe.updatedAt) { androidx.compose.runtime.mutableStateOf<SanitizedPhoto?>(null) }
    LaunchedEffect(owner, recipe.id, recipe.photo, recipe.updatedAt) {
        state.value = null
        if (recipe.photo != null) viewModel.fetchPhoto(recipe.id) { state.value = it }
    }
    return state
}
