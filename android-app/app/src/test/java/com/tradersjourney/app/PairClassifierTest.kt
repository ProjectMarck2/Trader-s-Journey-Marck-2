package com.tradersjourney.app

import com.tradersjourney.app.core.domain.PairAssetClass
import com.tradersjourney.app.core.domain.PairClassifier
import org.junit.Assert.assertEquals
import org.junit.Test

class PairClassifierTest {
    @Test
    fun classifiesForexAndNormalizes() {
        val res = PairClassifier.classify("eurusd")
        assertEquals("EUR/USD", res.symbol)
        assertEquals(PairAssetClass.FOREX, res.assetClass)
        assertEquals("EUR/USD (Forex)", res.displayWithBadge)
    }

    @Test
    fun classifiesMetalCryptoOilIndex() {
        assertEquals(PairAssetClass.METAL, PairClassifier.classify("XAUUSD").assetClass)
        assertEquals(PairAssetClass.CRYPTO, PairClassifier.classify("BTC/USD").assetClass)
        assertEquals(PairAssetClass.OIL, PairClassifier.classify("USOIL").assetClass)
        assertEquals(PairAssetClass.INDEX, PairClassifier.classify("NAS100").assetClass)
    }
}
