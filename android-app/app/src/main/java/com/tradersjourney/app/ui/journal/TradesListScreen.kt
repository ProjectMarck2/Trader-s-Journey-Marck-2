package com.tradersjourney.app.ui.journal

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.PairClassifier
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.CarbonCard
import com.tradersjourney.app.core.ui.components.PairIcon

@Composable
fun TradesListScreen(
    viewModel: JournalViewModel,
    onOpenTradeDetails: (TradeDto) -> Unit
) {
    val state by viewModel.state.collectAsState()
    val palette = LocalTJPalette.current
    var pairFilter by remember { mutableStateOf("ALL") }

    val pairs = remember(state.trades) {
        listOf("ALL") + state.trades.mapNotNull { it.symbol }.distinct().sorted()
    }
    val filtered = remember(state.trades, pairFilter) {
        if (pairFilter == "ALL") state.trades else state.trades.filter { it.symbol == pairFilter }
    }

    val listState = rememberLazyListState()
    val snapBehavior = rememberSnapFlingBehavior(lazyListState = listState)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            pairs.take(4).forEach { p ->
                FilterChip(
                    selected = pairFilter == p,
                    onClick = { pairFilter = p },
                    label = { Text(p, fontSize = 11.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = palette.accent,
                        selectedLabelColor = Color.White,
                        containerColor = CarbonColors.Card,
                        labelColor = CarbonColors.TextSecondary
                    )
                )
            }
        }

        if (filtered.isEmpty()) {
            Column(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("No trades match this filter.", color = CarbonColors.TextMuted, fontSize = 14.sp)
            }
        } else {
            // Vertical stacked card list with scroll-snap centering 1st & last cards
            LazyColumn(
                state = listState,
                flingBehavior = snapBehavior,
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 32.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(filtered, key = { it.id }) { trade ->
                    val pair = PairClassifier.classify(trade.symbol ?: "EUR/USD")
                    val isLoss = TradeCalculations.isNegative(trade.realizedPnl)
                    CarbonCard(
                        modifier = Modifier.clickable { onOpenTradeDetails(trade) },
                        borderColor = if (isLoss) SemanticColors.LossPrimary.copy(alpha = 0.4f) else SemanticColors.ProfitPrimary.copy(alpha = 0.4f)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 30.dp)
                                Column {
                                    Text(pair.displayWithBadge, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                    Text(
                                        "${trade.side.uppercase()} • ${trade.lots ?: "0"} lots",
                                        color = CarbonColors.TextSecondary,
                                        fontSize = 12.sp
                                    )
                                }
                            }
                            Text(
                                TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                                color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Entry: ${trade.entryPrice ?: "-"}", color = CarbonColors.TextMuted, fontSize = 11.sp)
                            Text("Exit: ${trade.exitPrice ?: "-"}", color = CarbonColors.TextMuted, fontSize = 11.sp)
                            Text((trade.closedAt ?: trade.openedAt ?: "").take(10), color = CarbonColors.TextMuted, fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}
