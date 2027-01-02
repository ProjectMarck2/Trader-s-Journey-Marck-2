package com.tradersjourney.app.core.network

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class RegisterRequest(
    val email: String,
    val password: String,
    val displayName: String? = null,
    val timezone: String? = "UTC"
)

@Serializable
data class LoginRequest(
    val email: String,
    val password: String
)

@Serializable
data class RefreshRequest(
    val refreshToken: String
)

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    val displayName: String? = null,
    val timezone: String = "UTC"
)

@Serializable
data class AuthResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Int = 900,
    val user: UserDto? = null
)

@Serializable
data class AccountDto(
    val id: String,
    val name: String,
    val currency: String = "USD",
    val initialBalance: String? = null,
    val currentBalance: String? = null
)

@Serializable
data class AccountsListResponse(
    val items: List<AccountDto> = emptyList()
)

@Serializable
data class CreateAccountRequest(
    val name: String,
    val currency: String = "USD",
    val initialBalance: String = "10000.00"
)

@Serializable
data class InstrumentDto(
    val id: String,
    val symbol: String,
    val assetClass: String? = null
)

@Serializable
data class InstrumentsListResponse(
    val items: List<InstrumentDto> = emptyList()
)

@Serializable
data class SavedPairDto(
    val id: String,
    val symbol: String,
    @SerialName("asset_class") val assetClass: String,
    @SerialName("display_icon_key") val displayIconKey: String = "forex",
    @SerialName("is_default") val isDefault: Boolean = false,
    @SerialName("created_at") val createdAt: String? = null
)

@Serializable
data class SavedPairsResponse(
    val items: List<SavedPairDto> = emptyList()
)

@Serializable
data class CreateSavedPairRequest(
    val symbol: String
)

@Serializable
data class TradeDto(
    val id: String,
    @SerialName("account_id") val accountId: String? = null,
    val symbol: String? = null,
    val side: String = "buy",
    @SerialName("entry_price") val entryPrice: String? = null,
    @SerialName("stop_loss") val stopLoss: String? = null,
    @SerialName("take_profit") val takeProfit: String? = null,
    @SerialName("exit_price") val exitPrice: String? = null,
    val lots: String? = null,
    @SerialName("realized_pnl") val realizedPnl: String? = null,
    val status: String = "closed",
    @SerialName("opened_at") val openedAt: String? = null,
    @SerialName("closed_at") val closedAt: String? = null,
    val notes: String? = null
)

@Serializable
data class TradesListResponse(
    val items: List<TradeDto> = emptyList()
)

@Serializable
data class CreateTradeRequest(
    val instrumentId: String,
    val side: String,
    val entryPrice: String,
    val stopLoss: String,
    val takeProfit: String? = null,
    val lots: String,
    val quoteToAccountRate: String = "1",
    val notes: String? = null
)

@Serializable
data class CloseTradeRequest(
    val exitPrice: String,
    val realizedPnl: String? = null,
    val closedAt: String? = null
)

@Serializable
data class AxisBoxDto(
    val color: String,
    val price: String,
    val y: Double? = null
)

@Serializable
data class OcrParseRequest(
    @SerialName("mime_type") val mimeType: String? = null,
    @SerialName("image_base64") val imageBase64: String? = null,
    @SerialName("raw_text") val rawText: String? = null,
    @SerialName("axis_boxes") val axisBoxes: List<AxisBoxDto>? = null,
    @SerialName("outcome_hint") val outcomeHint: String? = null
)

@Serializable
data class OcrParseResponse(
    val pair: String? = null,
    @SerialName("asset_class") val assetClass: String? = null,
    val side: String? = null,
    val lots: String? = null,
    val entry: String? = null,
    val exit: String? = null,
    val sl: String? = null,
    val tp: String? = null,
    val pnl: String? = null,
    val date: String? = null,
    @SerialName("open_time") val openTime: String? = null,
    @SerialName("close_time") val closeTime: String? = null,
    val confidence: Double? = null,
    @SerialName("detected_fields") val detectedFields: List<String> = emptyList()
)

@Serializable
data class AttachScreenshotRequest(
    @SerialName("mime_type") val mimeType: String,
    @SerialName("image_base64") val imageBase64: String,
    @SerialName("ocr_raw_text") val ocrRawText: String? = null,
    @SerialName("ocr_parsed_json") val ocrParsedJson: JsonObject? = null
)

@Serializable
data class ScreenshotResponse(
    val id: String? = null,
    @SerialName("trade_id") val tradeId: String? = null,
    @SerialName("mime_type") val mimeType: String? = null,
    @SerialName("image_base64") val imageBase64: String? = null,
    @SerialName("file_size_bytes") val fileSizeBytes: Int? = null
)

@Serializable
data class CalendarDayDto(
    val date: String,
    val pnl: String = "0",
    @SerialName("trade_count") val tradeCount: Int = 0,
    val wins: Int = 0,
    val losses: Int = 0
)

@Serializable
data class CalendarMonthResponse(
    val year: Int,
    val month: Int,
    @SerialName("total_pnl") val totalPnl: String = "0",
    @SerialName("trade_count") val tradeCount: Int = 0,
    val days: List<CalendarDayDto> = emptyList()
)

@Serializable
data class EquityPointDto(
    val label: String,
    val equity: String
)

@Serializable
data class PairProfitDto(
    val symbol: String,
    val pnl: String,
    @SerialName("trade_count") val tradeCount: Int = 0
)

@Serializable
data class PerformanceResponse(
    val period: String = "monthly",
    @SerialName("net_pnl") val netPnl: String = "0",
    @SerialName("total_trades") val totalTrades: Int = 0,
    val wins: Int = 0,
    val losses: Int = 0,
    @SerialName("win_rate") val winRate: String = "0",
    @SerialName("profit_factor") val profitFactor: String = "0",
    @SerialName("avg_win") val avgWin: String = "0",
    @SerialName("avg_loss") val avgLoss: String = "0",
    @SerialName("max_drawdown") val maxDrawdown: String = "0",
    @SerialName("best_day") val bestDay: String = "0",
    @SerialName("worst_day") val worstDay: String = "0",
    @SerialName("equity_curve") val equityCurve: List<EquityPointDto> = emptyList(),
    @SerialName("by_pair") val byPair: List<PairProfitDto> = emptyList()
)

@Serializable
data class ImportCsvRequest(
    @SerialName("account_id") val accountId: String? = null,
    val csv: String
)

@Serializable
data class ImportResultResponse(
    val imported: Int = 0,
    val skipped: Int = 0,
    val message: String? = null
)

@Serializable
data class RestoreBackupRequest(
    @SerialName("account_id") val accountId: String? = null,
    @SerialName("saved_pairs") val savedPairs: List<CreateSavedPairRequest>? = null,
    val preferences: AppPreferencesPatchRequest? = null
)

@Serializable
data class AppPreferencesDto(
    @SerialName("accent_theme") val accentTheme: String = "red",
    @SerialName("display_currency") val displayCurrency: String = "USD",
    val timezone: String = "UTC",
    @SerialName("app_lock_enabled") val appLockEnabled: Boolean = false,
    @SerialName("updated_at") val updatedAt: String? = null
)

@Serializable
data class AppPreferencesPatchRequest(
    @SerialName("accent_theme") val accentTheme: String? = null,
    @SerialName("display_currency") val displayCurrency: String? = null,
    val timezone: String? = null,
    @SerialName("app_lock_enabled") val appLockEnabled: Boolean? = null
)

@Serializable
data class RuleSettingsDto(
    @SerialName("display_currency") val displayCurrency: String = "USD",
    @SerialName("risk_sensitivity_profile") val riskSensitivityProfile: String = "balanced",
    @SerialName("total_account_balance") val totalAccountBalance: String = "10000.00",
    @SerialName("min_balance_floor") val minBalanceFloor: String = "2000.00",
    @SerialName("weekly_expense_limit") val weeklyExpenseLimit: String = "500.00",
    @SerialName("monthly_expense_limit") val monthlyExpenseLimit: String = "2000.00",
    @SerialName("single_expense_alert") val singleExpenseAlert: String = "300.00",
    @SerialName("warning_trigger_pct") val warningTriggerPct: String = "80.00",
    @SerialName("max_investment_pct") val maxInvestmentPct: String = "30.00",
    @SerialName("backup_target_months") val backupTargetMonths: Int = 6,
    @SerialName("rebalance_drift_pct") val rebalanceDriftPct: String = "5.00"
)

@Serializable
data class RiskAlertDto(
    val id: String,
    val severity: String = "warning",
    val title: String? = null,
    val message: String,
    @SerialName("is_read") val isRead: Boolean = false,
    @SerialName("created_at") val createdAt: String? = null
)

@Serializable
data class RiskAlertsResponse(
    val items: List<RiskAlertDto> = emptyList()
)

@Serializable
data class RiskGuidelineDto(
    val title: String,
    val description: String,
    val status: String = "ok"
)

@Serializable
data class RiskGuidelinesResponse(
    val items: List<RiskGuidelineDto> = emptyList()
)

@Serializable
data class RiskDashboardResponse(
    @SerialName("overall_status") val overallStatus: String? = "Safe",
    @SerialName("exposure_pct") val exposurePct: String? = "0",
    @SerialName("daily_loss_pct") val dailyLossPct: String? = "0",
    @SerialName("max_drawdown_pct") val maxDrawdownPct: String? = "0",
    @SerialName("open_risk_amount") val openRiskAmount: String? = "0",
    @SerialName("open_trades_count") val openTradesCount: Int? = 0,
    @SerialName("risk_trend") val riskTrend: List<EquityPointDto> = emptyList()
)
