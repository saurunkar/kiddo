package com.mama.educator.parent

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.mama.educator.contracts.ChildProfileV1
import com.mama.educator.contracts.ConsentReceiptV1
import com.mama.educator.contracts.LanguageTag
import com.mama.educator.contracts.ParentAuditEvent
import com.mama.educator.contracts.UsageQuotaLedgerV1

/**
 * TOTP-elevated Parent Console covering:
 * - VPC consent card (DPDP verifiable parental consent)
 * - 1..5 sibling profile editor (real name, age 4/5/6, all 9 LanguageTags)
 * - 1..30 minute daily cap slider
 * - Book PDF / photo upload trigger
 * - 1-tap quarantine review queue
 * - Parent Usage / Quota dashboard
 * - 1-tap DPDP delete with confirmation dialog
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ParentConsoleScreen(
    consent: ConsentReceiptV1,
    children: List<ChildProfileV1>,
    defaultCapMinutes: Int,
    quarantineItems: List<ParentAuditEvent>,
    usageQuota: UsageQuotaLedgerV1,
    onUpdateConsent: (allowRealName: Boolean, allowBookUploads: Boolean, allowLiveVoice: Boolean) -> Unit,
    onSaveChildProfile: (ChildProfileV1) -> Unit,
    onUpdateDailyCapMinutes: (Int) -> Unit,
    onTriggerBookUpload: () -> Unit,
    onResolveQuarantine: (artifactId: String, approved: Boolean) -> Unit,
    onConfirmDpdpDelete: () -> Unit,
    onExitParentMode: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var capSlider by remember(defaultCapMinutes) { mutableIntStateOf(defaultCapMinutes.coerceIn(1, 30)) }
    var showDeleteDialog by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Parent Console",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
            OutlinedButton(onClick = onExitParentMode) {
                Text("Done")
            }
        }

        // 1. Verifiable Parental Consent (DPDP) card
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Privacy & Consent (DPDP)", style = MaterialTheme.typography.titleMedium)
                ConsentToggleRow(
                    label = "Show child's real name locally",
                    checked = consent.allowRealName,
                    onCheckedChange = { onUpdateConsent(it, consent.allowBookUploads, consent.allowLiveVoice) },
                )
                ConsentToggleRow(
                    label = "Allow book PDF / photo uploads",
                    checked = consent.allowBookUploads,
                    onCheckedChange = { onUpdateConsent(consent.allowRealName, it, consent.allowLiveVoice) },
                )
                ConsentToggleRow(
                    label = "Allow live Gemini voice turns",
                    checked = consent.allowLiveVoice,
                    onCheckedChange = { onUpdateConsent(consent.allowRealName, consent.allowBookUploads, it) },
                )
                Text(
                    text = "Grievance contact: ${consent.grievanceRef}",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }

        // 2. Daily Timer Cap Slider (1..30 min)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = "Daily Play Cap: $capSlider min",
                    style = MaterialTheme.typography.titleMedium,
                )
                Slider(
                    value = capSlider.toFloat(),
                    onValueChange = { capSlider = it.toInt().coerceIn(1, 30) },
                    onValueChangeFinished = { onUpdateDailyCapMinutes(capSlider) },
                    valueRange = 1f..30f,
                    steps = 28,
                )
                Text(
                    text = "Soft wrap begins 2 minutes before lock. Max 30 min/day.",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }

        // 3. Sibling Profiles Editor (1..5)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = "Sibling Profiles (${children.size}/5)",
                    style = MaterialTheme.typography.titleMedium,
                )
                children.take(5).forEach { child ->
                    SiblingEditorRow(child = child, onSave = onSaveChildProfile)
                }
            }
        }

        // 4. Book Upload Trigger
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Personalize with Home Books", style = MaterialTheme.typography.titleMedium)
                Text(
                    text = "Uploads strip EXIF metadata and auto-delete raw files within 24 hours.",
                    style = MaterialTheme.typography.bodySmall,
                )
                Button(
                    onClick = onTriggerBookUpload,
                    enabled = consent.allowBookUploads,
                ) {
                    Text("Upload Book PDF / Photo")
                }
            }
        }

        // 5. 1-Tap Quarantine Review Queue
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Quarantine Review (${quarantineItems.size})",
                    style = MaterialTheme.typography.titleMedium,
                )
                if (quarantineItems.isEmpty()) {
                    Text("Everything is calm and approved.", style = MaterialTheme.typography.bodySmall)
                } else {
                    quarantineItems.forEach { item ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.artifactId, fontWeight = FontWeight.Medium)
                                Text(item.reasons.joinToString(", "), style = MaterialTheme.typography.bodySmall)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                TextButton(onClick = { onResolveQuarantine(item.artifactId, true) }) {
                                    Text("Approve")
                                }
                                TextButton(onClick = { onResolveQuarantine(item.artifactId, false) }) {
                                    Text("Reject")
                                }
                            }
                        }
                    }
                }
            }
        }

        // 6. Parent Usage / Quota Dashboard
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text("Usage & Quota (${usageQuota.planTier.name})", style = MaterialTheme.typography.titleMedium)
                Text("Date (IST): ${usageQuota.periodDateIst}")
                Text("Live voice used: ${usageQuota.liveVoiceSecUsed}s")
                Text("Book uploads today: ${usageQuota.bookUploadsToday}")
                Text("Custom packs today: ${usageQuota.customPacksGeneratedToday}")
            }
        }

        // 7. 1-Tap DPDP Data Deletion
        Button(
            onClick = { showDeleteDialog = true },
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB91C1C)),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Delete Family Data (DPDP)")
        }
    }

    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = { Text("Delete all family data?") },
            text = {
                Text("This permanently erases sibling profiles, timer ledgers, concept cards, and consent records.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showDeleteDialog = false
                        onConfirmDpdpDelete()
                    },
                ) {
                    Text("Delete Permanently", color = Color(0xFFB91C1C))
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteDialog = false }) {
                    Text("Cancel")
                }
            },
        )
    }
}

@Composable
private fun ConsentToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SiblingEditorRow(
    child: ChildProfileV1,
    onSave: (ChildProfileV1) -> Unit,
) {
    var name by remember(child.childId) { mutableStateOf(child.displayName) }
    var age by remember(child.childId) { mutableIntStateOf(child.ageYears) }
    var selectedLanguages by remember(child.childId) { mutableStateOf(child.preferredLanguages.toSet()) }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(64) },
            label = { Text("Child Name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(4, 5, 6).forEach { candidateAge ->
                FilterChip(
                    selected = age == candidateAge,
                    onClick = { age = candidateAge },
                    label = { Text("Age $candidateAge") },
                )
            }
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            LanguageTag.entries.forEach { tag ->
                val isSelected = tag in selectedLanguages
                FilterChip(
                    selected = isSelected,
                    onClick = {
                        selectedLanguages = if (isSelected && selectedLanguages.size > 1) {
                            selectedLanguages - tag
                        } else if (!isSelected && selectedLanguages.size < 5) {
                            selectedLanguages + tag
                        } else {
                            selectedLanguages
                        }
                    },
                    label = { Text(tag.name.lowercase()) },
                )
            }
        }
        OutlinedButton(
            onClick = {
                onSave(
                    child.copy(
                        displayName = name.trim().ifEmpty { child.displayName },
                        ageYears = age,
                        preferredLanguages = selectedLanguages.toList(),
                    )
                )
            },
        ) {
            Text("Save ${child.displayName}")
        }
    }
}
