package com.tradersjourney.app.core.domain

enum class PairAssetClass(val apiName: String, val badgeLabel: String, val iconKey: String) {
    FOREX("FOREX", "(Forex)", "forex"),
    CRYPTO("CRYPTO", "(Crypto)", "crypto"),
    METAL("METAL", "(Metal)", "metal"),
    OIL("OIL", "(Oil)", "oil"),
    INDEX("INDEX", "(Index)", "index"),
    CUSTOM("CUSTOM", "(Custom)", "custom");

    companion object {
        fun fromApi(value: String?): PairAssetClass =
            entries.firstOrNull { it.apiName.equals(value, ignoreCase = true) } ?: CUSTOM
    }
}

data class ClassifiedPair(
    val symbol: String,
    val assetClass: PairAssetClass
) {
    val displayWithBadge: String get() = "$symbol ${assetClass.badgeLabel}"
}

object PairClassifier {
    private val forexCodes = setOf(
        "EUR", "USD", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "SGD", "HKD", "CNH", "INR"
    )
    private val cryptoTokens = setOf(
        "BTC", "ETH", "SOL", "XRP", "BNB", "ADA", "DOGE", "AVAX", "MATIC", "LTC", "LINK", "DOT", "USDT", "USDC"
    )
    private val metalTokens = setOf("XAU", "XAG", "XPT", "XPD", "GOLD", "SILVER")
    private val oilTokens = setOf("USOIL", "UKOIL", "WTI", "BRENT", "XTI", "XBR", "CRUDE", "OIL")
    private val indexTokens = setOf(
        "US30", "NAS100", "NDX", "SPX500", "SPX", "US500", "GER40", "DAX", "UK100", "JP225", "HK50", "NIFTY", "BANKNIFTY"
    )

    val defaultPairs = listOf(
        ClassifiedPair("EUR/USD", PairAssetClass.FOREX),
        ClassifiedPair("GBP/USD", PairAssetClass.FOREX),
        ClassifiedPair("USD/JPY", PairAssetClass.FOREX)
    )

    fun normalize(raw: String): String {
        val cleaned = raw.trim().uppercase().replace(Regex("\\s+"), "")
        if (cleaned.contains("/")) return cleaned
        return if (cleaned.length == 6 && forexCodes.contains(cleaned.substring(0, 3)) && forexCodes.contains(cleaned.substring(3, 6))) {
            "${cleaned.substring(0, 3)}/${cleaned.substring(3, 6)}"
        } else if (cleaned == "XAUUSD" || cleaned == "XAGUSD" || cleaned == "BTCUSD" || cleaned == "ETHUSD") {
            "${cleaned.substring(0, 3)}/${cleaned.substring(3)}"
        } else {
            cleaned
        }
    }

    fun classify(raw: String): ClassifiedPair {
        val symbol = normalize(raw)
        val base = symbol.substringBefore("/")
        val asset = when {
            oilTokens.any { symbol.contains(it) } -> PairAssetClass.OIL
            metalTokens.any { base == it || symbol.startsWith(it) } -> PairAssetClass.METAL
            indexTokens.any { symbol == it || base == it } -> PairAssetClass.INDEX
            cryptoTokens.any { base == it } -> PairAssetClass.CRYPTO
            symbol.contains("/") && symbol.split("/").let { it.size == 2 && forexCodes.contains(it[0]) && forexCodes.contains(it[1]) } -> PairAssetClass.FOREX
            else -> PairAssetClass.CUSTOM
        }
        return ClassifiedPair(symbol, asset)
    }
}
