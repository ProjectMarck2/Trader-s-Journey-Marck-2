package com.tradersjourney.app.core.network

import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface TradersJourneyApi {
    @POST("api/v1/auth/register")
    suspend fun register(@Body body: RegisterRequest): AuthResponse

    @POST("api/v1/auth/login")
    suspend fun login(@Body body: LoginRequest): AuthResponse

    @POST("api/v1/auth/refresh")
    suspend fun refresh(@Body body: RefreshRequest): AuthResponse

    @POST("api/v1/auth/logout")
    suspend fun logout(@Body body: RefreshRequest): Response<Unit>

    @GET("api/v1/me")
    suspend fun getMe(): UserDto

    @GET("api/v1/accounts")
    suspend fun getAccounts(): AccountsListResponse

    @POST("api/v1/accounts")
    suspend fun createAccount(@Body body: CreateAccountRequest): AccountDto

    @GET("api/v1/instruments")
    suspend fun getInstruments(): InstrumentsListResponse

    @GET("api/v1/accounts/{accountId}/trades")
    suspend fun getTrades(@Path("accountId") accountId: String): TradesListResponse

    @POST("api/v1/accounts/{accountId}/trades")
    suspend fun createTrade(@Path("accountId") accountId: String, @Body body: CreateTradeRequest): TradeDto

    @POST("api/v1/accounts/{accountId}/trades/{tradeId}/close")
    suspend fun closeTrade(@Path("accountId") accountId: String, @Path("tradeId") tradeId: String, @Body body: CloseTradeRequest): TradeDto

    @GET("api/v1/instruments/saved")
    suspend fun getSavedPairs(): SavedPairsResponse

    @POST("api/v1/instruments/saved")
    suspend fun addSavedPair(@Body body: CreateSavedPairRequest): SavedPairDto

    @DELETE("api/v1/instruments/saved/{id}")
    suspend fun deleteSavedPair(@Path("id") id: String): Response<Unit>

    @POST("api/v1/journal/ocr-parse")
    suspend fun parseOcr(@Body body: OcrParseRequest): OcrParseResponse

    @POST("api/v1/trades/{tradeId}/screenshot")
    suspend fun attachScreenshot(@Path("tradeId") tradeId: String, @Body body: AttachScreenshotRequest): ScreenshotResponse

    @GET("api/v1/trades/{tradeId}/screenshot")
    suspend fun getScreenshot(@Path("tradeId") tradeId: String): ScreenshotResponse

    @DELETE("api/v1/trades/{tradeId}/screenshot")
    suspend fun deleteScreenshot(@Path("tradeId") tradeId: String): Response<Unit>

    @GET("api/v1/journal/calendar")
    suspend fun getCalendar(@Query("year") year: Int, @Query("month") month: Int): CalendarMonthResponse

    @GET("api/v1/journal/performance")
    suspend fun getPerformance(@Query("period") period: String): PerformanceResponse

    @GET("api/v1/journal/export")
    suspend fun exportJournal(@Query("format") format: String): ResponseBody

    @POST("api/v1/journal/import")
    suspend fun importCsv(@Body body: ImportCsvRequest): ImportResultResponse

    @POST("api/v1/journal/restore")
    suspend fun restoreBackup(@Body body: RestoreBackupRequest): ImportResultResponse

    @GET("api/v1/rules-settings")
    suspend fun getRuleSettings(): RuleSettingsDto

    @PATCH("api/v1/rules-settings")
    suspend fun patchRuleSettings(@Body body: Map<String, String>): RuleSettingsDto

    @GET("api/v1/settings/preferences")
    suspend fun getAppPreferences(): AppPreferencesDto

    @PATCH("api/v1/settings/preferences")
    suspend fun patchAppPreferences(@Body body: AppPreferencesPatchRequest): AppPreferencesDto

    @GET("api/v1/accounts/{accountId}/risk/dashboard")
    suspend fun getRiskDashboard(@Path("accountId") accountId: String): RiskDashboardResponse

    @GET("api/v1/accounts/{accountId}/risk/alerts")
    suspend fun getRiskAlerts(@Path("accountId") accountId: String): RiskAlertsResponse

    @POST("api/v1/accounts/{accountId}/risk/alerts/{alertId}/read")
    suspend fun markAlertRead(@Path("accountId") accountId: String, @Path("alertId") alertId: String): Response<Unit>

    @POST("api/v1/accounts/{accountId}/risk/alerts/{alertId}/dismiss")
    suspend fun dismissAlert(@Path("accountId") accountId: String, @Path("alertId") alertId: String): Response<Unit>

    @GET("api/v1/accounts/{accountId}/risk/guidelines")
    suspend fun getRiskGuidelines(@Path("accountId") accountId: String): RiskGuidelinesResponse
}
