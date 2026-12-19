package com.mama.educator.auth

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.lifecycle.SavedStateHandle
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * Persists Parent Gate enrollment state across process recreation and
 * app-switching to Google Authenticator via [SavedStateHandle].
 */
class TotpEnrollmentStateHolder(private val savedStateHandle: SavedStateHandle) {
    val otpauthUri: StateFlow<String> = savedStateHandle.getStateFlow(KEY_OTPAUTH_URI, "")
    val setupKeyBase32: StateFlow<String> = savedStateHandle.getStateFlow(KEY_SETUP_KEY, "")
    val totpInput: StateFlow<String> = savedStateHandle.getStateFlow(KEY_TOTP_INPUT, "")
    val enrollmentStep: StateFlow<String> = savedStateHandle.getStateFlow(KEY_STEP, STEP_SIGN_IN)
    val errorMessage: StateFlow<String?> = savedStateHandle.getStateFlow(KEY_ERROR, null)
    val clockSkewSeconds: StateFlow<Long> = savedStateHandle.getStateFlow(KEY_CLOCK_SKEW_SEC, 0L)

    fun saveEnrollmentBundle(uri: String, base32Key: String) {
        savedStateHandle[KEY_OTPAUTH_URI] = uri
        savedStateHandle[KEY_SETUP_KEY] = base32Key
        savedStateHandle[KEY_STEP] = STEP_VERIFY_TOTP
        savedStateHandle[KEY_ERROR] = null
    }

    fun updateTotpInput(value: String) {
        savedStateHandle[KEY_TOTP_INPUT] = value.filter { it.isDigit() }.take(6)
        savedStateHandle[KEY_ERROR] = null
    }

    fun updateClockSkew(deltaSeconds: Long) {
        savedStateHandle[KEY_CLOCK_SKEW_SEC] = deltaSeconds
    }

    fun setError(message: String?) {
        savedStateHandle[KEY_ERROR] = message
    }

    fun moveToStep(step: String) {
        savedStateHandle[KEY_STEP] = step
    }

    fun clearSecrets() {
        savedStateHandle[KEY_OTPAUTH_URI] = ""
        savedStateHandle[KEY_SETUP_KEY] = ""
        savedStateHandle[KEY_TOTP_INPUT] = ""
    }

    companion object {
        const val STEP_SIGN_IN = "SIGN_IN"
        const val STEP_VERIFY_TOTP = "VERIFY_TOTP"

        private const val KEY_OTPAUTH_URI = "parent_gate_otpauth_uri"
        private const val KEY_SETUP_KEY = "parent_gate_setup_key"
        private const val KEY_TOTP_INPUT = "parent_gate_totp_input"
        private const val KEY_STEP = "parent_gate_step"
        private const val KEY_ERROR = "parent_gate_error"
        private const val KEY_CLOCK_SKEW_SEC = "parent_gate_clock_skew_sec"
    }
}

/**
 * Isolated Parent Gate UI combining:
 * 1. Credential Manager Google Sign-In (parent only; zero child login).
 * 2. Google Authenticator enrollment (otpauth:// ACTION_VIEW + Copy Setup Key + QR placeholder).
 * 3. SavedStateHandle persistence across app switches.
 * 4. Clock-skew warning banner (>60s).
 */
@Composable
fun TotpParentGateScreen(
    stateHolder: TotpEnrollmentStateHolder,
    webClientId: String,
    onGoogleIdTokenReceived: (String) -> Unit,
    onVerifyTotpCode: (String) -> Unit,
    onBackToChildLauncher: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val otpauthUri by stateHolder.otpauthUri.collectAsState()
    val setupKey by stateHolder.setupKeyBase32.collectAsState()
    val totpInput by stateHolder.totpInput.collectAsState()
    val step by stateHolder.enrollmentStep.collectAsState()
    val errorMessage by stateHolder.errorMessage.collectAsState()
    val clockSkewSeconds by stateHolder.clockSkewSeconds.collectAsState()

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = "Parent Gate",
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = "Grown-up verification keeps child play calm, private, and ad-free.",
            style = MaterialTheme.typography.bodyMedium,
        )

        if (kotlin.math.abs(clockSkewSeconds) > LocalTotpVerifier.CLOCK_SKEW_THRESHOLD_SECONDS) {
            ClockSkewBanner(skewSeconds = clockSkewSeconds)
        }

        if (step == TotpEnrollmentStateHolder.STEP_SIGN_IN) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        text = "Step 1: Sign in with your parent Google account",
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Button(
                        onClick = {
                            scope.launch {
                                launchCredentialManagerGoogleSignIn(
                                    context = context,
                                    webClientId = webClientId,
                                    onSuccess = onGoogleIdTokenReceived,
                                    onError = { msg -> stateHolder.setError(msg) },
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Continue with Google")
                    }
                }
            }
        } else {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        text = "Step 2: Connect Google Authenticator",
                        style = MaterialTheme.typography.titleMedium,
                    )

                    if (otpauthUri.isNotBlank() || setupKey.isNotBlank()) {
                        // QR Placeholder box (replace with QR bitmap renderer in release build)
                        Box(
                            modifier = Modifier
                                .size(180.dp)
                                .align(Alignment.CenterHorizontally)
                                .background(Color(0xFFF3F4F6), RoundedCornerShape(12.dp))
                                .border(1.dp, Color(0xFFD1D5DB), RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "Authenticator QR\nPlaceholder",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Button(
                                onClick = {
                                    if (otpauthUri.isNotBlank()) {
                                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(otpauthUri))
                                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                        runCatching { context.startActivity(intent) }
                                            .onFailure {
                                                stateHolder.setError("No authenticator app found. Copy the setup key instead.")
                                            }
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Open Authenticator")
                            }

                            OutlinedButton(
                                onClick = {
                                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    clipboard.setPrimaryClip(ClipData.newPlainText("Mama Setup Key", setupKey))
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Copy Setup Key")
                            }
                        }
                    }

                    OutlinedTextField(
                        value = totpInput,
                        onValueChange = stateHolder::updateTotpInput,
                        label = { Text("6-digit Authenticator Code") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Button(
                        onClick = { onVerifyTotpCode(totpInput) },
                        enabled = totpInput.length == 6,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Unlock Parent Console")
                    }
                }
            }
        }

        errorMessage?.let { msg ->
            Text(
                text = msg,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall,
            )
        }

        Spacer(modifier = Modifier.height(8.dp))
        OutlinedButton(onClick = onBackToChildLauncher) {
            Text("Back to Child Avatars")
        }
    }
}

@Composable
private fun ClockSkewBanner(skewSeconds: Long) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF3CD)),
    ) {
        Text(
            text = "Device clock is off by ${kotlin.math.abs(skewSeconds)}s (>60s). " +
                "Enable automatic date & time so Authenticator codes match.",
            color = Color(0xFF664D03),
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.padding(12.dp),
        )
    }
}

private suspend fun launchCredentialManagerGoogleSignIn(
    context: Context,
    webClientId: String,
    onSuccess: (String) -> Unit,
    onError: (String) -> Unit,
) {
    if (webClientId.isBlank()) {
        onError("Google Sign-In is not configured in this build.")
        return
    }
    try {
        val credentialManager = CredentialManager.create(context)
        val googleIdOption = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(webClientId)
            .setAutoSelectEnabled(false)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()
        val result = credentialManager.getCredential(context = context, request = request)
        val credential = GoogleIdTokenCredential.createFrom(result.credential.data)
        onSuccess(credential.idToken)
    } catch (ex: Exception) {
        onError("Sign-in cancelled or unavailable. Please try again.")
    }
}
