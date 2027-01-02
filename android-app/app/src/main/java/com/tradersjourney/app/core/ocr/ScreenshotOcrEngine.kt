package com.tradersjourney.app.core.ocr

import android.graphics.Bitmap
import android.graphics.Color
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.tradersjourney.app.core.network.AxisBoxDto
import com.tradersjourney.app.core.network.OcrParseRequest
import com.tradersjourney.app.core.network.TradersJourneyApi
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

class ScreenshotOcrEngine(private val api: TradersJourneyApi) {
    private val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

    suspend fun recognizeAndParse(
        bitmap: Bitmap,
        base64Image: String?,
        mimeType: String = "image/jpeg",
        isProfitOutcome: Boolean? = null
    ): Pair<String, ParsedOcrTrade> {
        val rawText = runMlKit(bitmap)
        val axisBoxes = detectRightAxisBoxes(bitmap)
        val local = TradingViewOcrParser.parse(rawText, axisBoxes, isProfitOutcome)

        return try {
            val remote = api.parseOcr(
                OcrParseRequest(
                    mimeType = mimeType,
                    imageBase64 = if (rawText.isBlank() && axisBoxes.isEmpty()) base64Image else null,
                    rawText = rawText.ifBlank { null },
                    axisBoxes = axisBoxes.map {
                        AxisBoxDto(
                            color = it.color.name.lowercase(),
                            price = it.price,
                            y = it.y.toDouble()
                        )
                    }.ifEmpty { null },
                    outcomeHint = isProfitOutcome?.let { if (it) "profit" else "loss" }
                )
            )
            val merged = ParsedOcrTrade(
                pair = remote.pair ?: local.pair,
                assetClass = remote.assetClass ?: local.assetClass,
                side = remote.side ?: local.side,
                lots = remote.lots ?: local.lots,
                entry = remote.entry ?: local.entry,
                exit = remote.exit ?: local.exit,
                sl = remote.sl ?: local.sl,
                tp = remote.tp ?: local.tp,
                pnl = remote.pnl ?: local.pnl,
                date = remote.date ?: local.date,
                time = remote.closeTime ?: remote.openTime ?: local.time,
                confidence = remote.confidence ?: local.confidence,
                detectedFields = if (remote.detectedFields.isNotEmpty()) remote.detectedFields else local.detectedFields
            )
            rawText to merged
        } catch (_: Exception) {
            rawText to local
        }
    }

    private suspend fun runMlKit(bitmap: Bitmap): String = suspendCancellableCoroutine { cont ->
        val image = InputImage.fromBitmap(bitmap, 0)
        recognizer.process(image)
            .addOnSuccessListener { result ->
                if (cont.isActive) cont.resume(result.text ?: "")
            }
            .addOnFailureListener {
                if (cont.isActive) cont.resume("")
            }
    }

    private fun detectRightAxisBoxes(bitmap: Bitmap): List<RightAxisBox> {
        if (bitmap.width < 100 || bitmap.height < 100) return emptyList()
        val cropX = (bitmap.width * 0.78f).toInt()
        val cropW = bitmap.width - cropX
        val crop = Bitmap.createBitmap(bitmap, cropX, 0, cropW, bitmap.height)
        val found = mutableListOf<RightAxisBox>()
        val stepY = (crop.height / 80).coerceAtLeast(1)
        val hsv = FloatArray(3)
        var greenY = -1f
        var redY = -1f
        var greyY = -1f

        for (y in 0 until crop.height step stepY) {
            var greenCount = 0
            var redCount = 0
            var greyCount = 0
            for (x in 0 until crop.width step 4) {
                val px = crop.getPixel(x, y)
                Color.colorToHSV(px, hsv)
                val h = hsv[0]
                val s = hsv[1]
                val v = hsv[2]
                when {
                    s > 0.35f && v > 0.25f && h in 95f..170f -> greenCount++
                    s > 0.35f && v > 0.25f && (h <= 20f || h >= 340f) -> redCount++
                    s < 0.12f && v in 0.22f..0.45f -> greyCount++
                }
            }
            val threshold = (crop.width / 4) * 0.35f
            if (greenY < 0 && greenCount > threshold) greenY = y.toFloat()
            if (redY < 0 && redCount > threshold) redY = y.toFloat()
            if (greyY < 0 && greyCount > threshold) greyY = y.toFloat()
        }

        if (greyY >= 0) found.add(RightAxisBox(AxisBoxColor.GREY, "", greyY))
        if (greenY >= 0) found.add(RightAxisBox(AxisBoxColor.GREEN, "", greenY))
        if (redY >= 0) found.add(RightAxisBox(AxisBoxColor.RED, "", redY))
        return found.filter { it.price.isNotBlank() }
    }
}
