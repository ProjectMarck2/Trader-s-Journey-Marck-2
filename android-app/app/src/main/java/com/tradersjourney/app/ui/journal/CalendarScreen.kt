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
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.text.style.TextAlign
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

private val DOW_LABELS = listOf("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")

@Composable
fun CalendarScreen(
    viewModel: JournalViewModel,
    onOpenTradeDetails: (TradeDto) -> Unit
) {
    val state by viewModel.state.collectAsState()
    val palette = LocalTJPalette.current
    var selectedDate by remember { mutableStateOf<String?>(null) }

    val ym = YearMonth.of(state.year, state.month)
    val firstDayOffset = ym.atDay(1).dayOfWeek.value % 7 // Sunday = 0
    val daysMap = remember(state.calendar) {
        state.calendar?.days?.associateBy { it.date } ?: emptyMap()
    }
    val gridSlots: List<Int?> = List(firstDayOffset) { null } + (1..ym.lengthOfMonth()).toList()

    val tradesOnSelectedDate = remember(selectedDate, state.trades) {
        if (selectedDate == null) emptyList()
        else state.trades.filter { (it.closedAt ?: it.openedAt ?: "").startsWith(selectedDate!!) }
    }

    val monthPnl = state.calendar?.totalPnl ?: "0"
    val monthLoss = TradeCalculations.isNegative(monthPnl)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .padding(horizontal = 14.dp, vertical = 6.dp)
    ) {
        // Hero Monthly P&L Card (.jrn-pnl-big)
        CarbonCard(
            borderColor = if (monthLoss) SemanticColors.LossBorder else SemanticColors.ProfitBorder,
            contentPadding = 14.dp
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        "${Month.of(state.month).getDisplayName(TextStyle.FULL, Locale.getDefault())} ${state.year} P&L",
                        color = CarbonColors.TextSecondary,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Text(
                        TradeCalculations.formatSignedCurrency(monthPnl),
                        color = if (monthLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                        fontSize = 28.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = (-0.6).sp
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CalendarNavButton(
                        icon = Icons.Rounded.ChevronLeft,
                        contentDescription = "Previous month"
                    ) {
                        val prev = ym.minusMonths(1)
                        viewModel.loadCalendar(prev.year, prev.monthValue)
                    }
                    CalendarNavButton(
                        icon = Icons.Rounded.ChevronRight,
                        contentDescription = "Next month"
                    ) {
                        val next = ym.plusMonths(1)
                        viewModel.loadCalendar(next.year, next.monthValue)
                    }
                }
            }
        }

        Spacer(Modifier.height(10.dp))

        // Day-of-week header (.jrn-dow)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 6.dp)
        ) {
            DOW_LABELS.forEach { dow ->
                Text(
                    text = dow,
                    color = CarbonColors.TextMuted,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.5.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        // Monthly P&L Grid (FIXED semantic Green/Red days)
        LazyVerticalGrid(
            columns = GridCells.Fixed(7),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.weight(1f, fill = false)
        ) {
            items(gridSlots) { day ->
                if (day == null) {
                    Spacer(Modifier.aspectRatio(0.95f))
                } else {
                    val dateKey = "%04d-%02d-%02d".format(state.year, state.month, day)
                    val dto = daysMap[dateKey]
                    val isSelected = selectedDate == dateKey
                    val hasTrades = dto != null && dto.tradeCount > 0
                    val isLossDay = hasTrades && TradeCalculations.isNegative(dto!!.pnl)
                    val bg = when {
                        !hasTrades -> CarbonColors.Card
                        isLossDay -> SemanticColors.LossSoft
                        else -> SemanticColors.ProfitSoft
                    }
                    val border = when {
                        isSelected -> palette.accent
                        isLossDay -> SemanticColors.LossBorder
                        hasTrades -> SemanticColors.ProfitBorder
                        else -> CarbonColors.Border
                    }
                    Surface(
                        modifier = Modifier
                            .aspectRatio(0.92f)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { selectedDate = dateKey },
                        color = bg,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(if (isSelected) 1.5.dp else 1.dp, border)
                    ) {
                        Column(
                            modifier = Modifier.padding(3.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            Text("$day", color = CarbonColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            if (hasTrades) {
                                Text(
                                    "${dto!!.tradeCount}T",
                                    color = if (isLossDay) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }

        // Horizontal Side-Scrolling Trade Card Carousel for selected date
        if (selectedDate != null) {
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Trades on $selectedDate",
                    color = CarbonColors.TextSecondary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    "${tradesOnSelectedDate.size} trade(s)",
                    color = CarbonColors.TextMuted,
                    fontSize = 11.sp
                )
            }
            Spacer(Modifier.height(8.dp))
            if (tradesOnSelectedDate.isEmpty()) {
                CarbonCard(contentPadding = 12.dp) {
                    Text("No trades recorded on this date.", color = CarbonColors.TextMuted, fontSize = 12.5.sp)
                }
            } else {
                val listState = rememberLazyListState()
                val snap = rememberSnapFlingBehavior(lazyListState = listState)
                LazyRow(
                    state = listState,
                    flingBehavior = snap,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(end = 20.dp)
                ) {
                    items(tradesOnSelectedDate) { trade ->
                        val pair = PairClassifier.classify(trade.symbol ?: "EUR/USD")
                        val isLoss = TradeCalculations.isNegative(trade.realizedPnl)
                        CarbonCard(
                            modifier = Modifier.width(268.dp),
                            backgroundColor = CarbonColors.CardVStack,
                            borderColor = if (isLoss) SemanticColors.LossBorder else SemanticColors.ProfitBorder,
                            contentPadding = 14.dp
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                                    PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 28.dp)
                                    Column {
                                        Text(pair.symbol, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                        Text(
                                            "${trade.side.uppercase()} • ${trade.lots ?: "0"} lots",
                                            color = if (trade.side.equals("sell", true)) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                                Text(
                                    TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                                    color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 15.sp
                                )
                            }
                            Spacer(Modifier.height(10.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    "Entry ${trade.entryPrice ?: "-"}  →  Exit ${trade.exitPrice ?: "-"}",
                                    color = CarbonColors.TextMuted,
                                    fontSize = 10.5.sp
                                )
                                Text(
                                    "View Details ›",
                                    color = palette.accentText,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.clickable { onOpenTradeDetails(trade) }
                                )
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun CalendarNavButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    onClick: () -> Unit
) {
    Surface(
        color = CarbonColors.CardElevated,
        shape = RoundedCornerShape(9.dp),
        border = BorderStroke(1.dp, CarbonColors.Border),
        modifier = Modifier
            .size(30.dp)
            .clickable { onClick() }
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = contentDescription, tint = CarbonColors.TextPrimary, modifier = Modifier.size(18.dp))
        }
    }
}
