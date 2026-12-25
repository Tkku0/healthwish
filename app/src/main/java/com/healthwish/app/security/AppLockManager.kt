package com.healthwish.app.security

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.MessageDigest
import java.security.SecureRandom
import android.util.Base64

/**
 * Password-only App Lock manager.
 * Biometric / fingerprint / face unlock is intentionally NOT supported —
 * only the user's screen lock password unlocks the app.
 */
object AppLockManager {
    private const val PREF = "healthwish_password_lock"
    private const val KEY_HASH = "password_hash"
    private const val KEY_SALT = "password_salt"
    private const val KEY_ENABLED = "enabled"

    private fun prefs(ctx: Context) = try {
        EncryptedSharedPreferences.create(
            ctx,
            PREF,
            MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (e: Exception) {
        // Fallback only if keystore gets invalidated after OS restore
        ctx.getSharedPreferences(PREF + "_fallback", Context.MODE_PRIVATE)
    }

    private fun hash(password: String, saltB64: String): String {
        val salt = Base64.decode(saltB64, Base64.NO_WRAP)
        val md = MessageDigest.getInstance("SHA-256")
        md.update(salt)
        md.update(password.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(md.digest(), Base64.NO_WRAP)
    }

    private fun newSalt(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    fun isEnabled(ctx: Context): Boolean {
        val p = prefs(ctx)
        return p.getBoolean(KEY_ENABLED, false) && !p.getString(KEY_HASH, "").isNullOrBlank()
    }

    fun savePassword(ctx: Context, rawPassword: String) {
        val pw = rawPassword.trim()
        if (pw.length < 4) return
        val salt = newSalt()
        val digest = hash(pw, salt)
        prefs(ctx).edit()
            .putString(KEY_SALT, salt)
            .putString(KEY_HASH, digest)
            .putBoolean(KEY_ENABLED, true)
            .apply()
    }

    fun checkPassword(ctx: Context, rawPassword: String): Boolean {
        val p = prefs(ctx)
        val salt = p.getString(KEY_SALT, null) ?: return false
        val savedHash = p.getString(KEY_HASH, null) ?: return false
        val candidateHash = hash(rawPassword.trim(), salt)
        return MessageDigest.isEqual(
            savedHash.toByteArray(Charsets.UTF_8),
            candidateHash.toByteArray(Charsets.UTF_8)
        )
    }

    fun clearPassword(ctx: Context) {
        prefs(ctx).edit()
            .remove(KEY_HASH)
            .remove(KEY_SALT)
            .putBoolean(KEY_ENABLED, false)
            .apply()
    }
}
