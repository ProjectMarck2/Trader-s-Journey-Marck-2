package com.tradersjourney.app.ui.journal

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.CarbonCard
import com.tradersjourney.app.core.ui.components.EquityCurveChart
import com.tradersjourney.app.core.ui.components.ProfitByPairBarChart
import com.tradersjourney.app.core.ui.components.WinLossDonutChart

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PerformanceHubScreen(viewModel: JournalViewModel) {
    val state by viewModel.state.collectAsState()
    val palette = LocalTJPalette.current
    val perf = state.performance
    var drillDownTitle by remember { mutableStateOf<String?>(null) }
    var drillDownDetail by remember { mutableStateOf("") }

    val periods = listOf("daily", "weekly", "monthly", "yearly")
    val drillDowns = listOf(
        "Net P&L" to TradeCalculations.formatSignedCurrency(perf?.netPnl),
        "Win Rate" to "${perf?.winRate ?: "0"}%",
        "Profit Factor" to (perf?.profitFactor ?: "0"),
        "Avg Win" to TradeCalculations.formatSignedCurrency(perf?.avgWin),
        "Avg Loss" to TradeCalculations.formatSignedCurrency(perf?.avgLoss),
        "Max Drawdown" to TradeCalculations.formatSignedCurrency(perf?.maxDrawdown),
        "Best Day" to TradeCalculations.formatSignedCurrency(perf?.bestDay),
        "Worst Day" to TradeCalculations.formatSignedCurrency(perf?.worstDay),
        "Total Trades" to "${perf?.totalTrades ?: 0}"
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Period Snapshots selector
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            periods.forEach { p ->
                FilterChip(
                    selected = state.performancePeriod == p,
                    onClick = { viewModel.loadPerformance(p) },
                    label = { Text(p.replaceFirstChar { it.uppercase() }, fontSize = 11.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = palette.accent,
                        selectedLabelColor = Color.White,
                        containerColor = CarbonColors.Card,
                        labelColor = CarbonColors.TextSecondary
                    )
                )
            }
        }

        // Chart 1: Equity Curve
        CarbonCard {
            Text("Equity Curve", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(6.dp))
            EquityCurveChart(points = perf?.equityCurve ?: emptyList())
        }

        // Chart 2: Win vs Loss Donut
        CarbonCard {
            Text("Win vs Loss", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(10.dp))
            WinLossDonutChart(wins = perf?.wins ?: 0, losses = perf?.losses ?: 0)
        }

        // Chart 3: Profit by Pair Bar
        CarbonCard {
            Text("Profit by Pair", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(10.dp))
            ProfitByPairBarChart(items = perf?.byPair ?: emptyList())
        }

        // 9 Drill-Down Metric Views
        Text("Detailed Metrics (Tap to Inspect)", color = CarbonColors.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            maxItemsInEachRow = 3
        ) {
            drillDowns.forEach { (title, value) ->
                val color = when (title) {
                    "Worst Day", "Max Drawdown", "Avg Loss" -> SemanticColors.LossBright
                    "Best Day", "Avg Win" -> SemanticColors.ProfitBright
                    else -> CarbonColors.TextPrimary
                }
                CarbonCard(
                    modifier = Modifier
                        .weight(1f)
                        .clickable {
                            drillDownTitle = title
                            drillDownDetail = "Period: ${state.performancePeriod.replaceFirstChar { it.uppercase() }}\nValue: $value\nTotal Trades: ${perf?.totalTrades ?: 0}"
                        }
                ) {
                    Text(title, color = CarbonColors.TextMuted, fontSize = 10.sp)
                    Spacer(Modifier.height(4.dp))
                    Text(value, color = color, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
            }
        }
        Spacer(Modifier.height(16.dp))
    }

    if (drillDownTitle != null) {
        AlertDialog(
            onDismissRequest = { drillDownTitle = null },
            containerColor = CarbonColors.Card,
            title = { Text(drillDownTitle!!, color = CarbonColors.TextPrimary) },
            text = { Text(drillDownDetail, color = CarbonColors.TextSecondary, fontSize = 14.sp) },
            confirmButton = {
                TextButton(onClick = { drillDownTitle = null }) {
                    Text("Close", color = palette.accent)
                }
            }
        )
    }
}
