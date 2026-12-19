package com.mama.educator.child

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.mama.educator.contracts.ChildProfileV1

/**
 * Zero-login sibling avatar card picker.
 *
 * Play Families invariants:
 * - No child login, no email/password, no streaks or rewards manipulation.
 * - Real displayName is rendered locally from device state (never logged/tracked).
 * - Parent Gate is isolated behind an explicit hold-or-parent button affordance.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChildAvatarLauncherScreen(
    children: List<ChildProfileV1>,
    onSelectChild: (ChildProfileV1) -> Unit,
    onOpenParentGate: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Who is playing today?",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
            )
            OutlinedButton(
                onClick = {},
                modifier = Modifier.combinedClickable(
                    onClick = { /* Deliberate long-press isolates Parent Gate from toddler taps. */ },
                    onLongClick = onOpenParentGate,
                ),
            ) {
                Text("Hold for Parents")
            }
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.weight(1f),
        ) {
            items(children, key = { it.childId }) { child ->
                Card(
                    onClick = { onSelectChild(child) },
                    shape = RoundedCornerShape(20.dp),
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(72.dp)
                                .background(avatarAccentColor(child.avatarId), CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = child.displayName.take(1).uppercase(),
                                style = MaterialTheme.typography.headlineMedium,
                                color = Color(0xFF3F2E21),
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        // Local-only real child name rendering (never sent to analytics/logs).
                        Text(
                            text = child.displayName,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = "Age ${child.ageYears}",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        }
    }
}

private fun avatarAccentColor(avatarId: String): Color = when {
    avatarId.contains("mango") -> Color(0xFFFDE68A)
    avatarId.contains("lotus") -> Color(0xFFFBCFE8)
    avatarId.contains("peacock") -> Color(0xFFBFDBFE)
    avatarId.contains("tulsi") -> Color(0xFFBBF7D0)
    else -> Color(0xFFE9D5FF)
}
