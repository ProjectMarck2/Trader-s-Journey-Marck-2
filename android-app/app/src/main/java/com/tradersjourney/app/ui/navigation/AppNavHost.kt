package com.tradersjourney.app.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.ocr.ScreenshotOcrEngine
import com.tradersjourney.app.core.storage.LocalAppPrefs
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.ui.components.JournalBottomNavBar
import com.tradersjourney.app.core.ui.components.JournalTab
import com.tradersjourney.app.core.ui.components.StatusPill
import com.tradersjourney.app.core.ui.components.TJTopBar
import com.tradersjourney.app.data.TradersJourneyRepository
import com.tradersjourney.app.ui.auth.AuthScreen
import com.tradersjourney.app.ui.auth.AuthViewModel
import com.tradersjourney.app.ui.journal.AddTradeScreen
import com.tradersjourney.app.ui.journal.CalendarScreen
import com.tradersjourney.app.ui.journal.JournalViewModel
import com.tradersjourney.app.ui.journal.PerformanceHubScreen
import com.tradersjourney.app.ui.journal.TradeDetailsScreen
import com.tradersjourney.app.ui.journal.TradesListScreen
import com.tradersjourney.app.ui.risk.RiskDashboardScreen
import com.tradersjourney.app.ui.risk.RiskDashboardViewModel
import com.tradersjourney.app.ui.settings.SettingsScreen
import com.tradersjourney.app.ui.settings.SettingsViewModel
import kotlinx.coroutines.launch

private enum class AppDestination(val title: String) {
    JOURNAL("Journal"),
    JOURNAL_RISK("Journal Risk"),
    SETTINGS("Settings")
}

@Composable
fun AppNavHost(
    repository: TradersJourneyRepository,
    ocrEngine: ScreenshotOcrEngine,
    prefs: LocalAppPrefs
) {
    val authVm = remember { AuthViewModel(repository) }
    val journalVm = remember { JournalViewModel(repository, ocrEngine) }
    val riskVm = remember { RiskDashboardViewModel(repository) }
    val settingsVm = remember { SettingsViewModel(repository) }

    var loggedIn by remember { mutableStateOf(repository.isLoggedIn()) }
    var destination by remember { mutableStateOf(AppDestination.JOURNAL) }
    var journalTab by remember { mutableStateOf(JournalTab.CALENDAR) }
    var selectedTrade by remember { mutableStateOf<TradeDto?>(null) }

    if (!loggedIn) {
        AuthScreen(
            viewModel = authVm,
            onAuthenticated = {
                loggedIn = true
                journalVm.loadAll()
            }
        )
        return
    }

    LaunchedEffect(loggedIn) {
        if (loggedIn) journalVm.loadAll()
    }

    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val palette = LocalTJPalette.current

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                drawerContainerColor = CarbonColors.Surface,
                modifier = Modifier.width(290.dp).fillMaxHeight()
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Trader's Journey", color = CarbonColors.TextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Text(repository.currentEmail() ?: "", color = CarbonColors.TextMuted, fontSize = 12.sp)
                    Spacer(Modifier.height(10.dp))
                    HorizontalDivider(color = CarbonColors.Divider)
                    Spacer(Modifier.height(10.dp))

                    // 3-Reveal Side Menu
                    DrawerItem("Journal", active = destination == AppDestination.JOURNAL) {
                        destination = AppDestination.JOURNAL
                        selectedTrade = null
                        scope.launch { drawerState.close() }
                    }

                    Text("Risk Management", color = CarbonColors.TextMuted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 8.dp, start = 12.dp))
                    DrawerItem("Journal Risk", active = destination == AppDestination.JOURNAL_RISK) {
                        destination = AppDestination.JOURNAL_RISK
                        selectedTrade = null
                        scope.launch { drawerState.close() }
                    }
                    DrawerSoonItem("Account Money Risk")
                    DrawerSoonItem("Portfolio Money Risk")

                    HorizontalDivider(color = CarbonColors.Divider, modifier = Modifier.padding(vertical = 8.dp))
                    DrawerItem("Settings", active = destination == AppDestination.SETTINGS) {
                        destination = AppDestination.SETTINGS
                        selectedTrade = null
                        scope.launch { drawerState.close() }
                    }
                }
            }
        }
    ) {
        Scaffold(
            containerColor = CarbonColors.Background,
            topBar = {
                if (selectedTrade == null) {
                    val title = if (destination == AppDestination.JOURNAL) journalTab.label else destination.title
                    TJTopBar(
                        title = title,
                        onMenuClick = { scope.launch { drawerState.open() } }
                    )
                }
            },
            bottomBar = {
                // Bottom 4-Icon Nav Bar — Journal ONLY
                if (destination == AppDestination.JOURNAL && selectedTrade == null) {
                    JournalBottomNavBar(
                        selectedTab = journalTab,
                        onSelect = { journalTab = it }
                    )
                }
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (selectedTrade != null) {
                    TradeDetailsScreen(
                        trade = selectedTrade!!,
                        viewModel = journalVm,
                        onBack = { selectedTrade = null }
                    )
                } else {
                    when (destination) {
                        AppDestination.JOURNAL -> when (journalTab) {
                            JournalTab.CALENDAR -> CalendarScreen(journalVm) { selectedTrade = it }
                            JournalTab.ADD -> AddTradeScreen(journalVm)
                            JournalTab.TRADES -> TradesListScreen(journalVm) { selectedTrade = it }
                            JournalTab.PERFORMANCE -> PerformanceHubScreen(journalVm)
                        }
                        AppDestination.JOURNAL_RISK -> RiskDashboardScreen(riskVm)
                        AppDestination.SETTINGS -> SettingsScreen(
                            viewModel = settingsVm,
                            prefs = prefs,
                            onLogout = {
                                authVm.logout()
                                loggedIn = false
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DrawerItem(label: String, active: Boolean, onClick: () -> Unit) {
    val palette = LocalTJPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) palette.accentGlow else Color.Transparent)
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            label,
            color = if (active) palette.accent else CarbonColors.TextPrimary,
            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
            fontSize = 14.sp
        )
    }
}

@Composable
private fun DrawerSoonItem(label: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = CarbonColors.TextMuted, fontSize = 14.sp)
        StatusPill("Soon", CarbonColors.TextMuted)
    }
}
