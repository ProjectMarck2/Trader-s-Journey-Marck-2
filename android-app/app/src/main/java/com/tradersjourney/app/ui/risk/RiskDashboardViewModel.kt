package com.tradersjourney.app.ui.risk

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradersjourney.app.core.network.RiskAlertDto
import com.tradersjourney.app.core.network.RiskDashboardResponse
import com.tradersjourney.app.core.network.RiskGuidelineDto
import com.tradersjourney.app.data.TradersJourneyRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class RiskDashboardUiState(
    val isLoading: Boolean = false,
    val dashboard: RiskDashboardResponse? = null,
    val alerts: List<RiskAlertDto> = emptyList(),
    val guidelines: List<RiskGuidelineDto> = emptyList(),
    val error: String? = null
)

class RiskDashboardViewModel(private val repo: TradersJourneyRepository) : ViewModel() {
    private val _state = MutableStateFlow(RiskDashboardUiState())
    val state: StateFlow<RiskDashboardUiState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, error = null)
            val dash = repo.getRiskDashboard().getOrNull()
            val alerts = repo.getRiskAlerts().getOrDefault(emptyList())
            val guidelines = repo.getRiskGuidelines().getOrDefault(emptyList())
            _state.value = RiskDashboardUiState(
                isLoading = false,
                dashboard = dash,
                alerts = alerts,
                guidelines = guidelines
            )
        }
    }

    fun dismissAlert(id: String) {
        viewModelScope.launch {
            repo.dismissAlert(id)
            load()
        }
    }
}
