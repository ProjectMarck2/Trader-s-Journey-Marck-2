package com.tradersjourney.app.ui.journal

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import java.time.Month
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale

@Composable
fun CalendarScreen(
    viewModel: JournalViewModel,
    onOpenTradeDetails: (TradeDto) -> Unit
) {
    val state by viewModel.state.collectAsState()
    val palette = LocalTJPalette.current
    var selectedDate by remember { mutableStateOf<String?>(null) }

    val ym = YearMonth.of(state.year, state.month)
    val daysMap = remember(state.calendar) {
        state.calendar?.days?.associateBy { it.date } ?: emptyMap()
    }
    val dayNumbers = (1..ym.lengthOfMonth()).toList()
    val tradesOnSelectedDate = remember(selectedDate, state.trades) {
        if (selectedDate == null) emptyList()
        else state.trades.filter { (it.closedAt ?: it.openedAt ?: "").startsWith(selectedDate!!) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .padding(horizontal = 16.dp)
    ) {
        // Month Switcher
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            IconButton(onClick = {
                val prev = ym.minusMonths(1)
                viewModel.loadCalendar(prev.year, prev.monthValue)
            }) {
                Icon(Icons.Rounded.ChevronLeft, contentDescription = "Previous", tint = CarbonColors.TextPrimary)
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    "${Month.of(state.month).getDisplayName(TextStyle.FULL, Locale.getDefault())} ${state.year}",
                    color = CarbonColors.TextPrimary,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold
                )
                val monthPnl = state.calendar?.totalPnl ?: "0"
                Text(
                    TradeCalculations.formatSignedCurrency(monthPnl),
                    color = if (TradeCalculations.isNegative(monthPnl)) SemanticColors.LossBright else SemanticColors.ProfitBright,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            IconButton(onClick = {
                val next = ym.plusMonths(1)
                viewModel.loadCalendar(next.year, next.monthValue)
            }) {
                Icon(Icons.Rounded.ChevronRight, contentDescription = "Next", tint = CarbonColors.TextPrimary)
            }
        }

        Spacer(Modifier.height(8.dp))

        // Monthly P&L Grid (FIXED semantic Green/Red days)
        LazyVerticalGrid(
            columns = GridCells.Fixed(7),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.weight(1f, fill = false)
        ) {
            items(dayNumbers) { day ->
                val dateKey = "%04d-%02d-%02d".format(state.year, state.month, day)
                val dto = daysMap[dateKey]
                val isSelected = selectedDate == dateKey
                val bg = when {
                    dto == null || dto.tradeCount == 0 -> CarbonColors.Card
                    TradeCalculations.isPositive(dto.pnl) -> SemanticColors.ProfitPrimary.copy(alpha = 0.22f)
                    TradeCalculations.isNegative(dto.pnl) -> SemanticColors.LossPrimary.copy(alpha = 0.22f)
                    else -> CarbonColors.CardElevated
                }
                val border = if (isSelected) palette.accent else CarbonColors.Border
                Surface(
                    modifier = Modifier
                        .aspectRatio(0.95f)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { selectedDate = dateKey },
                    color = bg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(if (isSelected) 1.5.dp else 1.dp, border)
                ) {
                    Column(
                        modifier = Modifier.padding(4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Text("$day", color = CarbonColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        if (dto != null && dto.tradeCount > 0) {
                            Text(
                                "${dto.tradeCount}T",
                                color = if (TradeCalculations.isNegative(dto.pnl)) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }

        // Horizontal Side-Scrolling Trade Card Carousel for selected date
        if (selectedDate != null) {
            Spacer(Modifier.height(14.dp))
            Text(
                "Trades on $selectedDate (${tradesOnSelectedDate.size})",
                color = CarbonColors.TextSecondary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium
            )
            Spacer(Modifier.height(8.dp))
            if (tradesOnSelectedDate.isEmpty()) {
                CarbonCard {
                    Text("No trades recorded on this date.", color = CarbonColors.TextMuted, fontSize = 13.sp)
                }
            } else {
                val listState = rememberLazyListState()
                val snap = rememberSnapFlingBehavior(lazyListState = listState)
                LazyRow(
                    state = listState,
                    flingBehavior = snap,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(end = 16.dp)
                ) {
                    items(tradesOnSelectedDate) { trade ->
                        val pair = PairClassifier.classify(trade.symbol ?: "EUR/USD")
                        val isLoss = TradeCalculations.isNegative(trade.realizedPnl)
                        CarbonCard(
                            modifier = Modifier.width(260.dp),
                            borderColor = if (isLoss) SemanticColors.LossPrimary.copy(alpha = 0.45f) else SemanticColors.ProfitPrimary.copy(alpha = 0.45f)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 26.dp)
                                    Column {
                                        Text(pair.symbol, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                        Text(trade.side.uppercase(), color = if (trade.side.equals("sell", true)) SemanticColors.LossBright else SemanticColors.ProfitBright, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                                Text(
                                    TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                                    color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp
                                )
                            }
                            Spacer(Modifier.height(10.dp))
                            Text(
                                "View Details ›",
                                color = palette.accent,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.clickable { onOpenTradeDetails(trade) }
                            )
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}
