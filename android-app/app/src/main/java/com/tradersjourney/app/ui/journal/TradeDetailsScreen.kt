package com.tradersjourney.app.ui.journal

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.Rounded.ArrowBack, contentDescription = "Back", tint = CarbonColors.TextPrimary)
            }
            Text("Trade Details", color = CarbonColors.TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        }

        CarbonCard {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PairIcon(symbol = pair.symbol, assetClass = pair.assetClass, size = 34.dp)
                    Column {
                        Text(pair.displayWithBadge, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(trade.side.uppercase(), color = if (trade.side.equals("sell", true)) SemanticColors.LossBright else SemanticColors.ProfitBright, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Text(
                    TradeCalculations.formatSignedCurrency(trade.realizedPnl),
                    color = if (isLoss) SemanticColors.LossBright else SemanticColors.ProfitBright,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        CarbonCard {
            DetailRow("Entry Price", trade.entryPrice ?: "-")
            DetailRow("Exit Price", trade.exitPrice ?: "-")
            DetailRow("Stop Loss (SL)", trade.stopLoss ?: "-")
            DetailRow("Take Profit (TP)", trade.takeProfit ?: "-")
            DetailRow("Lot Size", trade.lots ?: "-")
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
                Text("Attached Screenshot", color = CarbonColors.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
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
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = CarbonColors.TextSecondary, fontSize = 13.sp)
        Text(value, color = CarbonColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}
