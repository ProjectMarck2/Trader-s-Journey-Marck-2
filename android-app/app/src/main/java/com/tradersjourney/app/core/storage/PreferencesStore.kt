package com.tradersjourney.app.core.storage

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.tradersjourney.app.core.theme.AccentTheme
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.tjDataStore by preferencesDataStore(name = "tj_preferences")

data class LocalAppPrefs(
    val accentTheme: AccentTheme = AccentTheme.RED,
    val displayCurrency: String = "USD",
    val timezone: String = "UTC",
    val appLockEnabled: Boolean = false,
    val apiBaseUrl: String = ""
)

class PreferencesStore(private val context: Context) {
    val prefsFlow: Flow<LocalAppPrefs> = context.tjDataStore.data.map { p ->
        LocalAppPrefs(
            accentTheme = AccentTheme.fromApiKey(p[KEY_THEME]),
            displayCurrency = p[KEY_CURRENCY] ?: "USD",
            timezone = p[KEY_TIMEZONE] ?: "UTC",
            appLockEnabled = p[KEY_APP_LOCK] ?: false,
            apiBaseUrl = p[KEY_BASE_URL] ?: ""
        )
    }

    suspend fun update(
        accentTheme: AccentTheme? = null,
        displayCurrency: String? = null,
        timezone: String? = null,
        appLockEnabled: Boolean? = null,
        apiBaseUrl: String? = null
    ) {
        context.tjDataStore.edit { p ->
            accentTheme?.let { p[KEY_THEME] = it.apiKey }
            displayCurrency?.let { p[KEY_CURRENCY] = it }
            timezone?.let { p[KEY_TIMEZONE] = it }
            appLockEnabled?.let { p[KEY_APP_LOCK] = it }
            apiBaseUrl?.let { p[KEY_BASE_URL] = it }
        }
    }

    companion object {
        private val KEY_THEME = stringPreferencesKey("accent_theme")
        private val KEY_CURRENCY = stringPreferencesKey("display_currency")
        private val KEY_TIMEZONE = stringPreferencesKey("timezone")
        private val KEY_APP_LOCK = booleanPreferencesKey("app_lock_enabled")
        private val KEY_BASE_URL = stringPreferencesKey("api_base_url")
    }
}
