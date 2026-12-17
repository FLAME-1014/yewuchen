package com.yirenshi.meals

import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay

@Composable
internal fun PlannerUndoBar(vm: MealsViewModel) {
    val token = vm.plannerUndo.value ?: return
    val scope = rememberCoroutineScope()
    var busy by remember(token.id) { mutableStateOf(false) }
    var error by remember(token.id) { mutableStateOf<String?>(null) }
    LaunchedEffect(token.id) { vm.expirePlannerUndo(token.id) }
    var now by remember(token.id) { mutableLongStateOf(android.os.SystemClock.elapsedRealtime()) }
    LaunchedEffect(token.id, token.until) {
        while (vm.plannerUndo.value?.id == token.id) {
            now = android.os.SystemClock.elapsedRealtime()
            val remaining = token.until - now
            if (remaining <= 0L) break
            delay(remaining.coerceAtMost(250L))
        }
    }
    val seconds = ((token.until - now).coerceAtLeast(0L) + 999L) / 1_000L
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(error ?: (token.message + " · " + seconds + " 秒内可撤销"), Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodySmall)
        TextAction("撤销", {
            busy = true
            scope.launch {
                try { if (!vm.undoPlanner(token.id)) error = vm.notice.value?.text ?: "撤销失败，请重试" }
                finally { busy = false }
            }
        }, enabled = !busy)
    }
}
