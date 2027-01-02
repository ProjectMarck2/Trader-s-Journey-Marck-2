package com.tradersjourney.app.core.network

import com.tradersjourney.app.BuildConfig
import com.tradersjourney.app.core.storage.TokenStore
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

class AuthInterceptor(private val tokenStore: TokenStore) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val orig = chain.request()
        val path = orig.url.encodedPath
        if (path.contains("/auth/login") || path.contains("/auth/register") || path.contains("/auth/refresh")) {
            return chain.proceed(orig)
        }
        val token = tokenStore.accessToken ?: return chain.proceed(orig)
        val req = orig.newBuilder().header("Authorization", "Bearer $token").build()
        return chain.proceed(req)
    }
}

class TokenAuthenticator(
    private val tokenStore: TokenStore,
    private val baseUrl: String,
    private val json: Json
) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (response.request.url.encodedPath.contains("/auth/refresh")) return null
        val refresh = tokenStore.refreshToken ?: return null
        synchronized(this) {
            return try {
                val client = OkHttpClient.Builder()
                    .connectTimeout(15, TimeUnit.SECONDS)
                    .readTimeout(15, TimeUnit.SECONDS)
                    .build()
                val refreshApi = Retrofit.Builder()
                    .baseUrl(baseUrl)
                    .client(client)
                    .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                    .build()
                    .create(TradersJourneyApi::class.java)
                val newTokens = kotlinx.coroutines.runBlocking {
                    refreshApi.refresh(RefreshRequest(refresh))
                }
                tokenStore.saveSession(newTokens.accessToken, newTokens.refreshToken, tokenStore.userEmail)
                response.request.newBuilder()
                    .header("Authorization", "Bearer ${newTokens.accessToken}")
                    .build()
            } catch (_: Exception) {
                tokenStore.clear()
                null
            }
        }
    }
}

object NetworkModule {
    val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
        coerceInputValues = true
    }

    fun createApi(
        tokenStore: TokenStore,
        baseUrl: String = BuildConfig.API_BASE_URL
    ): TradersJourneyApi {
        val safeUrl = if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/"
        val logging = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
        }
        val okHttp = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .addInterceptor(AuthInterceptor(tokenStore))
            .authenticator(TokenAuthenticator(tokenStore, safeUrl, json))
            .addInterceptor(logging)
            .build()
        return Retrofit.Builder()
            .baseUrl(safeUrl)
            .client(okHttp)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(TradersJourneyApi::class.java)
    }
}
