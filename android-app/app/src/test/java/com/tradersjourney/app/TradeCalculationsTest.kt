package com.tradersjourney.app

import com.tradersjourney.app.core.domain.TradeCalculations
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TradeCalculationsTest {
    @Test
    fun preservesNegativeSignForLosses() {
        assertEquals("-125.50", TradeCalculations.applyPnlSign("125.50", isProfit = false))
        assertEquals("-125.50", TradeCalculations.applyPnlSign("-125.50", isProfit = false))
        assertEquals("125.50", TradeCalculations.applyPnlSign("-125.50", isProfit = true))
        assertTrue(TradeCalculations.isNegative("-125.50"))
    }

    @Test
    fun formatsSignedCurrency() {
        assertEquals("+$500.00", TradeCalculations.formatSignedCurrency("500"))
        assertEquals("-$84.25", TradeCalculations.formatSignedCurrency("-84.25"))
        assertEquals("$0.00", TradeCalculations.formatSignedCurrency("0"))
    }
}
