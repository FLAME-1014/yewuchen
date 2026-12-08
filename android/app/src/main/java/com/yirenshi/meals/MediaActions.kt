package com.yirenshi.meals

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch

/** Reusable entry point for recipe photo replacement. The caller owns upload. */
@Composable
fun RecipePhotoPickerAction(
    onSanitizedPhoto: (Result<SanitizedPhoto>) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    val scope = rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch { onSanitizedPhoto(transfer.sanitizeToCache(uri)) }
        }
    }
    TextButton(
        onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
        modifier = modifier,
    ) {
        Text("替换照片")
    }
}

/** Reusable system Sharesheet entry point for a recipe's text and photo. */
@Composable
fun RecipeShareAction(
    recipe: ConfirmedRecipeDraft,
    photo: SanitizedPhoto?,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    val content = remember(recipe) { recipe.shareContent() }
    TextButton(onClick = { transfer.shareRecipe(content, photo) }, modifier = modifier) {
        Text("分享菜谱")
    }
}

@Composable
fun RecipeShareAction(
    recipe: PrivateRecipe,
    photo: SanitizedPhoto?,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val transfer = remember(context) { PhotoTransfer(context) }
    val content = remember(recipe) { recipe.shareContent() }
    TextButton(onClick = { transfer.shareRecipe(content, photo) }, modifier = modifier) {
        Text("分享菜谱")
    }
}
