package com.tradersjourney.app.ui.journal

import android.graphics.Bitmap
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradersjourney.app.core.network.CalendarMonthResponse
import com.tradersjourney.app.core.network.PerformanceResponse
import com.tradersjourney.app.core.network.SavedPairDto
import com.tradersjourney.app.core.network.ScreenshotResponse
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.ocr.ParsedOcrTrade
import com.tradersjourney.app.core.ocr.ScreenshotOcrEngine
import com.tradersjourney.app.data.TradersJourneyRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate

data class JournalUiState(
    val isLoading: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val year: Int = LocalDate.now().year,
    val month: Int = LocalDate.now().monthValue,
    val calendar: CalendarMonthResponse? = null,
    val savedPairs: List<SavedPairDto> = emptyList(),
    val trades: List<TradeDto> = emptyList(),
    val performancePeriod: String = "monthly",
    val performance: PerformanceResponse? = null,
    val ocrResult: ParsedOcrTrade? = null,
    val ocrRawText: String? = null,
    val selectedTradeScreenshot: ScreenshotResponse? = null
)

class JournalViewModel(
    private val repo: TradersJourneyRepository,
    private val ocrEngine: ScreenshotOcrEngine
) : ViewModel() {
    private val _state = MutableStateFlow(JournalUiState())
    val state: StateFlow<JournalUiState> = _state.asStateFlow()

    fun loadAll() {
        loadCalendar(_state.value.year, _state.value.month)
        loadSavedPairs()
        loadTrades()
        loadPerformance(_state.value.performancePeriod)
    }

    fun loadCalendar(year: Int, month: Int) {
        viewModelScope.launch {
            _state.value = _state.value.copy(year = year, month = month)
            repo.getCalendar(year, month)
                .onSuccess { _state.value = _state.value.copy(calendar = it, error = null) }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun loadSavedPairs() {
        viewModelScope.launch {
            repo.getSavedPairs()
                .onSuccess { _state.value = _state.value.copy(savedPairs = it) }
        }
    }

    fun addPair(symbol: String) {
        if (symbol.isBlank()) return
        viewModelScope.launch {
            repo.addSavedPair(symbol)
                .onSuccess {
                    loadSavedPairs()
                    _state.value = _state.value.copy(message = "Saved ${it.symbol}")
                }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun deletePair(id: String) {
        viewModelScope.launch {
            repo.deleteSavedPair(id)
                .onSuccess { loadSavedPairs() }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun loadTrades() {
        viewModelScope.launch {
            repo.getTrades()
                .onSuccess { _state.value = _state.value.copy(trades = it) }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun loadPerformance(period: String) {
        viewModelScope.launch {
            _state.value = _state.value.copy(performancePeriod = period)
            repo.getPerformance(period)
                .onSuccess { _state.value = _state.value.copy(performance = it) }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun parseScreenshot(bitmap: Bitmap, base64: String?, mimeType: String, isProfitOutcome: Boolean?) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, message = "Scanning screenshot…")
            val (raw, parsed) = ocrEngine.recognizeAndParse(bitmap, base64, mimeType, isProfitOutcome)
            _state.value = _state.value.copy(
                isLoading = false,
                ocrRawText = raw,
                ocrResult = parsed,
                message = "OCR detected ${parsed.detectedFields.size} fields"
            )
        }
    }

    fun submitTrade(
        symbol: String,
        side: String,
        entry: String,
        sl: String,
        tp: String,
        exit: String,
        lots: String,
        signedPnl: String,
        notes: String,
        screenshotBase64: String?,
        screenshotMime: String
    ) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, error = null)
            repo.createAndCloseTrade(
                symbol = symbol,
                side = side,
                entryPrice = entry,
                stopLoss = sl,
                takeProfit = tp.ifBlank { null },
                exitPrice = exit,
                lots = lots,
                signedPnl = signedPnl,
                notes = notes,
                screenshotBase64 = screenshotBase64,
                screenshotMime = screenshotMime,
                ocrRawText = _state.value.ocrRawText
            ).onSuccess {
                _state.value = _state.value.copy(isLoading = false, message = "Trade saved ($signedPnl)")
                loadAll()
            }.onFailure {
                _state.value = _state.value.copy(isLoading = false, error = it.message ?: "Failed to save trade")
            }
        }
    }

    fun loadScreenshotForTrade(tradeId: String) {
        viewModelScope.launch {
            _state.value = _state.value.copy(selectedTradeScreenshot = null)
            repo.getScreenshot(tradeId)
                .onSuccess { _state.value = _state.value.copy(selectedTradeScreenshot = it) }
        }
    }

    fun clearBanner() {
        _state.value = _state.value.copy(message = null, error = null)
    }
}
