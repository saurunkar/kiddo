package com.mama.educator.child

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * Interactive Compose engines for Mama's five child-friendly modalities:
 * Tap, DragDrop, Sort, Trace, and VoiceTurn (with scoped mic & offline touch fallback).
 */

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TapActivityEngine(
    prompt: String,
    targetIds: List<String>,
    correctTargetIds: Set<String>,
    gentleRetryCue: String,
    onComplete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var feedback by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = prompt, style = MaterialTheme.typography.titleMedium)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            targetIds.forEach { targetId ->
                Button(
                    onClick = {
                        if (targetId in correctTargetIds) {
                            feedback = "Yay! You found it!"
                            onComplete()
                        } else {
                            feedback = gentleRetryCue
                        }
                    },
                ) {
                    Text(targetId)
                }
            }
        }
        feedback?.let { Text(text = it, style = MaterialTheme.typography.bodyMedium) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DragDropActivityEngine(
    prompt: String,
    draggableIds: List<String>,
    dropZoneMap: Map<String, String>,
    gentleRetryCue: String,
    onComplete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedItem by remember { mutableStateOf<String?>(null) }
    val matched = remember { mutableStateListOf<String>() }
    var feedback by remember { mutableStateOf<String?>(null) }
    val zones = remember(dropZoneMap) { dropZoneMap.values.distinct() }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = prompt, style = MaterialTheme.typography.titleMedium)

        // Accessible tap-to-pick or drag-equivalent selector for little fingers (ages 4–6).
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            draggableIds.filter { it !in matched }.forEach { itemId ->
                OutlinedButton(onClick = { selectedItem = itemId }) {
                    Text(if (selectedItem == itemId) "[$itemId]" else itemId)
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            zones.forEach { zone ->
                Card(
                    onClick = {
                        val item = selectedItem ?: return@Card
                        if (dropZoneMap[item] == zone) {
                            matched += item
                            selectedItem = null
                            feedback = "Gentle match!"
                            if (matched.size >= dropZoneMap.size) onComplete()
                        } else {
                            feedback = gentleRetryCue
                        }
                    },
                    modifier = Modifier.weight(1f),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(text = zone, fontWeight = FontWeight.Medium)
                    }
                }
            }
        }
        feedback?.let { Text(text = it, style = MaterialTheme.typography.bodyMedium) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SortActivityEngine(
    prompt: String,
    buckets: List<String>,
    itemBucketMap: Map<String, String>,
    gentleRetryCue: String,
    onComplete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val remaining = remember(itemBucketMap) { mutableStateListOf(*itemBucketMap.keys.toTypedArray()) }
    var feedback by remember { mutableStateOf<String?>(null) }
    val currentItem = remaining.firstOrNull()

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = prompt, style = MaterialTheme.typography.titleMedium)

        if (currentItem != null) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Where does \"$currentItem\" belong?",
                    modifier = Modifier.padding(16.dp),
                    style = MaterialTheme.typography.titleSmall,
                )
            }
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                buckets.forEach { bucket ->
                    Button(
                        onClick = {
                            if (itemBucketMap[currentItem] == bucket) {
                                remaining.remove(currentItem)
                                feedback = "Nicely sorted!"
                                if (remaining.isEmpty()) onComplete()
                            } else {
                                feedback = gentleRetryCue
                            }
                        },
                    ) {
                        Text(bucket)
                    }
                }
            }
        }
        feedback?.let { Text(text = it, style = MaterialTheme.typography.bodyMedium) }
    }
}

@Composable
fun TraceActivityEngine(
    prompt: String,
    glyph: String,
    gentleRetryCue: String,
    onComplete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val points = remember { mutableStateListOf<Offset>() }
    var feedback by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = prompt, style = MaterialTheme.typography.titleMedium)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(220.dp)
                .background(Color(0xFFFFFBEB), RoundedCornerShape(16.dp))
                .border(2.dp, Color(0xFFF59E0B), RoundedCornerShape(16.dp))
                .pointerInput(Unit) {
                    detectDragGestures(
                        onDrag = { change, _ ->
                            change.consume()
                            points += change.position
                        },
                        onDragEnd = {
                            if (points.size >= 10) {
                                feedback = "Beautiful tracing of '$glyph'!"
                                onComplete()
                            } else {
                                feedback = gentleRetryCue
                            }
                        },
                    )
                },
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = glyph,
                style = MaterialTheme.typography.displayLarge,
                color = Color(0x4492400E),
            )
            Canvas(modifier = Modifier.matchParentSize()) {
                if (points.size > 1) {
                    val path = Path().apply {
                        moveTo(points.first().x, points.first().y)
                        for (idx in 1 until points.size) {
                            lineTo(points[idx].x, points[idx].y)
                        }
                    }
                    drawPath(
                        path = path,
                        color = Color(0xFFD97706),
                        style = Stroke(width = 14f, cap = StrokeCap.Round),
                    )
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(onClick = { points.clear(); feedback = null }) {
                Text("Trace Again")
            }
        }
        feedback?.let { Text(text = it, style = MaterialTheme.typography.bodyMedium) }
    }
}

/**
 * VoiceTurn activity engine.
 *
 * Privacy & Play Families invariants:
 * - Microphone capture is scoped strictly to the active turn and released on dispose/end.
 * - Falls back gracefully to offline touch choices when live voice is disabled, offline,
 *   unconsented, or microphone permission is denied.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VoiceTurnActivityEngine(
    prompt: String,
    liveVoiceAvailable: Boolean,
    offlineTouchChoices: List<String>,
    onStartMicTurn: () -> Unit,
    onStopMicTurn: () -> Unit,
    onSelectTouchChoice: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    var micActive by remember { mutableStateOf(false) }

    // Guarantee microphone is released whenever this scene leaves composition.
    DisposableEffect(Unit) {
        onDispose {
            if (micActive) {
                micActive = false
                onStopMicTurn()
            }
        }
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = prompt, style = MaterialTheme.typography.titleMedium)

        if (liveVoiceAvailable) {
            Button(
                onClick = {
                    if (micActive) {
                        micActive = false
                        onStopMicTurn()
                    } else {
                        micActive = true
                        onStartMicTurn()
                    }
                },
            ) {
                Text(if (micActive) "Done Speaking" else "Tap to Talk with Mama")
            }
        } else {
            Text(
                text = "Offline play mode: tap an answer below!",
                style = MaterialTheme.typography.bodySmall,
            )
        }

        if (offlineTouchChoices.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                offlineTouchChoices.forEach { choice ->
                    OutlinedButton(
                        onClick = {
                            if (micActive) {
                                micActive = false
                                onStopMicTurn()
                            }
                            onSelectTouchChoice(choice)
                        },
                    ) {
                        Text(choice)
                    }
                }
            }
        }
    }
}
