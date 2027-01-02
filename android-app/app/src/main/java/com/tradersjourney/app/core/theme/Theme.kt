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
 * Pixel-exact matte dark carbon palette from traders_journey_ui.html.
 * NO red corner glow / vignette anywhere.
 */
object CarbonColors {
    val Background = Color(0xFF070809)        // --bg-obsidian
    val Charcoal = Color(0xFF111315)          // --bg-charcoal
    val Surface = Color(0xFF0D0F12)
    val Card = Color(0xFF131517)              // --glass-surface
    val CardStrong = Color(0xFF15171A)        // --glass-surface-strong
    val CardVStack = Color(0xFF14161A)        // .jrn-vcard
    val CardElevated = Color(0xFF181A1F)      // .jrn-cal-nav
    val MenuTop = Color(0xFF101218)           // .reveal-menu gradient top
    val MenuBottom = Color(0xFF08090C)        // .reveal-menu gradient bottom
    val Border = Color(0x16FFFFFF)            // rgba(255,255,255,0.085)
    val BorderStrong = Color(0x1AFFFFFF)      // rgba(255,255,255,0.10)
    val InnerHighlight = Color(0x0FFFFFFF)    // rgba(255,255,255,0.06) top sheen
    val TextPrimary = Color(0xFFF6F7F9)       // --text-primary
    val TextSecondary = Color(0xFF9A9FA8)     // --text-secondary
    val TextMuted = Color(0xFF686D76)         // --text-muted
    val Divider = Color(0x14FFFFFF)
}

/**
 * FIXED Semantic Colors — NEVER change with AccentTheme.
 */
object SemanticColors {
    val ProfitPrimary = Color(0xFF17B877)     // --teal
    val ProfitBright = Color(0xFF36D996)
    val ProfitSoft = Color(0x2417B877)        // rgba(23,184,119,0.14)
    val ProfitBorder = Color(0x5717B877)      // rgba(23,184,119,0.34)

    val LossPrimary = Color(0xFFE50914)       // --loss-red-solid
    val LossBright = Color(0xFFFF5C66)        // --loss-red
    val LossSoft = Color(0x24E50914)          // rgba(229,9,20,0.14)
    val LossBorder = Color(0x57E50914)        // rgba(229,9,20,0.34)

    val Amber = Color(0xFFF5A623)             // --amber
    val AmberSoft = Color(0x24F5A623)
    val AmberBorder = Color(0x57F5A623)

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
    val accentText: Color,
    val softGlow: Color,
    val borderAccent: Color
) {
    RED(
        apiKey = "red",
        label = "Red",
        primary = Color(0xFFE50914),
        accentText = Color(0xFFFF5C66),
        softGlow = Color(0x1FE50914),     // rgba(229,9,20,0.12)
        borderAccent = Color(0x57E50914)  // rgba(229,9,20,0.34)
    ),
    GREEN(
        apiKey = "green",
        label = "Green",
        primary = Color(0xFF17B877),
        accentText = Color(0xFF4AE0A3),
        softGlow = Color(0x2117B877),     // rgba(23,184,119,0.13)
        borderAccent = Color(0x5717B877)  // rgba(23,184,119,0.34)
    ),
    GREY(
        apiKey = "grey",
        label = "Grey",
        primary = Color(0xFF949CAF),
        accentText = Color(0xFFCFD5E0),
        softGlow = Color(0x24949CAF),     // rgba(148,156,175,0.14)
        borderAccent = Color(0x57949CAF)  // rgba(148,156,175,0.34)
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
    val accentText: Color = AccentTheme.RED.accentText,
    val accentGlow: Color = AccentTheme.RED.softGlow,
    val accentBorder: Color = AccentTheme.RED.borderAccent
)

val LocalTJPalette = staticCompositionLocalOf { TradersJourneyPalette() }

private val TJTypography = Typography(
    headlineLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, letterSpacing = (-0.5).sp, color = CarbonColors.TextPrimary),
    headlineMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = (-0.3).sp, color = CarbonColors.TextPrimary),
    titleMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = CarbonColors.TextPrimary),
    bodyLarge = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 14.sp, color = CarbonColors.TextPrimary),
    bodyMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Normal, fontSize = 13.sp, color = CarbonColors.TextSecondary),
    labelMedium = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = CarbonColors.TextSecondary),
    labelSmall = TextStyle(fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, fontSize = 10.sp, letterSpacing = 0.2.sp, color = CarbonColors.TextMuted)
)

@Composable
fun TradersJourneyTheme(
    accentTheme: AccentTheme = AccentTheme.RED,
    content: @Composable () -> Unit
) {
    val palette = TradersJourneyPalette(
        accentTheme = accentTheme,
        accent = accentTheme.primary,
        accentText = accentTheme.accentText,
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
