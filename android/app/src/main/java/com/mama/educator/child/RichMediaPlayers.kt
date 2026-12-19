package com.mama.educator.child

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import com.airbnb.lottie.compose.LottieAnimation
import com.airbnb.lottie.compose.LottieCompositionSpec
import com.airbnb.lottie.compose.LottieConstants
import com.airbnb.lottie.compose.animateLottieCompositionAsState
import com.airbnb.lottie.compose.rememberLottieComposition
import com.mama.educator.contracts.AnimationCue
import com.mama.educator.contracts.MusicCue
import com.mama.educator.contracts.VideoCue
import kotlin.math.pow

/**
 * Lottie / SVG-vector Mama character expression and lip-sync rig.
 * Falls back cleanly to a warm layered vector drawing if no bundled Lottie file is attached.
 */
@Composable
fun MamaRigPlayer(
    cue: AnimationCue,
    isSpeaking: Boolean,
    lottieAssetPath: String? = null,
    modifier: Modifier = Modifier,
) {
    val compositionResult = if (!lottieAssetPath.isNullOrBlank()) {
        rememberLottieComposition(LottieCompositionSpec.Asset(lottieAssetPath))
    } else {
        null
    }
    val composition = compositionResult?.value

    if (composition != null) {
        val speed = if (isSpeaking && cue.lipSync) 1.25f else 0.9f
        val progress by animateLottieCompositionAsState(
            composition = composition,
            iterations = LottieConstants.IterateForever,
            speed = speed,
        )
        LottieAnimation(
            composition = composition,
            progress = { progress },
            modifier = modifier.size(160.dp),
        )
    } else {
        // Gentle layered vector fallback (zero external network fetches).
        val bgColor = when (cue.state) {
            "happy" -> Color(0xFFFFE5B4)
            "listening" -> Color(0xFFD6F5E3)
            "sleepy" -> Color(0xFFE0E7FF)
            else -> Color(0xFFFFF1D6)
        }
        Canvas(modifier = modifier.size(160.dp)) {
            val radius = size.minDimension / 2.2f
            drawCircle(color = bgColor, radius = radius)
            drawCircle(
                color = Color(0xFFD97706),
                radius = radius,
                style = Stroke(width = 6f),
            )
            // Eyes
            val eyeY = center.y - radius * 0.2f
            drawCircle(color = Color(0xFF3F2E21), radius = radius * 0.08f, center = Offset(center.x - radius * 0.28f, eyeY))
            drawCircle(color = Color(0xFF3F2E21), radius = radius * 0.08f, center = Offset(center.x + radius * 0.28f, eyeY))
            // Mouth reacts softly when speaking / lip-syncing
            if (isSpeaking && cue.lipSync) {
                drawOval(
                    color = Color(0xFFB45309),
                    topLeft = Offset(center.x - radius * 0.16f, center.y + radius * 0.14f),
                    size = Size(radius * 0.32f, radius * 0.24f),
                )
            } else {
                drawArc(
                    color = Color(0xFF3F2E21),
                    startAngle = 15f,
                    sweepAngle = 150f,
                    useCenter = false,
                    topLeft = Offset(center.x - radius * 0.25f, center.y + radius * 0.05f),
                    size = Size(radius * 0.5f, radius * 0.3f),
                    style = Stroke(width = 6f),
                )
            }
        }
    }
}

/**
 * Bounded, action-triggered Media3 micro-video player.
 *
 * Play Families safety invariants:
 * - `playWhenReady = false` (strictly zero autoplay).
 * - Zero recommendations, zero next-video queues, zero endless scrolling.
 * - Releases player resources immediately when leaving the scene.
 */
@Composable
fun BoundedMicroVideoPlayer(
    cue: VideoCue,
    videoUri: Uri,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var userTriggered by remember(cue.videoAssetId) { mutableStateOf(false) }

    val exoPlayer = remember(videoUri) {
        ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(videoUri))
            repeatMode = Player.REPEAT_MODE_OFF
            playWhenReady = false // Autoplay strictly prohibited.
            prepare()
        }
    }

    DisposableEffect(exoPlayer) {
        onDispose {
            exoPlayer.stop()
            exoPlayer.release()
        }
    }

    Card(modifier = modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(200.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (userTriggered) {
                    AndroidView(
                        factory = { ctx ->
                            PlayerView(ctx).apply {
                                player = exoPlayer
                                useController = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth().height(200.dp),
                    )
                } else {
                    Button(
                        onClick = {
                            userTriggered = true
                            exoPlayer.seekTo(0L)
                            exoPlayer.play()
                        },
                    ) {
                        Text("Tap to watch (${cue.durationSec}s)")
                    }
                }
            }

            cue.captionsText?.let { caption ->
                Text(text = caption, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

/**
 * Calm background music / lullaby mixer with automatic -12 dB voice ducking.
 */
class MamaAudioMixer(private val context: Context) {
    private var musicPlayer: ExoPlayer? = null
    private var baseVolume: Float = 1.0f
    private var activeDuckGain: Float = dbToLinearGain(DEFAULT_DUCK_DB)

    fun startMusic(uri: Uri, cue: MusicCue, baseLinearVolume: Float = 0.7f) {
        stopMusic()
        baseVolume = baseLinearVolume.coerceIn(0f, 1f)
        activeDuckGain = dbToLinearGain(cue.duckDuringVoiceDb)

        musicPlayer = ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(uri))
            repeatMode = if (cue.loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            volume = baseVolume
            playWhenReady = true
            prepare()
        }
    }

    /** Duck background music smoothly (default -12 dB) whenever Mama or child speaks. */
    fun setVoiceDucking(isVoiceActive: Boolean) {
        val player = musicPlayer ?: return
        player.volume = if (isVoiceActive) (baseVolume * activeDuckGain) else baseVolume
    }

    fun stopMusic() {
        musicPlayer?.stop()
        musicPlayer?.release()
        musicPlayer = null
    }

    companion object {
        const val DEFAULT_DUCK_DB = -12.0

        fun dbToLinearGain(decibels: Double): Float =
            10.0.pow(decibels / 20.0).toFloat().coerceIn(0f, 1f)
    }
}
