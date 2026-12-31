package com.vaniverify.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.vaniverify.data.ThemeMode

data class VaniGlassTokens(
    val background: Color,
    val secondaryBackground: Color,
    val glassSurface: Color,
    val glassBorder: Color,
    val primaryAccent: Color,
    val primaryText: Color,
    val secondaryText: Color,
    val error: Color,
    val warning: Color,
    val isDark: Boolean,
    val reducedTransparency: Boolean
)

val DarkVaniTokens = VaniGlassTokens(
    background = Color(0xFF081513),
    secondaryBackground = Color(0xFF101F1D),
    glassSurface = Color(0x75172F2C),
    glassBorder = Color(0x6076B9A8),
    primaryAccent = Color(0xFF55E6A5),
    primaryText = Color(0xFFF0F8F4),
    secondaryText = Color(0xFF91A9A1),
    error = Color(0xFFF08080),
    warning = Color(0xFFE6B65C),
    isDark = true,
    reducedTransparency = false
)

val LightVaniTokens = VaniGlassTokens(
    background = Color(0xFFF2F7F5),
    secondaryBackground = Color(0xFFE5EFEA),
    glassSurface = Color(0xE6FFFFFF),
    glassBorder = Color(0x6698B8AC),
    primaryAccent = Color(0xFF0D9F6E),
    primaryText = Color(0xFF0B1E1A),
    secondaryText = Color(0xFF47665E),
    error = Color(0xFFC93B3B),
    warning = Color(0xFFB57914),
    isDark = false,
    reducedTransparency = false
)

val LocalVaniTokens = staticCompositionLocalOf { DarkVaniTokens }

@Composable
fun VaniGlassTheme(
    themeMode: ThemeMode,
    reducedTransparency: Boolean,
    content: @Composable () -> Unit
) {
    val isDark = when (themeMode) {
        ThemeMode.DARK -> true
        ThemeMode.LIGHT -> false
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
    }
    val base = if (isDark) DarkVaniTokens else LightVaniTokens
    val tokens = if (reducedTransparency) {
        base.copy(
            glassSurface = if (isDark) Color(0xFF142824) else Color(0xFFFFFFFF),
            reducedTransparency = true
        )
    } else {
        base
    }

    val colorScheme = if (isDark) {
        darkColorScheme(
            primary = tokens.primaryAccent,
            onPrimary = Color(0xFF042219),
            secondaryContainer = Color(0xFF21483C),
            onSecondaryContainer = tokens.primaryAccent,
            background = tokens.background,
            onBackground = tokens.primaryText,
            surface = tokens.secondaryBackground,
            onSurface = tokens.primaryText,
            error = tokens.error
        )
    } else {
        lightColorScheme(
            primary = tokens.primaryAccent,
            onPrimary = Color.White,
            background = tokens.background,
            onBackground = tokens.primaryText,
            surface = tokens.secondaryBackground,
            onSurface = tokens.primaryText,
            error = tokens.error
        )
    }

    CompositionLocalProvider(LocalVaniTokens provides tokens) {
        MaterialTheme(colorScheme = colorScheme, content = content)
    }
}
