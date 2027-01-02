package com.tradersjourney.app.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tradersjourney.app.data.TradersJourneyRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class AuthUiState(
    val isLoading: Boolean = false,
    val error: String? = null,
    val isAuthenticated: Boolean = false
)

class AuthViewModel(private val repo: TradersJourneyRepository) : ViewModel() {
    private val _state = MutableStateFlow(AuthUiState(isAuthenticated = repo.isLoggedIn()))
    val state: StateFlow<AuthUiState> = _state.asStateFlow()

    fun login(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            _state.value = _state.value.copy(error = "Enter email and password.")
            return
        }
        viewModelScope.launch {
            _state.value = AuthUiState(isLoading = true)
            repo.login(email, password)
                .onSuccess { _state.value = AuthUiState(isAuthenticated = true) }
                .onFailure { _state.value = AuthUiState(error = it.message ?: "Login failed") }
        }
    }

    fun register(email: String, password: String, displayName: String) {
        if (email.isBlank() || password.length < 8) {
            _state.value = _state.value.copy(error = "Enter valid email and password (8+ chars).")
            return
        }
        viewModelScope.launch {
            _state.value = AuthUiState(isLoading = true)
            repo.register(email, password, displayName)
                .onSuccess { _state.value = AuthUiState(isAuthenticated = true) }
                .onFailure { _state.value = AuthUiState(error = it.message ?: "Registration failed") }
        }
    }

    fun logout() {
        viewModelScope.launch {
            repo.logout()
            _state.value = AuthUiState(isAuthenticated = false)
        }
    }

    fun clearError() {
        _state.value = _state.value.copy(error = null)
    }
}
