package com.tradersjourney.app.ui.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.storage.LocalAppPrefs
import com.tradersjourney.app.core.theme.AccentTheme
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.AccentPrimaryButton
import com.tradersjourney.app.core.ui.components.CarbonCard

private enum class SettingsPage { MENU, RISK_LIMITS, PREFERENCES, EXPORT_IMPORT }

@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel,
    prefs: LocalAppPrefs,
    onLogout: () -> Unit
) {
    val state by viewModel.state.collectAsState()
    var page by remember { mutableStateOf(SettingsPage.MENU) }
    val palette = LocalTJPalette.current

    LaunchedEffect(Unit) { viewModel.load() }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = palette.accent,
        unfocusedBorderColor = CarbonColors.Border,
        focusedTextColor = CarbonColors.TextPrimary,
        unfocusedTextColor = CarbonColors.TextPrimary,
        focusedLabelColor = palette.accent,
        unfocusedLabelColor = CarbonColors.TextMuted
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CarbonColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (page != SettingsPage.MENU) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { page = SettingsPage.MENU }) {
                    Icon(Icons.Rounded.ArrowBack, contentDescription = "Back", tint = CarbonColors.TextPrimary)
                }
                Text(
                    when (page) {
                        SettingsPage.RISK_LIMITS -> "Risk Limits"
                        SettingsPage.PREFERENCES -> "App Preferences"
                        SettingsPage.EXPORT_IMPORT -> "Export, Import & Backup"
                        else -> "Settings"
                    },
                    color = CarbonColors.TextPrimary,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        state.statusMessage?.let { Text(it, color = SemanticColors.ProfitBright, fontSize = 12.sp) }
        state.error?.let { Text(it, color = SemanticColors.LossBright, fontSize = 12.sp) }

        when (page) {
            SettingsPage.MENU -> {
                CarbonCard {
                    SettingsRow("Risk Limits", "Centralized numeric rules (Zero sliders)") { page = SettingsPage.RISK_LIMITS }
                    HorizontalDivider(color = CarbonColors.Divider)
                    SettingsRow("App Preferences", "Theme: ${prefs.accentTheme.label} • ${prefs.displayCurrency}") { page = SettingsPage.PREFERENCES }
                    HorizontalDivider(color = CarbonColors.Divider)
                    SettingsRow("Export / Import / Backup", "CSV & JSON backup tools") { page = SettingsPage.EXPORT_IMPORT }
                }
                Spacer(Modifier.height(8.dp))
                AccentPrimaryButton(text = "Log Out", onClick = onLogout)
            }

            SettingsPage.RISK_LIMITS -> {
                var totalBal by remember(state.rules) { mutableStateOf(state.rules.totalAccountBalance) }
                var minFloor by remember(state.rules) { mutableStateOf(state.rules.minBalanceFloor) }
                var weeklyCap by remember(state.rules) { mutableStateOf(state.rules.weeklyExpenseLimit) }
                var monthlyCap by remember(state.rules) { mutableStateOf(state.rules.monthlyExpenseLimit) }
                var warnPct by remember(state.rules) { mutableStateOf(state.rules.warningTriggerPct) }

                CarbonCard {
                    OutlinedTextField(value = totalBal, onValueChange = { totalBal = it }, label = { Text("Total Account Balance") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = minFloor, onValueChange = { minFloor = it }, label = { Text("Minimum Balance Floor") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = weeklyCap, onValueChange = { weeklyCap = it }, label = { Text("Weekly Expense Limit") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = monthlyCap, onValueChange = { monthlyCap = it }, label = { Text("Monthly Expense Limit") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = warnPct, onValueChange = { warnPct = it }, label = { Text("Warning Trigger (%)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(14.dp))
                    AccentPrimaryButton(
                        text = "Save Risk Limits",
                        onClick = {
                            viewModel.saveRiskLimits(
                                mapOf(
                                    "total_account_balance" to totalBal,
                                    "min_balance_floor" to minFloor,
                                    "weekly_expense_limit" to weeklyCap,
                                    "monthly_expense_limit" to monthlyCap,
                                    "warning_trigger_pct" to warnPct
                                )
                            )
                        }
                    )
                }
            }

            SettingsPage.PREFERENCES -> {
                var currency by remember(prefs) { mutableStateOf(prefs.displayCurrency) }
                var timezone by remember(prefs) { mutableStateOf(prefs.timezone) }
                var appLock by remember(prefs) { mutableStateOf(prefs.appLockEnabled) }

                CarbonCard {
                    Text("Accent Theme", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Text("Profit stays Green, Loss stays Red, Risk bar stays Green → Amber → Red.", color = CarbonColors.TextMuted, fontSize = 11.sp)
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        AccentTheme.entries.forEach { theme ->
                            val active = prefs.accentTheme == theme
                            Surface(
                                color = if (active) theme.primary else CarbonColors.Surface,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, if (active) Color.White else CarbonColors.Border),
                                modifier = Modifier.weight(1f).clickable { viewModel.setTheme(theme) }
                            ) {
                                Text(
                                    theme.label,
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    modifier = Modifier.padding(vertical = 10.dp, horizontal = 12.dp)
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                    OutlinedTextField(value = currency, onValueChange = { currency = it.uppercase() }, label = { Text("Display Currency (USD/INR/EUR)") }, singleLine = true, colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = timezone, onValueChange = { timezone = it }, label = { Text("Time Zone") }, singleLine = true, colors = fieldColors, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("App Lock", color = CarbonColors.TextPrimary, fontSize = 14.sp)
                        Switch(checked = appLock, onCheckedChange = { appLock = it })
                    }
                    Spacer(Modifier.height(12.dp))
                    AccentPrimaryButton(
                        text = "Save Preferences",
                        onClick = { viewModel.updatePreferences(currency, timezone, appLock) }
                    )
                }
            }

            SettingsPage.EXPORT_IMPORT -> {
                var csvInput by remember { mutableStateOf("") }
                CarbonCard {
                    Text("Export Journal", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        AccentPrimaryButton(text = "Export CSV", onClick = { viewModel.exportJournal("csv") }, modifier = Modifier.weight(1f))
                        AccentPrimaryButton(text = "Backup JSON", onClick = { viewModel.exportJournal("json") }, modifier = Modifier.weight(1f))
                    }
                    state.lastExportPayload?.let { payload ->
                        Spacer(Modifier.height(10.dp))
                        Text(payload.take(400), color = CarbonColors.TextMuted, fontSize = 11.sp)
                    }
                }
                CarbonCard {
                    Text("Import CSV", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = csvInput,
                        onValueChange = { csvInput = it },
                        label = { Text("Paste CSV rows") },
                        colors = fieldColors,
                        modifier = Modifier.fillMaxWidth().height(120.dp)
                    )
                    Spacer(Modifier.height(8.dp))
                    AccentPrimaryButton(
                        text = "Import CSV",
                        enabled = csvInput.isNotBlank(),
                        onClick = { viewModel.importCsv(csvInput) }
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsRow(title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column {
            Text(title, color = CarbonColors.TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
            Text(subtitle, color = CarbonColors.TextMuted, fontSize = 12.sp)
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = CarbonColors.TextMuted)
    }
}
