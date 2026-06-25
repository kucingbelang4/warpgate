package com.example.bridge

import android.os.Bundle
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity

/**
 * Minimal Android example wiring the native bridge.
 *
 * What this demonstrates:
 *   1. Enable JavaScript on the WebView
 *   2. Create a NativeBridge instance
 *   3. Register native functions (open_camera, biometric)
 *   4. Attach the bridge via addJavascriptInterface
 *   5. Inject the bridge shim script
 *   6. Load the web page that calls invoke()
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var bridge: NativeBridge

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // ── 1. Create the WebView ───────────────────────────────
        webView = WebView(this)
        setContentView(webView)

        // ── 2. Enable JavaScript ────────────────────────────────
        webView.settings.javaScriptEnabled = true

        // ── 3. Create the bridge ────────────────────────────────
        bridge = NativeBridge(webView)

        // ── 4. Register native functions ─────────────────────────
        bridge.register("open_camera") { params ->
            val facing = params["facing"] as? String ?: "rear"
            android.util.Log.d("NativeBridge", "open_camera(facing=$facing)")

            // Call your real camera API here
            mapOf(
                "uri" to "file:///photos/IMG_${System.currentTimeMillis()}.jpg",
                "width" to 1920,
                "height" to 1080,
                "facing" to facing,
            )
        }

        bridge.register("biometric") { params ->
            val type = params["type"] as? String ?: "face"
            android.util.Log.d("NativeBridge", "biometric(type=$type)")

            // Call your real biometric API here
            mapOf(
                "authenticated" to true,
                "method" to type,
                "confidence" to 0.97,
            )
        }

        // ── 5. Attach to WebView + inject shim ─────────────────
        webView.addJavascriptInterface(bridge, "NativeBridge")
        bridge.inject()

        // ── 6. Load the web page ────────────────────────────────
        webView.loadUrl("file:///android_asset/web/index.html")
    }

    override fun onDestroy() {
        bridge.destroy()
        super.onDestroy()
    }
}
