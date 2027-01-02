package com.tradersjourney.app.ui.journal

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DocumentScanner
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.domain.PairAssetClass
import com.tradersjourney.app.core.domain.PairClassifier
import com.tradersjourney.app.core.domain.TradeCalculations
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette
import com.tradersjourney.app.core.theme.SemanticColors
import com.tradersjourney.app.core.ui.components.AccentPrimaryButton
import com.tradersjourney.app.core.ui.components.CarbonCard
import com.tradersjourney.app.core.ui.components.PairIcon
import java.io.ByteArrayOutputStream

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AddTradeScreen(viewModel: JournalViewModel) {
    val state by viewModel.state.collectAsState()
    val palette = LocalTJPalette.current
    val context = LocalContext.current

    var selectedPair by remember { mutableStateOf("EUR/USD") }
    var side by remember { mutableStateOf("BUY") }
    var isProfit by remember { mutableStateOf(true) }
    var pnlInput by remember { mutableStateOf("") }
    var entry by remember { mutableStateOf("") }
    var exit by remember { mutableStateOf("") }
    var sl by remember { mutableStateOf("") }
    var tp by remember { mutableStateOf("") }
    var lots by remember { mutableStateOf("1.00") }
    var notes by remember { mutableStateOf("") }

    var showAddPairDialog by remember { mutableStateOf(false) }
    var newPairText by remember { mutableStateOf("") }

    var previewBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var screenshotBase64 by remember { mutableStateOf<String?>(null) }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    val bmp = BitmapFactory.decodeStream(stream)
                    if (bmp != null) {
                        previewBitmap = bmp
                        val out = ByteArrayOutputStream()
                        bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
                        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                        screenshotBase64 = b64
                        viewModel.parseScreenshot(bmp, b64, "image/jpeg", isProfit)
                    }
                }
            }
        }
    }

    // Auto-fill fields when OCR finishes
    LaunchedEffect(state.ocrResult) {
        val ocr = state.ocrResult ?: return@LaunchedEffect
        ocr.pair?.let { selectedPair = it }
        ocr.side?.let { side = it.uppercase() }
        ocr.entry?.let { entry = it }
        ocr.exit?.let { exit = it }
        ocr.sl?.let { sl = it }
        ocr.tp?.let { tp = it }
        ocr.lots?.let { lots = it }
        ocr.pnl?.let { p ->
            isProfit = !p.trim().startsWith("-")
            pnlInput = p.trim().removePrefix("-").removePrefix("+")
        }
    }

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
        // 1. Visual Pair Picker with TradingView-style vector icons + saved pairs
        CarbonCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Select Pair", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                TextButton(onClick = { showAddPairDialog = true }) {
                    Icon(Icons.Rounded.Add, contentDescription = null, tint = palette.accent, modifier = Modifier.size(16.dp))
                    Text(" Add", color = palette.accent, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
            }
            Spacer(Modifier.height(6.dp))
            val savedList = state.savedPairs
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val items = if (savedList.isNotEmpty()) savedList else PairClassifier.defaultPairs.map {
                    com.tradersjourney.app.core.network.SavedPairDto(it.symbol, it.symbol, it.assetClass.apiName, it.assetClass.iconKey, true)
                }
                items.forEach { p ->
                    val ac = PairAssetClass.fromApi(p.assetClass)
                    val active = selectedPair.equals(p.symbol, true)
                    Surface(
                        color = if (active) palette.accentGlow else CarbonColors.Surface,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, if (active) palette.accent else CarbonColors.Border),
                        modifier = Modifier.clickable { selectedPair = p.symbol }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            PairIcon(symbol = p.symbol, assetClass = ac, size = 20.dp)
                            Text("${p.symbol} ${ac.badgeLabel}", color = CarbonColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                            if (!p.isDefault && savedList.isNotEmpty()) {
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = "Delete",
                                    tint = CarbonColors.TextMuted,
                                    modifier = Modifier.size(14.dp).clickable { viewModel.deletePair(p.id) }
                                )
                            }
                        }
                    }
                }
            }
        }

        // 2. Screenshot Upload + OCR Auto-Fill
        CarbonCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Chart Screenshot (OCR)", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Text("Grey=Entry • Green=TP • Red=SL", color = CarbonColors.TextMuted, fontSize = 11.sp)
                }
                OutlinedButton(
                    onClick = { imagePicker.launch("image/*") },
                    border = BorderStroke(1.dp, palette.accent)
                ) {
                    Icon(Icons.Rounded.DocumentScanner, contentDescription = null, tint = palette.accent, modifier = Modifier.size(16.dp))
                    Text(" Upload", color = palette.accent, fontSize = 12.sp)
                }
            }
            previewBitmap?.let { bmp ->
                Spacer(Modifier.height(10.dp))
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "Screenshot Preview",
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(160.dp)
                        .clip(RoundedCornerShape(10.dp)),
                    contentScale = ContentScale.Crop
                )
            }
        }

        // 3. Minus-safe Profit / Loss Toggle + Input
        CarbonCard {
            Text("Profit / Loss ($)", color = CarbonColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val profitColor = if (isProfit) SemanticColors.ProfitPrimary else CarbonColors.Surface
                val lossColor = if (!isProfit) SemanticColors.LossPrimary else CarbonColors.Surface
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(profitColor)
                        .clickable { isProfit = true }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("+ Profit", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(lossColor)
                        .clickable { isProfit = false }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("− Loss", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
            }
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = pnlInput,
                onValueChange = { pnlInput = it },
                label = { Text(if (isProfit) "Profit Amount ($)" else "Loss Amount (-$)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                colors = fieldColors,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(4.dp))
            val previewSigned = TradeCalculations.applyPnlSign(pnlInput, isProfit)
            Text(
                "Saved value: $previewSigned",
                color = if (isProfit) SemanticColors.ProfitBright else SemanticColors.LossBright,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold
            )
        }

        // 4. Trade Fields
        CarbonCard {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("BUY", "SELL").forEach { s ->
                    val active = side == s
                    val col = if (s == "BUY") SemanticColors.ProfitPrimary else SemanticColors.LossPrimary
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (active) col else CarbonColors.Surface)
                            .clickable { side = s }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(s, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = entry, onValueChange = { entry = it }, label = { Text("Entry") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.weight(1f))
                OutlinedTextField(value = exit, onValueChange = { exit = it }, label = { Text("Exit") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = sl, onValueChange = { sl = it }, label = { Text("SL") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.weight(1f))
                OutlinedTextField(value = tp, onValueChange = { tp = it }, label = { Text("TP") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = lots, onValueChange = { lots = it }, label = { Text("Lot Size") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), colors = fieldColors, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes") }, colors = fieldColors, modifier = Modifier.fillMaxWidth())
        }

        state.message?.let { Text(it, color = SemanticColors.ProfitBright, fontSize = 12.sp) }
        state.error?.let { Text(it, color = SemanticColors.LossBright, fontSize = 12.sp) }

        AccentPrimaryButton(
            text = if (state.isLoading) "Saving…" else "Save Trade",
            enabled = !state.isLoading && entry.isNotBlank() && sl.isNotBlank() && exit.isNotBlank(),
            onClick = {
                val signed = TradeCalculations.applyPnlSign(pnlInput, isProfit)
                viewModel.submitTrade(
                    symbol = selectedPair,
                    side = side,
                    entry = entry,
                    sl = sl,
                    tp = tp,
                    exit = exit,
                    lots = lots,
                    signedPnl = signed,
                    notes = notes,
                    screenshotBase64 = screenshotBase64,
                    screenshotMime = "image/jpeg"
                )
            }
        )
        Spacer(Modifier.height(20.dp))
    }

    if (showAddPairDialog) {
        val preview = PairClassifier.classify(newPairText)
        AlertDialog(
            onDismissRequest = { showAddPairDialog = false },
            containerColor = CarbonColors.Card,
            title = { Text("Add Custom Pair", color = CarbonColors.TextPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = newPairText,
                        onValueChange = { newPairText = it },
                        label = { Text("e.g. XAU/USD, BTC/USD, USOIL") },
                        singleLine = true,
                        colors = fieldColors
                    )
                    if (newPairText.isNotBlank()) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            PairIcon(symbol = preview.symbol, assetClass = preview.assetClass, size = 22.dp)
                            Text("Detected: ${preview.displayWithBadge}", color = CarbonColors.TextSecondary, fontSize = 13.sp)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    viewModel.addPair(newPairText)
                    newPairText = ""
                    showAddPairDialog = false
                }) {
                    Text("Save", color = palette.accent, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showAddPairDialog = false }) {
                    Text("Cancel", color = CarbonColors.TextMuted)
                }
            }
        )
    }
}
