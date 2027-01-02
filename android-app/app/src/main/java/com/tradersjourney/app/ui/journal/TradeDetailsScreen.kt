package com.tradersjourney.app.ui.journal

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.PairClassifier
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.CarbonCard
import com.tradersjourney.app.core.ui.components.PairIcon

@Composable
fun TradeDetailsScreen(
    trade: TradeDto,
    viewModel: JournalViewModel,
    onBack: () -> Unit
) {
    val state by viewModel.state.collectAsState()
    val pair = PairClassifier.classify(trade.symbol ?: "EUR/USD")
    val isLoss = TradeCalculations.isNegative(trade.realizedPnl)

    LaunchedEffect(trade.id) {
        viewModel.loadScreenshotForTrade(trade.id)
    }

    val decodedBitmap = remember(state.selectedTradeScreenshot) {
        val b64 = state.selectedTradeScreenshot?.imageBase64 ?: return@remember null
        runCatching {
            val bytes = Base64.decode(b64.substringAfter("base64,"), Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }.getOrNull()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Surface(
                color = CarbonColors.CardElevated,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, CarbonColors.Border),
                modifier = Modifier.size(34.dp).clickable { onBack() }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Rounded.ArrowBack, contentDescription = "Back", tint = CarbonColors.TextPrimary, modifier = Modifier.size(18.dp))
                }
            }
            Text("Full Trade Details", color = CarbonColors.TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }

        CarbonCard(
            borderColor = if (isLoss) SemanticColors.LossBorder else SemanticColors.ProfitBorder
        ) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 36.dp)
                    Column {
                        Text(pair.displayWithBadge, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(trade.side.uppercase(), color = if (trade.side.equals("sell", true)) SemanticColors.LossBright else SemanticColors.ProfitBright, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Text(
                    TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                    color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.ExtraBold
                )
            }
        }

        CarbonCard {
            DetailRow("Entry Price", trade.entryPrice ?: "-")
            HorizontalDivider(color = CarbonColors.Divider)
            DetailRow("Exit Price", trade.exitPrice ?: "-")
            HorizontalDivider(color = CarbonColors.Divider)
            DetailRow("Stop Loss (SL)", trade.stopLoss ?: "-")
            HorizontalDivider(color = CarbonColors.Divider)
            DetailRow("Take Profit (TP)", trade.takeProfit ?: "-")
            HorizontalDivider(color = CarbonColors.Divider)
            DetailRow("Lot Size", trade.lots ?: "-")
            HorizontalDivider(color = CarbonColors.Divider)
            DetailRow("Closed At", (trade.closedAt ?: trade.openedAt ?: "-").take(19).replace("T", " "))
        }

        if (!trade.notes.isNullOrBlank()) {
            CarbonCard {
                Text("Notes", color = CarbonColors.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(4.dp))
                Text(trade.notes, color = CarbonColors.TextPrimary, fontSize = 14.sp)
            }
        }

        decodedBitmap?.let { bmp ->
            CarbonCard {
                Text("Attached Chart Screenshot", color = CarbonColors.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "Trade Screenshot",
                    modifier = Modifier.fillMaxWidth().height(220.dp).clip(RoundedCornerShape(10.dp)),
                    contentScale = ContentScale.Fit
                )
            }
        }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = CarbonColors.TextSecondary, fontSize = 13.sp)
        Text(value, color = CarbonColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}
