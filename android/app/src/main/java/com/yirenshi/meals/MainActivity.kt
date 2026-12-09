package com.yirenshi.meals

import android.os.Bundle
import android.content.Intent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier

class MainActivity : ComponentActivity() {
    private val viewModel: MealsViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleReminder(intent)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        enableEdgeToEdge()
        setContent {
            V3Theme {
                Surface(Modifier.fillMaxSize().safeDrawingPadding()) {
                    MealsApp(viewModel)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleReminder(intent)
    }

    private fun handleReminder(intent: Intent?) {
        runCatching { ReminderEngine.consumeRecordIntent(this, intent) }.onSuccess { kind ->
            if (kind != null) viewModel.openReminder(kind)
        }.onFailure { viewModel.notice.value = AppNotice("无法打开本次提醒", true) }
    }
}
