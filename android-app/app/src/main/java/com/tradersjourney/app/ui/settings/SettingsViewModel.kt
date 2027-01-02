package com.tradersjourney.app.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradersjourney.app.core.network.RuleSettingsDto
import com.tradersjourney.app.core.theme.AccentTheme
import com.tradersjourney.app.data.TradersJourneyRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val rules: RuleSettingsDto = RuleSettingsDto(),
    val statusMessage: String? = null,
    val error: String? = null,
    val lastExportPayload: String? = null
)

class SettingsViewModel(private val repo: TradersJourneyRepository) : ViewModel() {
    private val _state = MutableStateFlow(SettingsUiState())
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            repo.getRuleSettings().onSuccess { _state.value = _state.value.copy(rules = it) }
            repo.getAppPreferences()
        }
    }

    fun setTheme(theme: AccentTheme) {
        viewModelScope.launch {
            repo.updateAppPreferences(accentTheme = theme)
                .onSuccess { _state.value = _state.value.copy(statusMessage = "Theme updated to ${theme.label}") }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun updatePreferences(currency: String, timezone: String, appLock: Boolean) {
        viewModelScope.launch {
            repo.updateAppPreferences(displayCurrency = currency, timezone = timezone, appLockEnabled = appLock)
                .onSuccess { _state.value = _state.value.copy(statusMessage = "Preferences saved") }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun saveRiskLimits(fields: Map<String, String>) {
        viewModelScope.launch {
            repo.updateRuleSettings(fields)
                .onSuccess { _state.value = _state.value.copy(rules = it, statusMessage = "Risk limits saved") }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun exportJournal(format: String) {
        viewModelScope.launch {
            repo.exportJournal(format)
                .onSuccess { _state.value = _state.value.copy(lastExportPayload = it, statusMessage = "Exported ${format.uppercase()} (${it.length} bytes)") }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }

    fun importCsv(csv: String) {
        viewModelScope.launch {
            repo.importCsv(csv)
                .onSuccess { _state.value = _state.value.copy(statusMessage = "Imported ${it.imported} trades (skipped ${it.skipped})") }
                .onFailure { _state.value = _state.value.copy(error = it.message) }
        }
    }
}
