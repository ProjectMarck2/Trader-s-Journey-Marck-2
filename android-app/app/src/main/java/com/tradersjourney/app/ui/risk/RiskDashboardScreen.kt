package com.tradersjourney.app.ui.risk

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.CarbonCard
import com.tradersjourney.app.core.ui.components.EquityCurveChart
import com.tradersjourney.app.core.ui.components.RiskExposureGradientBar
import com.tradersjourney.app.core.ui.components.StatusPill

@Composable
fun RiskDashboardScreen(viewModel: RiskDashboardViewModel) {
    val state by viewModel.state.collectAsState()
    LaunchedEffect(Unit) { viewModel.load() }

    val dash = state.dashboard
    val exposurePct = dash?.exposurePct?.toFloatOrNull() ?: 0f
    val statusColor = when {
        exposurePct >= 75f -> SemanticColors.LossPrimary
        exposurePct >= 45f -> SemanticColors.Amber
        else -> SemanticColors.ProfitPrimary
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        CarbonCard {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Overall Risk Status", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                StatusPill(dash?.overallStatus ?: "Safe", statusColor)
            }
            Spacer(Modifier.height(12.dp))
            RiskExposureGradientBar(exposureFraction = (exposurePct / 100f).coerceIn(0f, 1f))
            Spacer(Modifier.height(12.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                RiskStat("Exposure", "${dash?.exposurePct ?: "0"}%")
                RiskStat("Daily Loss", "${dash?.dailyLossPct ?: "0"}%")
                RiskStat("Drawdown", "${dash?.maxDrawdownPct ?: "0"}%")
            }
        }

        CarbonCard {
            Text("Risk Trend", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(6.dp))
            EquityCurveChart(points = dash?.riskTrend ?: emptyList(), lineColor = SemanticColors.Amber)
        }

        CarbonCard {
            Text("Active Alerts (${state.alerts.size})", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(8.dp))
            if (state.alerts.isEmpty()) {
                Text("No active risk alerts.", color = CarbonColors.TextMuted, fontSize = 13.sp)
            } else {
                state.alerts.forEach { alert ->
                    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(alert.title ?: alert.severity.uppercase(), color = SemanticColors.LossBright, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text(alert.message, color = CarbonColors.TextSecondary, fontSize = 12.sp)
                        }
                        TextButton(onClick = { viewModel.dismissAlert(alert.id) }) {
                            Text("Dismiss", color = CarbonColors.TextMuted, fontSize = 11.sp)
                        }
                    }
                }
            }
        }

        CarbonCard {
            Text("Risk Guidelines", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Spacer(Modifier.height(8.dp))
            if (state.guidelines.isEmpty()) {
                Text("All journal risk rules within nominal thresholds.", color = CarbonColors.TextMuted, fontSize = 13.sp)
            } else {
                state.guidelines.forEach { g ->
                    Column(modifier = Modifier.padding(vertical = 4.dp)) {
                        Text(g.title, color = CarbonColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text(g.description, color = CarbonColors.TextSecondary, fontSize = 12.sp)
                    }
                }
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun RiskStat(label: String, value: String) {
    Column {
        Text(label, color = CarbonColors.TextMuted, fontSize = 11.sp)
        Text(value, color = CarbonColors.TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    }
}
