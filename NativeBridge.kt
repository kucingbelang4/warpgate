package com.yourapp.bridge

import android.webkit.JavascriptInterface
import android.webkit.WebView
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native-side bridge for Android WebView.
 *
 * Types are driven by `BridgeContracts.kt` — the Android mirror of
 * `bridge-contracts.ts`. You can register handlers two ways:
 *
 * **Untyped (fast):**
 * ```kotlin
 * bridge.register("open_camera") { params ->
 *     val facing = params["facing"] as? String ?: "rear"
 *     CameraService.takePhoto(facing)
 * }
 * ```
 *
 * **Typed (contract-safe):**
 * ```kotlin
 * bridge.registerTyped(NativeMethod.OPEN_CAMERA) { params: OpenCameraParams ->
 *     val image = CameraService.takePhoto(params.facing ?: "rear")
 *     OpenCameraResult(uri = image.path, width = 1920, height = 1080, facing = image.facing)
 * }
 * ```
 */
class NativeBridge(private val webView: WebView) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val handlers = mutableMapOf<String, suspend (Map<String, Any?>) -> Any?>()

    init {
        // Auto-register the handshake handler so the web layer can
        // detect whether a native container is present.
        registerSystemHandlers()
    }

    private fun registerSystemHandlers() {
        handlers["__handshake__"] = {
            val features = mutableListOf<String>()
            if ("open_camera" in handlers) features.add("camera")
            if ("biometric" in handlers) features.add("biometric")

            mapOf(
                "platform" to "android",
                "version" to "1.0.0",
                "features" to features,
            )
        }
    }

    // ── Public API ──────────────────────────────────────────────────────────

    /**
     * Register a handler for a native method (untyped params).
     *
     * @param method  Method name (matches [method] field from web's `invoke()`).
     * @param handler  Suspended function that receives a [Map] of params and
     *                 returns a JSON-serializable value (Map, List, String,
     *                 Number, Boolean, null).
     */
    fun register(method: String, handler: suspend (Map<String, Any?>) -> Any?) {
        handlers[method] = handler
    }

    /**
     * Register a handler with typed params and typed result via the contract.
     *
     * Example:
     * ```kotlin
     * bridge.registerTyped(NativeMethod.OPEN_CAMERA) { params: OpenCameraParams ->
     *     val image = CameraService.takePhoto(params.facing ?: "rear")
     *     OpenCameraResult(uri = image.path, width = 1920, height = 1080, facing = image.facing)
     * }
     * ```
     *
     * @param P  Params data class from BridgeContracts (must be JSON-compatible).
     * @param R  Result data class from BridgeContracts.
     */
    inline fun <reified P : Any, reified R : Any> registerTyped(
        method: NativeMethod,
        crossinline handler: suspend (P) -> R,
    ) {
        handlers[method.wireName] = { json ->
            val params = JSONObject(json as Map<String, Any?>).decodeParams<P>()
            val result = handler(params)
            encodeResult(result)
        }
    }

    /**
     * Unregister a method.
     */
    fun unregister(method: String) {
        handlers.remove(method)
    }

    /**
     * Inject the bridge shim into the current page.
     * Reads injected-bridge.js from assets and evaluates it.
     */
    fun inject() {
        try {
            val js = webView.context.assets
                .open("injected-bridge.js")
                .bufferedReader()
                .use { it.readText() }
            webView.post {
                webView.evaluateJavascript(js, null)
            }
        } catch (e: Exception) {
            android.util.Log.e("NativeBridge", "Failed to inject bridge script", e)
        }
    }

    // ── Called from JavaScript (@JavascriptInterface runs on bg thread) ─────

    @JavascriptInterface
    fun postMessage(jsonString: String) {
        val data = try {
            JSONObject(jsonString)
        } catch (e: Exception) {
            android.util.Log.w("NativeBridge", "Malformed JSON from web: $jsonString")
            return
        }

        val id = data.optString("id", "")
        val method = data.optString("method", "")
        if (id.isEmpty() || method.isEmpty()) return

        val params = data.optJSONObject("params")?.toMap() ?: emptyMap()

        scope.launch {
            try {
                val handler = handlers[method]
                    ?: throw NativeBridgeException("Unknown method \"$method\"")
                val result = handler(params)
                sendResponse(id, result)
            } catch (e: Exception) {
                sendError(id, e)
            }
        }
    }

    // ── Internal helpers ────────────────────────────────────────────────────

    private fun sendResponse(id: String, result: Any?) {
        val response = JSONObject().apply {
            put("id", id)
            put("result", result)
        }
        webView.post {
            webView.evaluateJavascript("__resolveNativeResponse(${response})", null)
        }
    }

    private fun sendError(id: String, error: Exception) {
        val response = JSONObject().apply {
            put("id", id)
            put("error", error.message ?: "Unknown error")
        }
        webView.post {
            webView.evaluateJavascript("__resolveNativeResponse(${response})", null)
        }
    }

    /** Release resources when the bridge is no longer needed. */
    fun destroy() {
        scope.cancel()
        handlers.clear()
    }
}

// ── JSON helpers ─────────────────────────────────────────────────────────────

private fun JSONObject.toMap(): Map<String, Any?> {
    val map = mutableMapOf<String, Any?>()
    for (key in keys()) {
        map[key] = when (val value = get(key)) {
            is JSONObject -> value.toMap()
            is JSONArray -> value.toList()
            JSONObject.NULL -> null
            else -> value
        }
    }
    return map
}

private fun JSONArray.toList(): List<Any?> {
    val list = mutableListOf<Any?>()
    for (i in 0 until length()) {
        list.add(when (val value = get(i)) {
            is JSONObject -> value.toMap()
            is JSONArray -> value.toList()
            JSONObject.NULL -> null
            else -> value
        })
    }
    return list
}

private class NativeBridgeException(message: String) : Exception(message)
