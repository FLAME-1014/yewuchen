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
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.Image
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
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
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.headlineMedium)
            subtitle?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
        }
        trailing?.invoke()
    }
}

@Composable
internal fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier.padding(top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.titleMedium)
}

@Composable
internal fun PrimaryAction(text: String, onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier) {
    Button(onClick = onClick, enabled = enabled, modifier = modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Text(text)
    }
}

@Composable
internal fun SecondaryAction(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    OutlinedButton(onClick = onClick, enabled = enabled, modifier = modifier.heightIn(min = 48.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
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
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            content()
        }
    }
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
internal fun RecipePhotoAction(
    recipeId: String,
    hasPhoto: Boolean,
    viewModel: MealsViewModel,
) {
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    val scope = rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            val sanitized = transfer.sanitizeToCache(uri).getOrElse {
                viewModel.notice.value = AppNotice(it.message ?: "照片处理失败", true)
                return@launch
            }
            viewModel.uploadPhoto(recipeId, sanitized)
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        TextAction(if (hasPhoto) "替换照片" else "添加照片", {
            picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        })
        if (hasPhoto) TextAction("删除照片", { viewModel.removePhoto(recipeId) })
    }
}

@Composable
internal fun PrivateRecipePhoto(
    recipeId: String,
    name: String,
    viewModel: MealsViewModel,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val bitmapState = androidx.compose.runtime.remember(recipeId) { androidx.compose.runtime.mutableStateOf<android.graphics.Bitmap?>(null) }
    val photoState = androidx.compose.runtime.remember(recipeId) { androidx.compose.runtime.mutableStateOf<SanitizedPhoto?>(null) }
    LaunchedEffect(recipeId) {
        viewModel.fetchPhoto(recipeId) { photoState.value = it }
    }
    val photo = photoState.value
    LaunchedEffect(photo) {
        if (photo == null) {
            bitmapState.value = null
        } else {
            bitmapState.value = withContext(Dispatchers.IO) {
                context.contentResolver.openInputStream(photo.contentUri)?.use(BitmapFactory::decodeStream)
            }
        }
    }
    DisposableEffect(recipeId) {
        onDispose {
            bitmapState.value?.recycle()
            bitmapState.value = null
        }
    }
    val bitmap = bitmapState.value
    if (bitmap != null && !bitmap.isRecycled) {
        Image(bitmap.asImageBitmap(), contentDescription = "$name 的菜谱照片", modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
    }
}

@Composable
internal fun WelcomeArtwork() {
    val context = LocalContext.current
    val bitmap = remember {
        BitmapFactory.decodeResource(context.resources, R.drawable.welcome_dish)
    }
    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "番茄炒蛋",
            modifier = Modifier.fillMaxWidth().heightIn(min = 200.dp, max = 260.dp).clip(RoundedCornerShape(20.dp)),
            contentScale = ContentScale.Crop,
        )
    } else {
        Box(Modifier.fillMaxWidth().heightIn(min = 200.dp, max = 260.dp).background(MaterialTheme.colorScheme.surfaceVariant))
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
    val state = remember(recipe.id) { androidx.compose.runtime.mutableStateOf<SanitizedPhoto?>(null) }
    LaunchedEffect(recipe.id, recipe.photo) {
        state.value = null
        if (recipe.photo != null) viewModel.fetchPhoto(recipe.id) { state.value = it }
    }
    return state
}
