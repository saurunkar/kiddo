package com.mama.educator.child

import android.content.Context
import com.mama.educator.contracts.DailyPackV1
import kotlinx.serialization.json.Json
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.security.MessageDigest
import java.util.zip.GZIPInputStream

/**
 * Local-first repository for the 6-month (540 packs) evergreen bank and
 * rolling 14–30 day Wi-Fi GCS cache.
 *
 * Privacy invariant:
 * - Hydrates `{{CHILD_NAME}}` strictly in memory on the device.
 * - Never uploads or logs the child's real display name.
 */
class OfflineEvergreenRepository(
    private val context: Context,
    private val cacheDir: File = File(context.filesDir, "pack_cache_v1"),
    private val json: Json = Json { ignoreUnknownKeys = true },
) {
    /** Read and deserialize all packs from `assets/evergreen_v1/packs_540.jsonl.gz`. */
    fun loadBundledPacks(): List<DailyPackV1> {
        val packs = mutableListOf<DailyPackV1>()
        context.assets.open(EVERGREEN_ASSET_PATH).use { rawStream ->
            GZIPInputStream(rawStream).use { gzipStream ->
                BufferedReader(InputStreamReader(gzipStream, Charsets.UTF_8)).useLines { lines ->
                    lines.filter { it.isNotBlank() }.forEach { line ->
                        packs += json.decodeFromString(DailyPackV1.serializer(), line)
                    }
                }
            }
        }
        return packs
    }

    /** Load a specific bundled pack by age (4/5/6) and curriculum dayIndex (1..180). */
    fun getBundledPack(ageYears: Int, dayIndex: Int): DailyPackV1? =
        loadBundledPacks().firstOrNull { it.ageYears == ageYears && it.dayIndex == dayIndex }

    /**
     * Hydrate `{{CHILD_NAME}}` tokens locally in memory without mutating disk cache
     * or emitting the child's real name to any network call or log.
     */
    fun hydratePackForChild(pack: DailyPackV1, childDisplayName: String): DailyPackV1 {
        val safeName = childDisplayName.trim().ifEmpty { "friend" }
        val hydratedScenes = pack.scenes.map { scene ->
            val template = scene.mamaPromptTemplate ?: scene.mamaPrompt
            val hydratedPrompt = template.replace(CHILD_NAME_PLACEHOLDER, safeName)
            val hydratedLocalized = scene.localizedPrompts.mapValues { (_, text) ->
                text.replace(CHILD_NAME_PLACEHOLDER, safeName)
            }
            scene.copy(
                mamaPrompt = hydratedPrompt,
                localizedPrompts = hydratedLocalized,
            )
        }
        return pack.copy(scenes = hydratedScenes)
    }

    /**
     * Save a Wi-Fi-downloaded pack into the rolling 14–30 day cache only if its
     * SHA-256 digest matches the signed manifest entry.
     */
    fun storeCachedPack(
        packId: String,
        payloadBytes: ByteArray,
        expectedSha256Hex: String,
        retentionDays: Int = DEFAULT_CACHE_RETENTION_DAYS,
    ): Boolean {
        val actual = sha256Hex(payloadBytes)
        if (!actual.equals(expectedSha256Hex, ignoreCase = true)) {
            return false
        }
        if (!cacheDir.exists()) cacheDir.mkdirs()
        val safeId = packId.replace(Regex("[^A-Za-z0-9_\\-]"), "_")
        File(cacheDir, "$safeId.json").writeBytes(payloadBytes)
        File(cacheDir, "$safeId.sha256").writeText(actual.lowercase(), Charsets.UTF_8)
        pruneCache(retentionDays.coerceIn(MIN_CACHE_RETENTION_DAYS, MAX_CACHE_RETENTION_DAYS))
        return true
    }

    /** Verify SHA-256 integrity of a cached pack before returning it. */
    fun readVerifiedCachedPack(packId: String): DailyPackV1? {
        val safeId = packId.replace(Regex("[^A-Za-z0-9_\\-]"), "_")
        val packFile = File(cacheDir, "$safeId.json")
        val hashFile = File(cacheDir, "$safeId.sha256")
        if (!packFile.exists() || !hashFile.exists()) return null

        val bytes = packFile.readBytes()
        val expected = hashFile.readText(Charsets.UTF_8).trim()
        if (!sha256Hex(bytes).equals(expected, ignoreCase = true)) {
            packFile.delete()
            hashFile.delete()
            return null
        }
        return runCatching {
            json.decodeFromString(DailyPackV1.serializer(), bytes.toString(Charsets.UTF_8))
        }.getOrNull()
    }

    /** Keep only packs within the rolling 14–30 day cache window. */
    fun pruneCache(retentionDays: Int = DEFAULT_CACHE_RETENTION_DAYS) {
        if (!cacheDir.exists()) return
        val boundedDays = retentionDays.coerceIn(MIN_CACHE_RETENTION_DAYS, MAX_CACHE_RETENTION_DAYS)
        val cutoffMillis = System.currentTimeMillis() - boundedDays * MILLIS_PER_DAY
        cacheDir.listFiles()?.forEach { file ->
            if (file.isFile && file.lastModified() < cutoffMillis) {
                file.delete()
            }
        }
    }

    companion object {
        const val EVERGREEN_ASSET_PATH = "evergreen_v1/packs_540.jsonl.gz"
        const val CHILD_NAME_PLACEHOLDER = "{{CHILD_NAME}}"
        const val MIN_CACHE_RETENTION_DAYS = 14
        const val DEFAULT_CACHE_RETENTION_DAYS = 21
        const val MAX_CACHE_RETENTION_DAYS = 30
        private const val MILLIS_PER_DAY = 24L * 60L * 60L * 1000L

        fun sha256Hex(bytes: ByteArray): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) {
                sb.append("%02x".format(b))
            }
            return sb.toString()
        }
    }
}
