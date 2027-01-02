package com.tradersjourney.app.ui.navigation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Book
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.network.TradeDto
import com.tradersjourney.app.core.ocr.ScreenshotOcrEngine
import com.tradersjourney.app.core.storage.LocalAppPrefs
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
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

private enum class AppDestination(val title: String) {
    JOURNAL("Journal"),
    JOURNAL_RISK("Journal Risk"),
    SETTINGS("Settings")
}

// Prototype easing: cubic-bezier(0.22, 1, 0.36, 1)
private val RevealEasing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)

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
    var menuOpen by remember { mutableStateOf(false) }

    val journalState by journalVm.state.collectAsState()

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

    val palette = LocalTJPalette.current

    // 3-Reveal animation values matching traders_journey_ui.html
    val menuAlpha by animateFloatAsState(
        targetValue = if (menuOpen) 1f else 0.35f,
        animationSpec = tween(420, easing = RevealEasing),
        label = "menuAlpha"
    )
    val menuOffsetX by animateFloatAsState(
        targetValue = if (menuOpen) 0f else -42f,
        animationSpec = tween(420, easing = RevealEasing),
        label = "menuOffsetX"
    )
    val appShiftX by animateDpAsState(
        targetValue = if (menuOpen) 252.dp else 0.dp,
        animationSpec = tween(420, easing = RevealEasing),
        label = "appShiftX"
    )
    val appScale by animateFloatAsState(
        targetValue = if (menuOpen) 0.86f else 1f,
        animationSpec = tween(420, easing = RevealEasing),
        label = "appScale"
    )
    val appCorner by animateDpAsState(
        targetValue = if (menuOpen) 28.dp else 0.dp,
        animationSpec = tween(420, easing = RevealEasing),
        label = "appCorner"
    )

    val email = repository.currentEmail() ?: "Trader"
    val initials = email.take(2).uppercase()
    val netPnl = journalState.performance?.netPnl ?: "0"

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(CarbonColors.MenuTop, CarbonColors.MenuBottom)
                )
            )
    ) {
        // LAYER 1: 3-Reveal Side Navigation Menu
        Column(
            modifier = Modifier
                .width(244.dp)
                .fillMaxHeight()
                .graphicsLayer { translationX = menuOffsetX }
                .alpha(menuAlpha)
                .padding(top = 48.dp, bottom = 28.dp, start = 18.dp, end = 12.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                // Top brand bar + close button
                Row(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Trader's Journey",
                        color = CarbonColors.TextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-0.2).sp
                    )
                    Surface(
                        color = Color(0x0CFFFFFF),
                        shape = CircleShape,
                        border = BorderStroke(1.dp, CarbonColors.Border),
                        modifier = Modifier
                            .size(30.dp)
                            .clickable { menuOpen = false }
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Close, contentDescription = "Close", tint = CarbonColors.TextSecondary, modifier = Modifier.size(16.dp))
                        }
                    }
                }

                // Profile Card with avatar ring matching .profile-card
                Surface(
                    color = Color(0x0BFFFFFF),
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, CarbonColors.Border),
                    modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(11.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .clip(CircleShape)
                                .background(
                                    Brush.linearGradient(
                                        listOf(palette.accent, Color(0x2EFFFFFF))
                                    )
                                )
                                .padding(1.5.dp)
                                .clip(CircleShape)
                                .background(Color(0xFF14161E)),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(initials, color = CarbonColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                        Column {
                            Text(email.substringBefore("@"), color = CarbonColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                            Text("Forex & Crypto", color = CarbonColors.TextSecondary, fontSize = 10.5.sp)
                            Text(
                                TradeCalculations.formatSignedCurrency(netPnl),
                                color = if (TradeCalculations.isNegative(netPnl)) SemanticColors.LossBright else SemanticColors.ProfitPrimary,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }

                HorizontalDivider(color = CarbonColors.Divider, modifier = Modifier.padding(vertical = 6.dp))

                DrawerMenuItem(
                    label = "Journal",
                    icon = Icons.Rounded.Book,
                    active = destination == AppDestination.JOURNAL
                ) {
                    destination = AppDestination.JOURNAL
                    selectedTrade = null
                    menuOpen = false
                }

                Text(
                    "RISK MANAGEMENT",
                    color = CarbonColors.TextMuted,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.8.sp,
                    modifier = Modifier.padding(top = 12.dp, bottom = 4.dp, start = 11.dp)
                )
                DrawerMenuItem(
                    label = "Journal Risk",
                    icon = Icons.Rounded.Shield,
                    active = destination == AppDestination.JOURNAL_RISK
                ) {
                    destination = AppDestination.JOURNAL_RISK
                    selectedTrade = null
                    menuOpen = false
                }
                DrawerSoonItem("Account Money Risk")
                DrawerSoonItem("Portfolio Money Risk")

                HorizontalDivider(color = CarbonColors.Divider, modifier = Modifier.padding(vertical = 10.dp))

                DrawerMenuItem(
                    label = "Settings",
                    icon = Icons.Rounded.Settings,
                    active = destination == AppDestination.SETTINGS
                ) {
                    destination = AppDestination.SETTINGS
                    selectedTrade = null
                    menuOpen = false
                }
            }

            Text(
                "Accent: ${prefs.accentTheme.label}",
                color = CarbonColors.TextMuted,
                fontSize = 10.5.sp,
                modifier = Modifier.padding(start = 11.dp)
            )
        }

        // LAYER 2: Foreground App Shell (slides right & scales down cleanly)
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    translationX = appShiftX.toPx()
                    scaleX = appScale
                    scaleY = appScale
                    shape = RoundedCornerShape(appCorner)
                    clip = menuOpen
                    shadowElevation = if (menuOpen) 28.dp.toPx() else 0f
                },
            color = CarbonColors.Background,
            shape = RoundedCornerShape(appCorner),
            border = if (menuOpen) BorderStroke(1.dp, CarbonColors.BorderStrong) else null
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                Scaffold(
                    containerColor = CarbonColors.Background,
                    topBar = {
                        if (selectedTrade == null) {
                            val title = if (destination == AppDestination.JOURNAL) journalTab.label else destination.title
                            val subtitle = when (destination) {
                                AppDestination.JOURNAL -> "Trader's Journey"
                                AppDestination.JOURNAL_RISK -> "Account & Trade Exposure"
                                AppDestination.SETTINGS -> "Rules, Theme & Backups"
                            }
                            TJTopBar(
                                title = title,
                                subtitle = subtitle,
                                onMenuClick = { menuOpen = true }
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

                        // Full Trade Details Slide-In Overlay
                        AnimatedVisibility(
                            visible = selectedTrade != null,
                            enter = slideInHorizontally(tween(280, easing = RevealEasing)) { it } + fadeIn(tween(200)),
                            exit = slideOutHorizontally(tween(240, easing = RevealEasing)) { it } + fadeOut(tween(180))
                        ) {
                            selectedTrade?.let { trade ->
                                TradeDetailsScreen(
                                    trade = trade,
                                    viewModel = journalVm,
                                    onBack = { selectedTrade = null }
                                )
                            }
                        }
                    }
                }

                // Tap anywhere on shifted foreground sheet to close menu
                if (menuOpen) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null
                            ) { menuOpen = false }
                    )
                }
            }
        }
    }
}

@Composable
private fun DrawerMenuItem(
    label: String,
    icon: ImageVector,
    active: Boolean,
    onClick: () -> Unit
) {
    val palette = LocalTJPalette.current
    Surface(
        color = if (active) palette.accentGlow else Color.Transparent,
        shape = RoundedCornerShape(13.dp),
        border = if (active) BorderStroke(1.dp, palette.accentBorder) else null,
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(
                icon,
                contentDescription = label,
                tint = if (active) palette.accentText else CarbonColors.TextSecondary,
                modifier = Modifier.size(18.dp)
            )
            Text(
                label,
                color = if (active) CarbonColors.TextPrimary else CarbonColors.TextSecondary,
                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                fontSize = 13.5.sp
            )
        }
    }
}

@Composable
private fun DrawerSoonItem(label: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 11.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = CarbonColors.TextMuted, fontSize = 13.sp)
        StatusPill("Soon", CarbonColors.TextMuted, CarbonColors.Border)
    }
}
