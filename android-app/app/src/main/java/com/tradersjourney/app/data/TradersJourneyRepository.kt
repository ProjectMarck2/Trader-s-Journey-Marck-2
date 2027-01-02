package com.tradersjourney.app.data

import com.tradersjourney.app.core.network.AccountDto
import com.tradersjourney.app.core.network.AppPreferencesDto
import com.tradersjourney.app.core.network.AppPreferencesPatchRequest
import com.tradersjourney.app.core.network.AttachScreenshotRequest
import com.tradersjourney.app.core.network.AuthResponse
import com.tradersjourney.app.core.network.CalendarMonthResponse
import com.tradersjourney.app.core.network.CloseTradeRequest
import com.tradersjourney.app.core.network.CreateAccountRequest
import com.tradersjourney.app.core.network.CreateSavedPairRequest
import com.tradersjourney.app.core.network.CreateTradeRequest
import com.tradersjourney.app.core.network.ImportCsvRequest
import com.tradersjourney.app.core.network.ImportResultResponse
import com.tradersjourney.app.core.network.LoginRequest
import com.tradersjourney.app.core.network.PerformanceResponse
import com.tradersjourney.app.core.network.RefreshRequest
import com.tradersjourney.app.core.network.RegisterRequest
import com.tradersjourney.app.core.network.RestoreBackupRequest
import com.tradersjourney.app.core.network.RiskAlertDto
import com.tradersjourney.app.core.network.RiskDashboardResponse
import com.tradersjourney.app.core.network.RiskGuidelineDto
import com.tradersjourney.app.core.network.RuleSettingsDto
import com.tradersjourney.app.core.network.SavedPairDto
import com.tradersjourney.app.core.network.ScreenshotResponse
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.network.TradersJourneyApi
import com.tradersjourney.app.core.storage.PreferencesStore
import com.tradersjourney.app.core.storage.TokenStore
import com.tradersjourney.app.core.theme.AccentTheme

class TradersJourneyRepository(
    private val api: TradersJourneyApi,
    private val tokenStore: TokenStore,
    val preferencesStore: PreferencesStore
) {
    fun isLoggedIn(): Boolean = tokenStore.isLoggedIn()
    fun currentEmail(): String? = tokenStore.userEmail

    suspend fun login(email: String, password: String): Result<AuthResponse> = runCatching {
        val res = api.login(LoginRequest(email.trim(), password))
        tokenStore.saveSession(res.accessToken, res.refreshToken, res.user?.email ?: email.trim())
        ensureAccount()
        res
    }

    suspend fun register(email: String, password: String, displayName: String?): Result<AuthResponse> = runCatching {
        val res = api.register(RegisterRequest(email.trim(), password, displayName?.ifBlank { null }))
        tokenStore.saveSession(res.accessToken, res.refreshToken, res.user?.email ?: email.trim())
        ensureAccount()
        res
    }

    suspend fun logout(): Result<Unit> = runCatching {
        val rt = tokenStore.refreshToken
        if (!rt.isNullOrBlank()) {
            runCatching { api.logout(RefreshRequest(rt)) }
        }
        tokenStore.clear()
    }

    suspend fun ensureAccount(): String {
        tokenStore.activeAccountId?.let { return it }
        val existing = api.getAccounts().items
        val id = if (existing.isNotEmpty()) {
            existing.first().id
        } else {
            api.createAccount(CreateAccountRequest(name = "Main Trading Account", currency = "USD", initialBalance = "10000.00")).id
        }
        tokenStore.activeAccountId = id
        return id
    }

    suspend fun getAccounts(): Result<List<AccountDto>> = runCatching { api.getAccounts().items }

    suspend fun getSavedPairs(): Result<List<SavedPairDto>> = runCatching { api.getSavedPairs().items }
    suspend fun addSavedPair(symbol: String): Result<SavedPairDto> = runCatching { api.addSavedPair(CreateSavedPairRequest(symbol)) }
    suspend fun deleteSavedPair(id: String): Result<Unit> = runCatching { api.deleteSavedPair(id); Unit }

    suspend fun getCalendar(year: Int, month: Int): Result<CalendarMonthResponse> = runCatching { api.getCalendar(year, month) }
    suspend fun getPerformance(period: String): Result<PerformanceResponse> = runCatching { api.getPerformance(period) }

    suspend fun getTrades(): Result<List<TradeDto>> = runCatching {
        val accountId = ensureAccount()
        api.getTrades(accountId).items
    }

    suspend fun createAndCloseTrade(
        symbol: String,
        side: String,
        entryPrice: String,
        stopLoss: String,
        takeProfit: String?,
        exitPrice: String,
        lots: String,
        signedPnl: String,
        notes: String?,
        screenshotBase64: String? = null,
        screenshotMime: String = "image/jpeg",
        ocrRawText: String? = null
    ): Result<TradeDto> = runCatching {
        val accountId = ensureAccount()
        val instruments = api.getInstruments().items
        val inst = instruments.firstOrNull { it.symbol.equals(symbol, ignoreCase = true) }
            ?: instruments.firstOrNull()
            ?: error("No matching instrument found on backend for $symbol")
        val created = api.createTrade(
            accountId = accountId,
            body = CreateTradeRequest(
                instrumentId = inst.id,
                side = side.lowercase(),
                entryPrice = entryPrice,
                stopLoss = stopLoss,
                takeProfit = takeProfit?.ifBlank { null },
                lots = lots,
                notes = notes?.ifBlank { null }
            )
        )
        val closed = api.closeTrade(
            accountId = accountId,
            tradeId = created.id,
            body = CloseTradeRequest(exitPrice = exitPrice, realizedPnl = signedPnl)
        )
        if (!screenshotBase64.isNullOrBlank()) {
            runCatching {
                api.attachScreenshot(
                    tradeId = closed.id,
                    body = AttachScreenshotRequest(
                        mimeType = screenshotMime,
                        imageBase64 = screenshotBase64,
                        ocrRawText = ocrRawText
                    )
                )
            }
        }
        closed
    }

    suspend fun getScreenshot(tradeId: String): Result<ScreenshotResponse> = runCatching { api.getScreenshot(tradeId) }

    suspend fun getRiskDashboard(): Result<RiskDashboardResponse> = runCatching {
        api.getRiskDashboard(ensureAccount())
    }

    suspend fun getRiskAlerts(): Result<List<RiskAlertDto>> = runCatching {
        api.getRiskAlerts(ensureAccount()).items
    }

    suspend fun markAlertRead(alertId: String): Result<Unit> = runCatching {
        api.markAlertRead(ensureAccount(), alertId); Unit
    }

    suspend fun dismissAlert(alertId: String): Result<Unit> = runCatching {
        api.dismissAlert(ensureAccount(), alertId); Unit
    }

    suspend fun getRiskGuidelines(): Result<List<RiskGuidelineDto>> = runCatching {
        api.getRiskGuidelines(ensureAccount()).items
    }

    suspend fun getRuleSettings(): Result<RuleSettingsDto> = runCatching { api.getRuleSettings() }
    suspend fun updateRuleSettings(fields: Map<String, String>): Result<RuleSettingsDto> = runCatching { api.patchRuleSettings(fields) }

    suspend fun getAppPreferences(): Result<AppPreferencesDto> = runCatching {
        val dto = api.getAppPreferences()
        preferencesStore.update(
            accentTheme = AccentTheme.fromApiKey(dto.accentTheme),
            displayCurrency = dto.displayCurrency,
            timezone = dto.timezone,
            appLockEnabled = dto.appLockEnabled
        )
        dto
    }

    suspend fun updateAppPreferences(
        accentTheme: AccentTheme? = null,
        displayCurrency: String? = null,
        timezone: String? = null,
        appLockEnabled: Boolean? = null
    ): Result<AppPreferencesDto> = runCatching {
        val dto = api.patchAppPreferences(
            AppPreferencesPatchRequest(
                accentTheme = accentTheme?.apiKey,
                displayCurrency = displayCurrency,
                timezone = timezone,
                appLockEnabled = appLockEnabled
            )
        )
        preferencesStore.update(
            accentTheme = AccentTheme.fromApiKey(dto.accentTheme),
            displayCurrency = dto.displayCurrency,
            timezone = dto.timezone,
            appLockEnabled = dto.appLockEnabled
        )
        dto
    }

    suspend fun exportJournal(format: String): Result<String> = runCatching {
        api.exportJournal(format).string()
    }

    suspend fun importCsv(csv: String): Result<ImportResultResponse> = runCatching {
        api.importCsv(ImportCsvRequest(accountId = tokenStore.activeAccountId, csv = csv))
    }

    suspend fun restoreBackup(request: RestoreBackupRequest): Result<ImportResultResponse> = runCatching {
        api.restoreBackup(request)
    }
}
