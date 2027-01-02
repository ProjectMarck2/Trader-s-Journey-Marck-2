package com.tradersjourney.app.ui.journal

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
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
import kotlin.math.abs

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

    val centerIndex by remember {
        derivedStateOf {
            val layout = listState.layoutInfo
            val centerY = layout.viewportStartOffset + layout.viewportEndOffset / 2
            layout.visibleItemsInfo.minByOrNull { abs((it.offset + it.size / 2) - centerY) }?.index ?: 0
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
    ) {
        LazyRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(pairs) { p ->
                FilterChip(
                    selected = pairFilter == p,
                    onClick = { pairFilter = p },
                    label = { Text(p, fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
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
            // Vertical scroll-snap card stack with symmetric top/bottom centering spacers (.jrn-vstack-spacer)
            BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
                val verticalCenterPadding = (maxHeight / 2 - 58.dp).coerceAtLeast(140.dp)
                LazyColumn(
                    state = listState,
                    flingBehavior = snapBehavior,
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = verticalCenterPadding),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    itemsIndexed(filtered, key = { _, t -> t.id }) { idx, trade ->
                        val isFocused = idx == centerIndex
                        val pair = PairClassifier.classify(trade.symbol ?: "EUR/USD")
                        val isLoss = TradeCalculations.isNegative(trade.realizedPnl)

                        CarbonCard(
                            modifier = Modifier
                                .graphicsLayer {
                                    val targetScale = if (isFocused) 1f else 0.96f
                                    scaleX = targetScale
                                    scaleY = targetScale
                                    alpha = if (isFocused) 1f else 0.72f
                                }
                                .clickable { onOpenTradeDetails(trade) },
                            backgroundColor = CarbonColors.CardVStack,
                            borderColor = when {
                                isFocused && isLoss -> SemanticColors.LossBorder
                                isFocused -> SemanticColors.ProfitBorder
                                else -> CarbonColors.BorderStrong
                            },
                            contentPadding = 15.dp
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 32.dp)
                                    Column {
                                        Text(pair.displayWithBadge, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                        Text(
                                            "${trade.side.uppercase()} • ${trade.lots ?: "0"} lots",
                                            color = if (trade.side.equals("sell", true)) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                                Text(
                                    TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                                    color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 16.sp
                                )
                            }
                            Spacer(Modifier.height(10.dp))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Entry ${trade.entryPrice ?: "-"}", color = CarbonColors.TextMuted, fontSize = 11.sp)
                                Text("Exit ${trade.exitPrice ?: "-"}", color = CarbonColors.TextMuted, fontSize = 11.sp)
                                Text((trade.closedAt ?: trade.openedAt ?: "").take(10), color = CarbonColors.TextMuted, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}
