package com.mama.educator.auth

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Offline RFC 6238 HMAC-SHA1 TOTP verifier with replay-step tracking and
 * Android Keystore AES-GCM secret sealing for Parent Gate isolation.
 *
 * Security invariants:
 * - Never logs raw Base32 secrets, sealed blobs, or entered TOTP codes.
 * - Rejects replayed time steps (lastVerifiedStep tracking).
 * - Seals the TOTP seed inside hardware-backed Android Keystore where available.
 */
class LocalTotpVerifier(
    private val keyAlias: String = DEFAULT_KEY_ALIAS,
    private val periodSeconds: Long = 30L,
    private val digits: Int = 6,
    private val validWindow: Int = 1,
) {
    data class VerificationResult(
        val verified: Boolean,
        val matchedStep: Long? = null,
        val reason: String? = null,
    )

    private var lastVerifiedStep: Long = -1L

    fun verify(
        base32Secret: String,
        code: String,
        nowEpochSeconds: Long = System.currentTimeMillis() / 1000L,
        persistedLastVerifiedStep: Long = lastVerifiedStep,
    ): VerificationResult {
        val normalizedCode = code.trim()
        if (normalizedCode.length != digits || !normalizedCode.all { it.isDigit() }) {
            return VerificationResult(verified = false, reason = "INVALID_FORMAT")
        }

        val keyBytes = decodeBase32(base32Secret)
        if (keyBytes.isEmpty()) {
            return VerificationResult(verified = false, reason = "INVALID_SECRET")
        }

        val currentStep = Math.floorDiv(nowEpochSeconds, periodSeconds)
        for (offset in -validWindow..validWindow) {
            val candidateStep = currentStep + offset
            if (candidateStep <= persistedLastVerifiedStep) {
                continue
            }
            val expected = generateCode(keyBytes, candidateStep)
            if (constantTimeEquals(expected, normalizedCode)) {
                lastVerifiedStep = candidateStep
                return VerificationResult(verified = true, matchedStep = candidateStep)
            }
        }
        return VerificationResult(verified = false, reason = "CODE_MISMATCH_OR_REPLAYED")
    }

    fun generateCode(secretBytes: ByteArray, timeStep: Long): String {
        val counterBytes = ByteBuffer.allocate(8).putLong(timeStep).array()
        val mac = Mac.getInstance("HmacSHA1")
        mac.init(SecretKeySpec(secretBytes, "HmacSHA1"))
        val digest = mac.doFinal(counterBytes)

        val offset = digest[digest.size - 1].toInt() and 0x0F
        val binary =
            ((digest[offset].toInt() and 0x7F) shl 24) or
                ((digest[offset + 1].toInt() and 0xFF) shl 16) or
                ((digest[offset + 2].toInt() and 0xFF) shl 8) or
                (digest[offset + 3].toInt() and 0xFF)

        val mod = pow10(digits)
        return (binary % mod).toString().padStart(digits, '0')
    }

    /** Returns true when device clock differs from server time by more than [thresholdSeconds]. */
    fun isClockSkewSuspicious(
        serverEpochSeconds: Long,
        localEpochSeconds: Long = System.currentTimeMillis() / 1000L,
        thresholdSeconds: Long = CLOCK_SKEW_THRESHOLD_SECONDS,
    ): Boolean = kotlin.math.abs(serverEpochSeconds - localEpochSeconds) > thresholdSeconds

    /** Seal the raw Base32 TOTP secret using Android Keystore AES-256-GCM. */
    fun sealSecret(plainBase32Secret: String): String {
        val secretKey = getOrCreateKeystoreKey()
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plainBase32Secret.toByteArray(Charsets.UTF_8))

        val packed = ByteArray(1 + iv.size + ciphertext.size)
        packed[0] = iv.size.toByte()
        System.arraycopy(iv, 0, packed, 1, iv.size)
        System.arraycopy(ciphertext, 0, packed, 1 + iv.size, ciphertext.size)
        return Base64.encodeToString(packed, Base64.NO_WRAP)
    }

    /** Unseal a previously sealed TOTP secret using Android Keystore AES-256-GCM. */
    fun unsealSecret(sealedBlob: String): String {
        val packed = Base64.decode(sealedBlob, Base64.NO_WRAP)
        require(packed.size > 2) { "Malformed sealed secret payload" }
        val ivLen = packed[0].toInt() and 0xFF
        require(ivLen in 12..16 && packed.size > 1 + ivLen) { "Invalid IV length in sealed secret" }

        val iv = packed.copyOfRange(1, 1 + ivLen)
        val ciphertext = packed.copyOfRange(1 + ivLen, packed.size)
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        val spec = GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKeystoreKey(), spec)
        return String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }

    private fun getOrCreateKeystoreKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(keyAlias, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun constantTimeEquals(a: String, b: String): Boolean =
        MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))

    private fun pow10(exp: Int): Int {
        var result = 1
        repeat(exp) { result *= 10 }
        return result
    }

    companion object {
        const val DEFAULT_KEY_ALIAS = "mama_parent_totp_seed_key"
        const val CLOCK_SKEW_THRESHOLD_SECONDS = 60L
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_LENGTH_BITS = 128

        private const val BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

        /** Strict RFC 4648 Base32 decoder (ignores spaces, hyphens, and '=' padding). */
        fun decodeBase32(input: String): ByteArray {
            val cleaned = input.uppercase().filter { it != '=' && it != ' ' && it != '-' }
            if (cleaned.isEmpty()) return ByteArray(0)

            val output = ArrayList<Byte>((cleaned.length * 5) / 8)
            var buffer = 0
            var bitsLeft = 0
            for (ch in cleaned) {
                val value = BASE32_ALPHABET.indexOf(ch)
                if (value < 0) return ByteArray(0)
                buffer = (buffer shl 5) or value
                bitsLeft += 5
                if (bitsLeft >= 8) {
                    bitsLeft -= 8
                    output.add(((buffer shr bitsLeft) and 0xFF).toByte())
                }
            }
            return output.toByteArray()
        }
    }
}
