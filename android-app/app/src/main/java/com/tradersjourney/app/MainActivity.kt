package com.tradersjourney.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import com.tradersjourney.app.core.storage.LocalAppPrefs
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.TradersJourneyTheme
import com.tradersjourney.app.ui.navigation.AppNavHost

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as TradersJourneyApp
        setContent {
            val prefs by app.preferencesStore.prefsFlow.collectAsState(initial = LocalAppPrefs())
            TradersJourneyTheme(accentTheme = prefs.accentTheme) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = CarbonColors.Background
                ) {
                    AppNavHost(
                        repository = app.repository,
                        ocrEngine = app.ocrEngine,
                        prefs = prefs
                    )
                }
            }
        }
    }
}
