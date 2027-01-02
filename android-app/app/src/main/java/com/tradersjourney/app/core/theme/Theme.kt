package com.tradersjourney.app.core.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/**
 * Clean matte dark carbon palette.
 * NO red corner glow / vignette anywhere.
 */
object CarbonColors {
    val Background = Color(0xFF070809)
    val Surface = Color(0xFF0D0F12)
    val Card = Color(0xFF131517)
    val CardElevated = Color(0xFF191C20)
    val Border = Color(0x16FFFFFF) // rgba(255,255,255,0.085)
    val TextPrimary = Color(0xFFF3F5F8)
    val TextSecondary = Color(0xFFA0A7B4)
    val TextMuted = Color(0xFF6B7280)
    val Divider = Color(0x12FFFFFF)
}

/**
 * FIXED Semantic Colors — NEVER change with AccentTheme.
 */
object SemanticColors {
    val ProfitPrimary = Color(0xFF17B877)
    val ProfitBright = Color(0xFF36D996)
    val LossPrimary = Color(0xFFE50914)
    val LossBright = Color(0xFFFF5C66)
    val Amber = Color(0xFFF5A623)

    // Risk Overview gradient bar stops: ALWAYS Green -> Amber -> Red
    val RiskBarStops = listOf(
        Color(0xFF17B877),
        Color(0xFFF5A623),
        Color(0xFFE50914)
    )
}

enum class AccentTheme(
    val apiKey: String,
    val label: String,
    val primary: Color,
    val softGlow: Color,
    val borderAccent: Color
) {
    RED(
        apiKey = "red",
        label = "Red",
        primary = Color(0xFFE50914),
        softGlow = Color(0x2EE50914),
        borderAccent = Color(0x73E50914)
    ),
    GREEN(
        apiKey = "green",
        label = "Green",
        primary = Color(0xFF17B877),
        softGlow = Color(0x2E17B877),
        borderAccent = Color(0x7317B877)
    ),
    GREY(
        apiKey = "grey",
        label = "Grey",
        primary = Color(0xFF949CAF),
        softGlow = Color(0x29949CAF),
        borderAccent = Color(0x73949CAF)
    );

    companion object {
        fun fromApiKey(key: String?): AccentTheme =
            entries.firstOrNull { it.apiKey.equals(key, ignoreCase = true) } ?: RED
    }
}

@Immutable
data class TradersJourneyPalette(
    val accentTheme: AccentTheme = AccentTheme.RED,
    val accent: Color = AccentTheme.RED.primary,
    val accentGlow: Color = AccentTheme.RED.softGlow,
    val accentBorder: Color = AccentTheme.RED.borderAccent
)

val LocalTJPalette = staticCompositionLocalOf { TradersJourneyPalette() }

private val TJTypography = Typography(
    headlineLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 26.sp, color = CarbonColors.TextPrimary),
    headlineMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, color = CarbonColors.TextPrimary),
    titleMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = CarbonColors.TextPrimary),
    bodyLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 14.sp, color = CarbonColors.TextPrimary),
    bodyMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 13.sp, color = CarbonColors.TextSecondary),
    labelMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = CarbonColors.TextSecondary),
    labelSmall = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, fontSize = 10.sp, color = CarbonColors.TextMuted)
)

@Composable
fun TradersJourneyTheme(
    accentTheme: AccentTheme = AccentTheme.RED,
    content: @Composable () -> Unit
) {
    val palette = TradersJourneyPalette(
        accentTheme = accentTheme,
        accent = accentTheme.primary,
        accentGlow = accentTheme.softGlow,
        accentBorder = accentTheme.borderAccent
    )
    val colorScheme = darkColorScheme(
        primary = accentTheme.primary,
        onPrimary = Color.White,
        background = CarbonColors.Background,
        onBackground = CarbonColors.TextPrimary,
        surface = CarbonColors.Card,
        onSurface = CarbonColors.TextPrimary,
        surfaceVariant = CarbonColors.CardElevated,
        onSurfaceVariant = CarbonColors.TextSecondary,
        outline = CarbonColors.Border,
        error = SemanticColors.LossPrimary
    )
    CompositionLocalProvider(LocalTJPalette provides palette) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = TJTypography,
            content = content
        )
    }
}
