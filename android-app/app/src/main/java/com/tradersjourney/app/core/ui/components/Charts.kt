package com.tradersjourney.app.core.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.network.EquityPointDto
import com.tradersjourney.app.core.network.PairProfitDto
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
import kotlin.math.abs

/**
 * Equity Curve / Risk Trend Line Chart.
 */
@Composable
fun EquityCurveChart(
    points: List<EquityPointDto>,
    modifier: Modifier = Modifier,
    lineColor: Color = LocalTJPalette.current.accent
) {
    val values = points.mapNotNull { it.equity.toFloatOrNull() }
    if (values.size < 2) {
        Box(
            modifier = modifier
                .fillMaxWidth()
                .height(140.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(CarbonColors.Surface),
            contentAlignment = Alignment.Center
        ) {
            Text("Not enough data points yet", color = CarbonColors.TextMuted, fontSize = 12.sp)
        }
        return
    }
    val min = values.minOrNull() ?: 0f
    val max = values.maxOrNull() ?: 1f
    val span = (max - min).takeIf { it > 0f } ?: 1f

    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(160.dp)
            .padding(vertical = 8.dp)
    ) {
        val stepX = size.width / (values.size - 1)
        val path = Path()
        val fill = Path()
        values.forEachIndexed { idx, v ->
            val x = idx * stepX
            val y = size.height - ((v - min) / span) * (size.height * 0.85f) - size.height * 0.08f
            if (idx == 0) {
                path.moveTo(x, y)
                fill.moveTo(x, size.height)
                fill.lineTo(x, y)
            } else {
                path.lineTo(x, y)
                fill.lineTo(x, y)
            }
            if (idx == values.lastIndex) {
                fill.lineTo(x, size.height)
                fill.close()
            }
        }
        drawPath(
            path = fill,
            brush = Brush.verticalGradient(
                listOf(lineColor.copy(alpha = 0.28f), Color.Transparent)
            )
        )
        drawPath(
            path = path,
            color = lineColor,
            style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
        )
    }
}

/**
 * Win vs Loss Donut Chart — ALWAYS fixed Green (Win) & Red (Loss).
 */
@Composable
fun WinLossDonutChart(
    wins: Int,
    losses: Int,
    modifier: Modifier = Modifier
) {
    val total = (wins + losses).coerceAtLeast(1)
    val winSweep = (wins.toFloat() / total) * 360f
    val lossSweep = 360f - winSweep

    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(20.dp)
    ) {
        Canvas(modifier = Modifier.height(110.dp).width(110.dp)) {
            val stroke = 16.dp.toPx()
            val inset = stroke / 2f
            val arcSize = Size(size.width - stroke, size.height - stroke)
            if (wins == 0 && losses == 0) {
                drawArc(
                    color = CarbonColors.CardElevated,
                    startAngle = 0f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = arcSize,
                    style = Stroke(width = stroke)
                )
            } else {
                drawArc(
                    color = SemanticColors.ProfitPrimary,
                    startAngle = -90f,
                    sweepAngle = winSweep,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = arcSize,
                    style = Stroke(width = stroke, cap = StrokeCap.Butt)
                )
                drawArc(
                    color = SemanticColors.LossPrimary,
                    startAngle = -90f + winSweep,
                    sweepAngle = lossSweep,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = arcSize,
                    style = Stroke(width = stroke, cap = StrokeCap.Butt)
                )
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val pct = if (wins + losses == 0) 0 else (wins * 100) / (wins + losses)
            Text("$pct% Win Rate", color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text("Wins: $wins", color = SemanticColors.ProfitBright, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            Text("Losses: $losses", color = SemanticColors.LossBright, fontSize = 13.sp, fontWeight = FontWeight.Medium)
        }
    }
}

/**
 * Profit by Pair horizontal bar chart — fixed Green (profit) / Red (loss).
 */
@Composable
fun ProfitByPairBarChart(
    items: List<PairProfitDto>,
    modifier: Modifier = Modifier
) {
    if (items.isEmpty()) {
        Text("No closed pair data yet", color = CarbonColors.TextMuted, fontSize = 12.sp)
        return
    }
    val maxAbs = items.maxOfOrNull { abs(it.pnl.toDoubleOrNull() ?: 0.0) }?.takeIf { it > 0.0 } ?: 1.0
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items.forEach { item ->
            val v = item.pnl.toDoubleOrNull() ?: 0.0
            val fraction = (abs(v) / maxAbs).toFloat().coerceIn(0.04f, 1f)
            val color = if (v >= 0.0) SemanticColors.ProfitPrimary else SemanticColors.LossPrimary
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(item.symbol, color = CarbonColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    Text(
                        TradeCalculations.formatSignedCurrency(item.pnl),
                        color = if (v >= 0.0) SemanticColors.ProfitBright else SemanticColors.LossBright,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(CarbonColors.Surface)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(fraction)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(4.dp))
                            .background(color)
                    )
                }
            }
        }
    }
}

/**
 * Fixed Risk Overview gradient bar: ALWAYS Green -> Amber -> Red.
 */
@Composable
fun RiskExposureGradientBar(
    exposureFraction: Float,
    modifier: Modifier = Modifier
) {
    val clamped = exposureFraction.coerceIn(0f, 1f)
    Column(modifier = modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(12.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(Brush.horizontalGradient(SemanticColors.RiskBarStops))
        ) {
            // Subtle white indicator pin at current exposure
            Box(
                modifier = Modifier
                    .fillMaxWidth(clamped)
                    .fillMaxHeight(),
                contentAlignment = Alignment.CenterEnd
            ) {
                Box(
                    modifier = Modifier
                        .width(4.dp)
                        .height(12.dp)
                        .background(Color.White)
                )
            }
        }
        Spacer(Modifier.height(4.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Low", color = SemanticColors.ProfitBright, fontSize = 10.sp)
            Text("Moderate", color = SemanticColors.Amber, fontSize = 10.sp)
            Text("High Risk", color = SemanticColors.LossBright, fontSize = 10.sp)
        }
    }
}
