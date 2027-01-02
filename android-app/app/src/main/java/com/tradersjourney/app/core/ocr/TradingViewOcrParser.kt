package com.tradersjourney.app.core.ocr

import com.tradersjourney.app.core.domain.PairClassifier
import java.math.BigDecimal

data class RightAxisBox(
    val color: AxisBoxColor,
    val price: String,
    val y: Float
)

enum class AxisBoxColor { GREY, GREEN, RED }

data class ParsedOcrTrade(
    val pair: String? = null,
    val assetClass: String? = null,
    val side: String? = null,
    val lots: String? = null,
    val entry: String? = null,
    val exit: String? = null,
    val sl: String? = null,
    val tp: String? = null,
    val pnl: String? = null,
    val date: String? = null,
    val time: String? = null,
    val confidence: Double = 0.0,
    val detectedFields: List<String> = emptyList()
)

object TradingViewOcrParser {
    private val pairRegex = Regex("\\b([A-Z]{3}/[A-Z]{3}|XAU/USD|XAUUSD|XAG/USD|XAGUSD|USOIL|UKOIL|WTI|BRENT|BTC/USD|BTCUSD|ETH/USD|ETHUSD|NAS100|US30|SPX500)\\b", RegexOption.IGNORE_CASE)
    private val sideRegex = Regex("\\b(BUY|SELL|LONG|SHORT)\\b", RegexOption.IGNORE_CASE)
    private val lotRegex = Regex("(?:LOT|LOTS|QTY|SIZE|VOL)[:\\s=]+([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val entryRegex = Regex("(?:ENTRY|OPEN|AVG)[:\\s=]+([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val exitRegex = Regex("(?:EXIT|CLOSE)[:\\s=]+([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val slRegex = Regex("(?:SL|STOP\\s*LOSS)[:\\s=]+([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val tpRegex = Regex("(?:TP|TAKE\\s*PROFIT)[:\\s=]+([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val pnlRegex = Regex("(?:P&L|PNL|PROFIT|RESULT)[:\\s=]+([+-]?\\$?\\s*[0-9]+(?:,[0-9]{3})*(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE)
    private val dateRegex = Regex("\\b(\\d{4}-\\d{2}-\\d{2})\\b")
    private val timeRegex = Regex("\\b([01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?\\b")

    fun parse(
        rawText: String = "",
        axisBoxes: List<RightAxisBox> = emptyList(),
        isProfitOutcome: Boolean? = null
    ): ParsedOcrTrade {
        val detected = mutableListOf<String>()
        var entry = entryRegex.find(rawText)?.groupValues?.get(1)
        var exit = exitRegex.find(rawText)?.groupValues?.get(1)
        var sl = slRegex.find(rawText)?.groupValues?.get(1)
        var tp = tpRegex.find(rawText)?.groupValues?.get(1)
        var side = sideRegex.find(rawText)?.groupValues?.get(1)?.uppercase()?.let {
            if (it == "LONG") "BUY" else if (it == "SHORT") "SELL" else it
        }

        val greyBox = axisBoxes.firstOrNull { it.color == AxisBoxColor.GREY }
        val greenBox = axisBoxes.firstOrNull { it.color == AxisBoxColor.GREEN }
        val redBox = axisBoxes.firstOrNull { it.color == AxisBoxColor.RED }

        if (greyBox != null) entry = greyBox.price
        if (greenBox != null) tp = greenBox.price
        if (redBox != null) sl = redBox.price

        if (greenBox != null && redBox != null) {
            val greenPrice = greenBox.price.toBigDecimalOrNull()
            val redPrice = redBox.price.toBigDecimalOrNull()
            side = when {
                greenPrice != null && redPrice != null -> if (greenPrice > redPrice) "BUY" else "SELL"
                else -> if (greenBox.y < redBox.y) "BUY" else "SELL"
            }
        }

        val rawPnl = pnlRegex.find(rawText)?.groupValues?.get(1)?.replace("$", "")?.replace(",", "")?.replace(" ", "")
        val pnlDecimal = rawPnl?.toBigDecimalOrNull()
        val inferredProfit = isProfitOutcome ?: pnlDecimal?.let { it >= BigDecimal.ZERO }

        if (exit == null && inferredProfit != null) {
            exit = if (inferredProfit) tp else sl
        }

        val rawPair = pairRegex.find(rawText)?.groupValues?.get(1)
        val classified = rawPair?.let { PairClassifier.classify(it) }
        val lots = lotRegex.find(rawText)?.groupValues?.get(1)
        val date = dateRegex.find(rawText)?.groupValues?.get(1)
        val time = timeRegex.find(rawText)?.value

        if (classified != null) detected.add("pair")
        if (side != null) detected.add("side")
        if (lots != null) detected.add("lots")
        if (entry != null) detected.add("entry")
        if (exit != null) detected.add("exit")
        if (sl != null) detected.add("sl")
        if (tp != null) detected.add("tp")
        if (rawPnl != null) detected.add("pnl")
        if (date != null) detected.add("date")
        if (time != null) detected.add("time")

        val confidence = (detected.size / 8.0).coerceAtMost(1.0)
        return ParsedOcrTrade(
            pair = classified?.symbol,
            assetClass = classified?.assetClass?.apiName,
            side = side,
            lots = lots,
            entry = entry,
            exit = exit,
            sl = sl,
            tp = tp,
            pnl = rawPnl,
            date = date,
            time = time,
            confidence = confidence,
            detectedFields = detected
        )
    }
}
