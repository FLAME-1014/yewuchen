package com.yirenshi.meals

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

internal object V3Colors {
    // V4.1 warm paper palette. Text deliberately uses the platform sans-serif font.
    val LightPage = Color(0xFFFCFAF4)
    val LightSurface = Color(0xFFFFFEFA)
    val LightInk = Color(0xFF192D42)
    val LightMuted = Color(0xFF60686C)
    val LightBrand = Color(0xFF24567E)
    val LightDivider = Color(0xFFDCDDD6)
    val LightTint = Color(0xFFE6EDF0)
    val LightWarm = Color(0xFFF2EEE3)
    val LightSuccess = Color(0xFF276247)
    val LightError = Color(0xFF9C3D2B)
    val DarkPage = Color(0xFF141C25)
    val DarkSurface = Color(0xFF1B2631)
    val DarkInk = Color(0xFFF4EFE3)
    val DarkMuted = Color(0xFFB3BDC5)
    val DarkBrand = Color(0xFFADD5F5)
    val DarkLink = Color(0xFFADD5F5)
    val DarkDivider = Color(0xFF35424E)
    val DarkTint = Color(0xFF25394A)
    val DarkWarm = Color(0xFF222C37)
    val DarkSuccess = Color(0xFF9BD5B0)
    val DarkError = Color(0xFFF2AC94)
    val Water = Color(0xFF3974A7)
    val Sleep = Color(0xFF756CA8)
    val Workout = Color(0xFF438765)
}

@Composable
internal fun V3Theme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = if (dark) darkColorScheme(
        primary = Color(0xFFEAE6D9),
        onPrimary = Color(0xFF142432),
        secondary = V3Colors.DarkLink,
        tertiary = Color(0xFF9BD5B0),
        background = V3Colors.DarkPage,
        surface = V3Colors.DarkSurface,
        onBackground = V3Colors.DarkInk,
        onSurface = V3Colors.DarkInk,
        surfaceVariant = V3Colors.DarkTint,
        onSurfaceVariant = V3Colors.DarkMuted,
        outline = V3Colors.DarkDivider,
        outlineVariant = V3Colors.DarkDivider,
        primaryContainer = V3Colors.DarkTint,
        onPrimaryContainer = V3Colors.DarkInk,
        secondaryContainer = V3Colors.DarkTint,
        onSecondaryContainer = V3Colors.DarkInk,
        error = V3Colors.DarkError,
        errorContainer = Color(0xFF492A29),
        onErrorContainer = Color(0xFFFFDAD4),
    ) else lightColorScheme(
        primary = Color(0xFF203F5C),
        onPrimary = Color(0xFFFFFDF7),
        secondary = V3Colors.LightBrand,
        tertiary = V3Colors.LightSuccess,
        background = V3Colors.LightPage,
        surface = V3Colors.LightSurface,
        onBackground = V3Colors.LightInk,
        onSurface = V3Colors.LightInk,
        surfaceVariant = V3Colors.LightTint,
        onSurfaceVariant = V3Colors.LightMuted,
        outline = V3Colors.LightDivider,
        outlineVariant = V3Colors.LightDivider,
        primaryContainer = V3Colors.LightTint,
        onPrimaryContainer = V3Colors.LightInk,
        secondaryContainer = V3Colors.LightTint,
        onSecondaryContainer = V3Colors.LightInk,
        error = V3Colors.LightError,
        errorContainer = Color(0xFFF8E5DD),
        onErrorContainer = Color(0xFF682B1E),
    )
    MaterialTheme(colorScheme = scheme, content = content)
}
