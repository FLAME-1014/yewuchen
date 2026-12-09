package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun WelcomeScreen(
    onContinue: () -> Unit,
    onSignIn: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Spacer(Modifier.weight(1f, fill = false))
        Text("一日", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
        Text(
            "一个人，也要\n好好吃饭。",
            style = MaterialTheme.typography.headlineLarge,
            fontWeight = FontWeight.Bold,
        )
        Text(
            "选一道今天想做的菜，去市场核对要买的东西。",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        WelcomeArtwork()
        Text("从选菜到开饭，把日常安排得刚刚好。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.weight(1f, fill = false))
        PrimaryAction("开始使用", onContinue)
        SecondaryAction("登录或注册", onSignIn, modifier = Modifier.align(Alignment.CenterHorizontally))
        Text(
            "不登录也能记录饮水、睡眠和运动，记录与目标保存在本机。",
            modifier = Modifier.align(Alignment.CenterHorizontally).padding(bottom = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
