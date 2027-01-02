package com.tradersjourney.app

import android.app.Application
import com.tradersjourney.app.core.network.NetworkModule
import com.tradersjourney.app.core.network.TradersJourneyApi
import com.tradersjourney.app.core.ocr.ScreenshotOcrEngine
import com.tradersjourney.app.core.storage.PreferencesStore
import com.tradersjourney.app.core.storage.TokenStore
import com.tradersjourney.app.data.TradersJourneyRepository

class TradersJourneyApp : Application() {
    lateinit var tokenStore: TokenStore
        private set
    lateinit var preferencesStore: PreferencesStore
        private set
    lateinit var api: TradersJourneyApi
        private set
    lateinit var repository: TradersJourneyRepository
        private set
    lateinit var ocrEngine: ScreenshotOcrEngine
        private set

    override fun onCreate() {
        super.onCreate()
        tokenStore = TokenStore(this)
        preferencesStore = PreferencesStore(this)
        api = NetworkModule.createApi(tokenStore)
        repository = TradersJourneyRepository(api, tokenStore, preferencesStore)
        ocrEngine = ScreenshotOcrEngine(api)
    }
}
