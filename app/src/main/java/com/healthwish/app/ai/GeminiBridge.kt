package com.healthwish.app.ai

import android.content.Context
import android.graphics.BitmapFactory
import android.util.Base64
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.Content
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.healthwish.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Firebase AI Logic bridge — calls Google's Gemini models via Gemini Developer API
 * WITHOUT embedding any raw Gemini API key in the APK.
 * Protected by Firebase App Check (Debug provider in debug builds, Play Integrity in release).
 */
class GeminiBridge(private val context: Context) {

    private val prefs = context.getSharedPreferences("hw_gemini_prefs", Context.MODE_PRIVATE)

    companion object {
        const val DEFAULT_MODEL = "gemini-2.5-flash"
        private const val KEY_MODEL = "gemini_model"
        private const val TAG = "HealthWishGemini"
    }

    fun getModel(): String = prefs.getString(KEY_MODEL, DEFAULT_MODEL) ?: DEFAULT_MODEL

    fun setModel(model: String) {
        val cleaned = model.trim().ifBlank { DEFAULT_MODEL }
        prefs.edit().putString(KEY_MODEL, cleaned).apply()
    }

    fun getAppCheckDebugToken(): String {
        if (!BuildConfig.DEBUG) return ""
        return try {
            val persistenceKey = com.google.firebase.FirebaseApp.getInstance().persistenceKey
            val storeName = "com.google.firebase.appcheck.debug.store.$persistenceKey"
            val sp = context.getSharedPreferences(storeName, Context.MODE_PRIVATE)
            sp.getString("com.google.firebase.appcheck.debug.DEBUG_SECRET", "") ?: ""
        } catch (e: Exception) {
            ""
        }
    }

    fun getStatusInfo(): String {
        return if (BuildConfig.DEBUG) {
            val tok = getAppCheckDebugToken()
            if (tok.isNotBlank()) "Model: ${getModel()} · Debug App Check ready"
            else "Model: ${getModel()} · Debug build (Test Gemini dabate hi App Check token ban jayega)"
        } else {
            "Model: ${getModel()} · Release (Play Integrity App Check)"
        }
    }

    suspend fun generateFromJson(requestJson: String): String = withContext(Dispatchers.IO) {
        val req = JSONObject(requestJson)
        val modelName = req.optString("model", getModel()).ifBlank { getModel() }
        val systemText = req.optString("system", "")
        val jsonMode = req.optBoolean("jsonMode", false)
        val temperature = req.optDouble("temperature", 0.25).toFloat()
        val maxTokens = req.optInt("maxTokens", 1024).coerceIn(64, 4096)
        val turnsArr = req.optJSONArray("turns")

        val config = generationConfig {
            this.temperature = temperature
            this.maxOutputTokens = maxTokens
            if (jsonMode) {
                this.responseMimeType = "application/json"
            }
        }

        val systemInstruction = if (systemText.isNotBlank()) {
            content("system") { text(systemText) }
        } else {
            null
        }

        val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
            modelName = modelName,
            generationConfig = config,
            systemInstruction = systemInstruction
        )

        val contents = mutableListOf<Content>()
        if (turnsArr != null) {
            for (i in 0 until turnsArr.length()) {
                val t = turnsArr.optJSONObject(i) ?: continue
                val role = if (t.optString("role") == "model") "model" else "user"
                val text = t.optString("text", "")
                val imageDataUrl = t.optString("imageDataUrl", "")

                contents += content(role) {
                    if (text.isNotBlank()) {
                        text(text)
                    }
                    if (imageDataUrl.isNotBlank()) {
                        decodeDataUrl(imageDataUrl)?.let { (mime, bytes) ->
                            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                            if (bmp != null) {
                                image(bmp)
                            } else {
                                inlineData(bytes, mime)
                            }
                        }
                    }
                }
            }
        }

        if (contents.isEmpty()) {
            contents += content("user") { text("hello") }
        }

        try {
            val response = model.generateContent(*contents.toTypedArray())
            val out = response.text ?: ""
            if (out.isBlank()) throw IllegalStateException("Gemini ne khaali reply diya — dobara try karo")
            out
        } catch (e: Exception) {
            Log.e(TAG, "Gemini call failed", e)
            throw RuntimeException(friendlyError(e))
        }
    }

    private fun decodeDataUrl(dataUrl: String): Pair<String, ByteArray>? {
        return try {
            val comma = dataUrl.indexOf(',')
            if (comma <= 0) return null
            val header = dataUrl.substring(0, comma)
            val b64 = dataUrl.substring(comma + 1)
            val mime = Regex("^data:([^;,]+)").find(header)?.groupValues?.get(1) ?: "image/jpeg"
            mime to Base64.decode(b64, Base64.DEFAULT)
        } catch (e: Exception) {
            Log.w(TAG, "Image decode failed: ${e.message}")
            null
        }
    }

    private fun friendlyError(e: Exception): String {
        val m = e.message ?: e.javaClass.simpleName
        return when {
            m.contains("403", true) || m.contains("APP_CHECK", true) || m.contains("App Check", true) ->
                "Firebase App Check token verify nahi hua. Neeche 'App Check Debug Token' Copy dabao → Firebase Console > App Check > Manage debug tokens me add karke Save karo, phir Test Gemini dabao."
            m.contains("SERVICE_DISABLED", true) || m.contains("firebasevertexai", true) || m.contains("AI Logic", true) || m.contains("not been used", true) ->
                "Firebase Console > Build > AI Logic > Get started (Gemini Developer API - free tier) enable karo."
            m.contains("NOT_FOUND", true) && m.contains("model", true) ->
                "Model '${getModel()}' available nahi mila — Settings me gemini-2.5-flash ya gemini-4-hydrogen try karo."
            else -> m.take(220)
        }
    }
}
