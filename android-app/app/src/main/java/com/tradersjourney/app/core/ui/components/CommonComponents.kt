package com.tradersjourney.app.core.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Insights
import androidx.compose.material.icons.rounded.ListAlt
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tradersjourney.app.core.theme.CarbonColors
import com.tradersjourney.app.core.theme.LocalTJPalette

/**
 * Matte glass card matching .card / --glass-surface with subtle top inner sheen (--glass-highlight).
 */
@Composable
fun CarbonCard(
    modifier: Modifier = Modifier,
    borderColor: Color = CarbonColors.Border,
    backgroundColor: Color = CarbonColors.Card,
    cornerRadius: Dp = 16.dp,
    contentPadding: Dp = 15.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    val shape = RoundedCornerShape(cornerRadius)
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = backgroundColor,
        shape = shape,
        border = BorderStroke(1.dp, borderColor)
    ) {
        Column(
            modifier = Modifier
                .drawBehind {
                    // Subtle 1px top inner highlight matching inset 0 1px 0 rgba(255,255,255,0.06)
                    drawLine(
                        color = CarbonColors.InnerHighlight,
                        start = Offset(16f, 1f),
                        end = Offset(size.width - 16f, 1f),
                        strokeWidth = 1.5f
                    )
                }
                .padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun AccentPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true
) {
    val palette = LocalTJPalette.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .height(46.dp),
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = palette.accent,
            contentColor = Color.White,
            disabledContainerColor = CarbonColors.CardElevated,
            disabledContentColor = CarbonColors.TextMuted
        )
    ) {
        Text(text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    }
}

@Composable
fun TJTopBar(
    title: String,
    onMenuClick: () -> Unit,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(CarbonColors.Background)
            .padding(horizontal = 10.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Surface(
            color = CarbonColors.CardElevated,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, CarbonColors.Border),
            modifier = Modifier.size(36.dp)
        ) {
            IconButton(onClick = onMenuClick) {
                Icon(Icons.Rounded.Menu, contentDescription = "Menu", tint = CarbonColors.TextPrimary, modifier = Modifier.size(20.dp))
            }
        }
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 12.dp)
        ) {
            Text(
                text = title,
                color = CarbonColors.TextPrimary,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = (-0.2).sp
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    text = subtitle,
                    color = CarbonColors.TextMuted,
                    fontSize = 11.sp
                )
            }
        }
        trailing?.invoke()
    }
}

enum class JournalTab(val label: String, val icon: ImageVector) {
    CALENDAR("Calendar", Icons.Rounded.CalendarMonth),
    ADD("Add", Icons.Rounded.AddCircle),
    TRADES("Trades", Icons.Rounded.ListAlt),
    PERFORMANCE("Performance", Icons.Rounded.Insights)
}

/**
 * 4-Icon Bottom Navigation Bar — shown inside Journal ONLY.
 */
@Composable
fun JournalBottomNavBar(
    selectedTab: JournalTab,
    onSelect: (JournalTab) -> Unit
) {
    val palette = LocalTJPalette.current
    Surface(
        color = CarbonColors.Charcoal,
        border = BorderStroke(1.dp, CarbonColors.Border)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically
        ) {
            JournalTab.entries.forEach { tab ->
                val active = tab == selectedTab
                val bg by animateColorAsState(
                    targetValue = if (active) palette.accentGlow else Color.Transparent,
                    animationSpec = tween(180),
                    label = "tabBg"
                )
                val fg by animateColorAsState(
                    targetValue = if (active) palette.accentText else CarbonColors.TextMuted,
                    animationSpec = tween(180),
                    label = "tabFg"
                )
                Column(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(bg)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null
                        ) { onSelect(tab) }
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = tab.icon,
                        contentDescription = tab.label,
                        tint = fg,
                        modifier = Modifier.size(21.dp)
                    )
                    Text(
                        text = tab.label,
                        color = fg,
                        fontSize = 10.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium
                    )
                }
            }
        }
    }
}

@Composable
fun StatusPill(
    text: String,
    color: Color,
    borderColor: Color = color.copy(alpha = 0.34f)
) {
    Surface(
        color = color.copy(alpha = 0.14f),
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, borderColor)
    ) {
        Text(
            text = text,
            color = color,
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
        )
    }
}
