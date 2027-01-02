package com.tradersjourney.app.core.domain

import java.math.BigDecimal
import java.math.RoundingMode

object TradeCalculations {
    fun applyPnlSign(rawAmount: String, isProfit: Boolean): String {
        val stripped = rawAmount.trim().replace(",", "").replace("$", "").replace("+", "").replace("-", "")
        val parsed = stripped.toBigDecimalOrNull() ?: return "0.00"
        val scaled = parsed.abs().setScale(2, RoundingMode.HALF_UP)
        if (scaled.compareTo(BigDecimal.ZERO) == 0) return "0.00"
        return if (isProfit) scaled.toPlainString() else "-${scaled.toPlainString()}"
    }

    fun parsePnlOrNull(raw: String?): BigDecimal? {
        if (raw.isNullOrBlank()) return null
        val cleaned = raw.trim().replace(",", "").replace("$", "").replace("+", "")
        return cleaned.toBigDecimalOrNull()
    }

    fun formatSignedCurrency(raw: String?, symbol: String = "$"): String {
        val v = parsePnlOrNull(raw) ?: BigDecimal.ZERO
        val scaled = v.setScale(2, RoundingMode.HALF_UP)
        return when {
            scaled > BigDecimal.ZERO -> "+$symbol${scaled.toPlainString()}"
            scaled < BigDecimal.ZERO -> "-$symbol${scaled.abs().toPlainString()}"
            else -> "${symbol}0.00"
        }
    }

    fun isPositive(raw: String?): Boolean = (parsePnlOrNull(raw) ?: BigDecimal.ZERO) > BigDecimal.ZERO
    fun isNegative(raw: String?): Boolean = (parsePnlOrNull(raw) ?: BigDecimal.ZERO) < BigDecimal.ZERO
}
