package com.tradersjourney.app

import com.tradersjourney.app.core.ocr.AxisBoxColor
import com.tradersjourney.app.core.ocr.RightAxisBox
import com.tradersjourney.app.core.ocr.TradingViewOcrParser
import org.junit.Assert.assertEquals
import org.junit.Test

class TradingViewOcrParserTest {
    @Test
    fun buyWhenGreenAboveRedAndProfitExitsAtTp() {
        val parsed = TradingViewOcrParser.parse(
            rawText = "XAUUSD PNL: +250.00",
            axisBoxes = listOf(
                RightAxisBox(AxisBoxColor.GREEN, "2050.00", 100f),
                RightAxisBox(AxisBoxColor.GREY, "2030.00", 200f),
                RightAxisBox(AxisBoxColor.RED, "2020.00", 300f)
            ),
            isProfitOutcome = true
        )
        assertEquals("BUY", parsed.side)
        assertEquals("2030.00", parsed.entry)
        assertEquals("2050.00", parsed.tp)
        assertEquals("2020.00", parsed.sl)
        assertEquals("2050.00", parsed.exit)
        assertEquals("+250.00", parsed.pnl)
    }

    @Test
    fun sellWhenRedAboveGreenAndLossExitsAtSl() {
        val parsed = TradingViewOcrParser.parse(
            rawText = "EUR/USD PNL: -120.50",
            axisBoxes = listOf(
                RightAxisBox(AxisBoxColor.RED, "1.1050", 100f),
                RightAxisBox(AxisBoxColor.GREY, "1.1000", 200f),
                RightAxisBox(AxisBoxColor.GREEN, "1.0900", 300f)
            ),
            isProfitOutcome = false
        )
        assertEquals("SELL", parsed.side)
        assertEquals("1.1050", parsed.exit)
        assertEquals("-120.50", parsed.pnl)
    }
}
