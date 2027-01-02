package com.tradersjourney.app.core.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tradersjourney.app.core.domain.PairAssetClass

/**
 * TradingView-style vector icons drawn cleanly with Compose Canvas:
 * - METAL: Gold / Silver bullion bar
 * - OIL: Dark amber/slate droplet
 * - CRYPTO: Coin badge
 * - INDEX: Mini rising line chart badge
 * - FOREX: Overlapping base/quote flag circles
 */
@Composable
fun PairIcon(
    symbol: String,
    assetClass: PairAssetClass,
    modifier: Modifier = Modifier,
    size: Dp = 28.dp
) {
    val upper = symbol.uppercase()
    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        when (assetClass) {
            PairAssetClass.METAL -> {
                val isSilver = upper.startsWith("XAG") || upper.contains("SILVER")
                val top = if (isSilver) Color(0xFFE2E8F0) else Color(0xFFFDE047)
                val bot = if (isSilver) Color(0xFF94A3B8) else Color(0xFFD97706)
                drawRoundRect(color = Color(0xFF1E2228), cornerRadius = CornerRadius(w * 0.25f))
                val bar = Path().apply {
                    moveTo(w * 0.26f, h * 0.34f)
                    lineTo(w * 0.74f, h * 0.34f)
                    lineTo(w * 0.84f, h * 0.70f)
                    lineTo(w * 0.16f, h * 0.70f)
                    close()
                }
                drawPath(bar, brush = Brush.verticalGradient(listOf(top, bot)))
            }
            PairAssetClass.OIL -> {
                drawRoundRect(color = Color(0xFF1E2228), cornerRadius = CornerRadius(w * 0.25f))
                val drop = Path().apply {
                    moveTo(w * 0.50f, h * 0.18f)
                    cubicTo(w * 0.76f, h * 0.52f, w * 0.78f, h * 0.80f, w * 0.50f, h * 0.82f)
                    cubicTo(w * 0.22f, h * 0.80f, w * 0.24f, h * 0.52f, w * 0.50f, h * 0.18f)
                    close()
                }
                drawPath(drop, brush = Brush.verticalGradient(listOf(Color(0xFF475569), Color(0xFF0F172A))))
                drawCircle(color = Color(0xFFF59E0B), radius = w * 0.08f, center = Offset(w * 0.42f, h * 0.62f))
            }
            PairAssetClass.CRYPTO -> {
                val coinColor = when {
                    upper.startsWith("BTC") -> Color(0xFFF7931A)
                    upper.startsWith("ETH") -> Color(0xFF627EEA)
                    upper.startsWith("SOL") -> Color(0xFF14F195)
                    else -> Color(0xFF8B5CF6)
                }
                drawCircle(color = coinColor, radius = w * 0.46f)
                drawCircle(
                    color = Color.White.copy(alpha = 0.25f),
                    radius = w * 0.34f,
                    style = Stroke(width = w * 0.06f)
                )
            }
            PairAssetClass.INDEX -> {
                drawRoundRect(color = Color(0xFF182230), cornerRadius = CornerRadius(w * 0.25f))
                val line = Path().apply {
                    moveTo(w * 0.18f, h * 0.70f)
                    lineTo(w * 0.38f, h * 0.52f)
                    lineTo(w * 0.56f, h * 0.60f)
                    lineTo(w * 0.82f, h * 0.28f)
                }
                drawPath(
                    line,
                    color = Color(0xFF38BDF8),
                    style = Stroke(width = w * 0.10f, cap = StrokeCap.Round)
                )
            }
            PairAssetClass.FOREX -> {
                val base = upper.substringBefore("/")
                val quote = upper.substringAfter("/", "USD")
                drawCircle(
                    color = currencyColor(base),
                    radius = w * 0.32f,
                    center = Offset(w * 0.34f, h * 0.50f)
                )
                drawCircle(
                    color = Color(0xFF070809),
                    radius = w * 0.35f,
                    center = Offset(w * 0.66f, h * 0.50f)
                )
                drawCircle(
                    color = currencyColor(quote),
                    radius = w * 0.32f,
                    center = Offset(w * 0.66f, h * 0.50f)
                )
            }
            PairAssetClass.CUSTOM -> {
                drawRoundRect(color = Color(0xFF252932), cornerRadius = CornerRadius(w * 0.25f))
                drawRect(
                    color = Color(0xFF949CAF),
                    topLeft = Offset(w * 0.30f, h * 0.30f),
                    size = Size(w * 0.40f, h * 0.40f)
                )
            }
        }
    }
}

private fun currencyColor(code: String): Color = when (code) {
    "EUR" -> Color(0xFF1D4ED8)
    "USD" -> Color(0xFFDC2626)
    "GBP" -> Color(0xFF4338CA)
    "JPY" -> Color(0xFFE11D48)
    "AUD" -> Color(0xFF0284C7)
    "CAD" -> Color(0xFFEF4444)
    "CHF" -> Color(0xFFB91C1C)
    "NZD" -> Color(0xFF0F766E)
    "INR" -> Color(0xFFF97316)
    else -> Color(0xFF64748B)
}
