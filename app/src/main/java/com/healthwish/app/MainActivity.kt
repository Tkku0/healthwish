package com.healthwish.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Log
import android.view.ViewGroup
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.ComposeView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.healthwish.app.ai.GeminiBridge
import com.healthwish.app.auth.GoogleAuthBridge
import com.healthwish.app.security.AppLockManager
import com.healthwish.app.ui.LockGate
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var lockOverlay: ComposeView
    private lateinit var geminiBridge: GeminiBridge
    private lateinit var googleAuthBridge: GoogleAuthBridge

    private val isLockedState = mutableStateOf(false)
    private var skipNextLock = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult

        val results: Array<Uri>? = when {
            result.resultCode != Activity.RESULT_OK -> null
            result.data?.clipData != null -> {
                val clip = result.data!!.clipData!!
                Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
            }
            result.data?.data != null -> arrayOf(result.data!!.data!!)
            pendingCameraUri != null -> arrayOf(pendingCameraUri!!)
            else -> null
        }
        pendingCameraUri = null
        cb.onReceiveValue(results)
    }

    private val cameraPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ ->
        // Permission result handled gracefully; chooser still allows gallery even if denied
    }

    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Strict dark system bars with clean edge-to-edge WindowInsets padding (zero cutoff top/bottom!)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#09090F")
        window.navigationBarColor = Color.parseColor("#09090F")
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        geminiBridge = GeminiBridge(applicationContext)
        googleAuthBridge = GoogleAuthBridge(this)
        isLockedState.value = AppLockManager.isEnabled(this)

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#09090F"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Wrap WebView in a padded FrameLayout — Android WebView ignores setPadding() on itself
        // and otherwise scrolls content right behind the status bar & gesture bar!
        val webContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#09090F"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        webView = createWebView()
        webContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(webContainer)

        // Apply exact native insets (status bar, cutout/notch, navigation bar, soft keyboard IME)
        // on the container so WebView's viewport starts strictly below status bar & ends above nav bar!
        ViewCompat.setOnApplyWindowInsetsListener(webContainer) { v, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            v.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }

        // Password-only native Compose lock overlay (NO biometrics / fingerprint)
        lockOverlay = ComposeView(this).apply {
            setContent {
                if (isLockedState.value) {
                    LockGate(onUnlocked = {
                        isLockedState.value = false
                        visibility = android.view.View.GONE
                    })
                }
            }
            visibility = if (isLockedState.value) android.view.View.VISIBLE else android.view.View.GONE
        }
        root.addView(
            lockOverlay,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        setContentView(root)
        ViewCompat.requestApplyInsets(webContainer)

        requestNotificationPermissionIfNeeded()
        setupBackNavigation()

        webView.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

    override fun onStop() {
        super.onStop()
        if (skipNextLock) {
            skipNextLock = false
            return
        }
        if (AppLockManager.isEnabled(this)) {
            isLockedState.value = true
            lockOverlay.visibility = android.view.View.VISIBLE
        }
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.destroy()
        super.onDestroy()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                skipNextLock = true
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (isLockedState.value) {
                    moveTaskToBack(true)
                    return
                }
                webView.evaluateJavascript("(window.__hwBackPress ? window.__hwBackPress() : false)") { res ->
                    if (res == "true") return@evaluateJavascript
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        return WebView(this).apply {
            setBackgroundColor(Color.parseColor("#09090F"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
                textZoom = 100
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val host = request.url.host ?: ""
                    if (host == "appassets.androidplatform.net") return false
                    return try {
                        skipNextLock = true
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        true
                    } catch (e: Exception) {
                        false
                    }
                }

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    // Ensure parent container stays synced with system bar insets after page load
                    (view.parent as? android.view.View)?.let { ViewCompat.requestApplyInsets(it) }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                    if (BuildConfig.DEBUG) {
                        Log.d("HealthWishWeb", "${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                    }
                    return true
                }

                override fun onShowFileChooser(
                    webView: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams
                ): Boolean {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = callback

                    val acceptTypes = params.acceptTypes.joinToString(",").lowercase()
                    val wantsImage = acceptTypes.contains("image") || acceptTypes.isBlank()

                    if (wantsImage && ContextCompat.checkSelfPermission(
                            this@MainActivity, Manifest.permission.CAMERA
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        cameraPermLauncher.launch(Manifest.permission.CAMERA)
                    }

                    val pickerIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = if (wantsImage && !acceptTypes.contains("json") && !acceptTypes.contains("pdf")) {
                            "image/*"
                        } else {
                            "*/*"
                        }
                    }

                    val cameraIntents = mutableListOf<Intent>()
                    if (wantsImage && !acceptTypes.contains("json")) {
                        try {
                            val dir = File(cacheDir, "photos").apply { mkdirs() }
                            val file = File(dir, "meal_${System.currentTimeMillis()}.jpg")
                            val uri = FileProvider.getUriForFile(
                                this@MainActivity,
                                "${packageName}.provider",
                                file
                            )
                            pendingCameraUri = uri
                            val cam = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                            }
                            cameraIntents += cam
                        } catch (e: Exception) {
                            Log.w("HealthWish", "Camera intent unavailable: ${e.message}")
                            pendingCameraUri = null
                        }
                    }

                    val chooser = Intent.createChooser(pickerIntent, "Select Photo / File").apply {
                        if (cameraIntents.isNotEmpty()) {
                            putExtra(Intent.EXTRA_INITIAL_INTENTS, cameraIntents.toTypedArray())
                        }
                    }

                    return try {
                        skipNextLock = true
                        fileChooserLauncher.launch(chooser)
                        true
                    } catch (e: Exception) {
                        filePathCallback = null
                        pendingCameraUri = null
                        false
                    }
                }
            }

            addJavascriptInterface(JsAuthBridge(), "AndroidAuth")
            addJavascriptInterface(JsAiBridge(), "AndroidAI")
            addJavascriptInterface(JsLockBridge(), "AndroidLock")
            addJavascriptInterface(JsUtilBridge(), "AndroidBridge")
        }
    }

    private fun evalJsCallback(expr: String) {
        runOnUiThread {
            webView.evaluateJavascript(expr, null)
        }
    }

    inner class JsAuthBridge {
        @JavascriptInterface
        fun isGoogleConfigured(): Boolean = googleAuthBridge.isGoogleConfigured()

        @JavascriptInterface
        fun signInWithGoogle() {
            skipNextLock = true
            lifecycleScope.launch {
                try {
                    val data = googleAuthBridge.signInWithGoogle()
                    val quoted = JSONObject.quote(data.toString())
                    evalJsCallback("window.__hwGoogleAuthCb && window.__hwGoogleAuthCb(true, $quoted);")
                } catch (e: Exception) {
                    val quoted = JSONObject.quote(e.message ?: "Google login fail")
                    evalJsCallback("window.__hwGoogleAuthCb && window.__hwGoogleAuthCb(false, $quoted);")
                }
            }
        }

        @JavascriptInterface
        fun refreshIdToken(cbId: String) {
            lifecycleScope.launch {
                val safeId = JSONObject.quote(cbId)
                try {
                    val data = googleAuthBridge.refreshIdToken()
                    val quoted = JSONObject.quote(data.toString())
                    evalJsCallback("window.__hwTokenCbs && window.__hwTokenCbs[$safeId] && window.__hwTokenCbs[$safeId](true, $quoted);")
                } catch (e: Exception) {
                    val quoted = JSONObject.quote(e.message ?: "Token refresh fail")
                    evalJsCallback("window.__hwTokenCbs && window.__hwTokenCbs[$safeId] && window.__hwTokenCbs[$safeId](false, $quoted);")
                }
            }
        }

        @JavascriptInterface
        fun signInWithEmailQuiet(email: String, password: String) {
            lifecycleScope.launch {
                googleAuthBridge.signInWithEmailQuiet(email, password)
            }
        }

        @JavascriptInterface
        fun signOut() {
            googleAuthBridge.signOut()
        }
    }

    inner class JsAiBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun getModel(): String = geminiBridge.getModel()

        @JavascriptInterface
        fun setModel(model: String) {
            geminiBridge.setModel(model)
        }

        @JavascriptInterface
        fun getStatusInfo(): String = geminiBridge.getStatusInfo()

        @JavascriptInterface
        fun getAppCheckDebugToken(): String = geminiBridge.getAppCheckDebugToken()

        @JavascriptInterface
        fun generate(cbId: String, requestJson: String) {
            val safeId = JSONObject.quote(cbId)
            lifecycleScope.launch {
                try {
                    val text = geminiBridge.generateFromJson(requestJson)
                    val quoted = JSONObject.quote(text)
                    evalJsCallback("window.__hwAiCbs && window.__hwAiCbs[$safeId] && window.__hwAiCbs[$safeId](true, $quoted);")
                } catch (e: Exception) {
                    val quoted = JSONObject.quote(e.message ?: "Gemini AI error")
                    evalJsCallback("window.__hwAiCbs && window.__hwAiCbs[$safeId] && window.__hwAiCbs[$safeId](false, $quoted);")
                }
            }
        }
    }

    inner class JsLockBridge {
        @JavascriptInterface
        fun isEnabled(): Boolean = AppLockManager.isEnabled(this@MainActivity)

        @JavascriptInterface
        fun savePassword(password: String) {
            AppLockManager.savePassword(this@MainActivity, password)
        }

        @JavascriptInterface
        fun clearPassword() {
            AppLockManager.clearPassword(this@MainActivity)
            runOnUiThread {
                isLockedState.value = false
                lockOverlay.visibility = android.view.View.GONE
            }
        }
    }

    inner class JsUtilBridge {
        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                try {
                    val cm = getSystemService(android.content.ClipboardManager::class.java)
                    cm?.setPrimaryClip(android.content.ClipData.newPlainText("HealthWish", text))
                    android.widget.Toast.makeText(this@MainActivity, "Copied ✓", android.widget.Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    Log.w("HealthWish", "Copy failed: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun shareTextFile(filename: String, mimeType: String, content: String) {
            runOnUiThread {
                try {
                    val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    val dir = File(cacheDir, "exports").apply { mkdirs() }
                    val file = File(dir, safeName)
                    file.writeText(content, Charsets.UTF_8)
                    val uri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${packageName}.provider",
                        file
                    )
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = mimeType.ifBlank { "text/plain" }
                        putExtra(Intent.EXTRA_STREAM, uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    skipNextLock = true
                    startActivity(Intent.createChooser(intent, "Share $safeName"))
                } catch (e: Exception) {
                    Log.e("HealthWish", "Share failed", e)
                }
            }
        }
    }
}
