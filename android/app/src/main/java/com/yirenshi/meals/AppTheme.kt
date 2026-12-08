package com.yirenshi.meals

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

internal object V3Colors {
    val LightPage = Color(0xFFF1F3F5)
    val LightSurface = Color(0xFFFFFFFF)
    val LightInk = Color(0xFF1A1A1A)
    val LightMuted = Color(0xFF5B6470)
    val LightBrand = Color(0xFF0A59F7)
    val LightDivider = Color(0xFFE2E5EA)
    val LightTint = Color(0xFFF3F4F6)
    val LightSuccess = Color(0xFF1F7A45)
    val LightError = Color(0xFFB3261E)
    val DarkPage = Color(0xFF0C1016)
    val DarkSurface = Color(0xFF151C24)
    val DarkInk = Color(0xFFF2F5F8)
    val DarkMuted = Color(0xFFA0A8B3)
    val DarkBrand = Color(0xFF1F5FCC)
    val DarkLink = Color(0xFF8EC5FF)
    val DarkDivider = Color(0xFF2A3340)
    val DarkTint = Color(0xFF1F2832)
    val Water = Color(0xFF4A90E2)
    val Sleep = Color(0xFF8B7CF6)
    val Workout = Color(0xFF34C759)
}

@Composable
internal fun V3Theme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = if (dark) darkColorScheme(
        primary = V3Colors.DarkBrand,
        onPrimary = Color.White,
        secondary = V3Colors.DarkLink,
        background = V3Colors.DarkPage,
        surface = V3Colors.DarkSurface,
        onBackground = V3Colors.DarkInk,
        onSurface = V3Colors.DarkInk,
        surfaceVariant = V3Colors.DarkTint,
        onSurfaceVariant = V3Colors.DarkMuted,
        outline = V3Colors.DarkDivider,
        error = Color(0xFFFFB4AB),
    ) else lightColorScheme(
        primary = V3Colors.LightBrand,
        onPrimary = Color.White,
        secondary = V3Colors.LightBrand,
        background = V3Colors.LightPage,
        surface = V3Colors.LightSurface,
        onBackground = V3Colors.LightInk,
        onSurface = V3Colors.LightInk,
        surfaceVariant = V3Colors.LightTint,
        onSurfaceVariant = V3Colors.LightMuted,
        outline = V3Colors.LightDivider,
        error = V3Colors.LightError,
    )
    MaterialTheme(colorScheme = scheme, content = content)
}
