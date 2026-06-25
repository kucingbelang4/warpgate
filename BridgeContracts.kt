package com.yourapp.bridge

import org.json.JSONArray
import org.json.JSONObject

// ═════════════════════════════════════════════════════════════════
//  Bridge Contracts — Android Native Mirror
// ═════════════════════════════════════════════════════════════════
//
//  Mirror of bridge-contracts.ts. When adding a new method:
//    1. Edit bridge-contracts.ts first (authoritative spec).
//    2. Mirror the changes here.
//    3. Implement the handler in NativeBridge.kt.
//
//  Each method has three things:
//    ✦ An enum entry in NativeMethod
//    ✦ A Params data class
//    ✦ A Result data class
//  ─────────────────────────────────────────────────────────────────

// MARK: - Handshake (system method, not user-facing)

/**
 * Response sent back to the web layer during the handshake probe.
 */
data class HandshakeResult(
    val platform: String,     // "android" | "ios" | "iframe"
    val version: String,      // Native bridge version
    val features: List<String>, // Available feature list
)

// MARK: - Method Enum

/**
 * Every native method the web layer can call.
 * Add new entries here when adding methods.
 */
enum class NativeMethod(val wireName: String) {
    OPEN_CAMERA("open_camera"),
    BIOMETRIC("biometric"),
    // ── Add new methods below this line  ──────────────────────
    // GET_CONTACTS("get_contacts");

    companion object {
        /** Look up a method by its wire name (e.g. "open_camera"). */
        fun fromWireName(name: String): NativeMethod? =
            entries.find { it.wireName == name }
    }
}

// MARK: - Params Data Classes

data class OpenCameraParams(
    val facing: String? = "rear",       // "rear" | "front"
    val flash: String? = "auto",        // "auto" | "on" | "off"
)

data class BiometricParams(
    val type: String? = "face",         // "face" | "fingerprint" | "iris"
    val reason: String? = null,         // Auth prompt message
)

// Add new Params data classes below this line ─────────────────────
// data class GetContactsParams(
//     val query: String? = null,
//     val limit: Int? = null,
// )

// MARK: - Result Data Classes

data class OpenCameraResult(
    val uri: String,
    val width: Int,
    val height: Int,
    val facing: String,
)

data class BiometricResult(
    val authenticated: Boolean,
    val method: String,
    val confidence: Double,
)

// Add new Result data classes below this line ─────────────────────
// data class GetContactsResult(
//     val name: String,
//     val phone: String,
// )

// MARK: - Contract Metadata

data class MethodDescriptor(
    val method: NativeMethod,
    val label: String,
    val description: String,
)

/** All registered methods with metadata. */
val allMethods: Map<NativeMethod, MethodDescriptor> = mapOf(
    NativeMethod.OPEN_CAMERA to MethodDescriptor(
        method = NativeMethod.OPEN_CAMERA,
        label = "Open Camera",
        description = "Capture a photo using the device camera",
    ),
    NativeMethod.BIOMETRIC to MethodDescriptor(
        method = NativeMethod.BIOMETRIC,
        label = "Biometric Auth",
        description = "Authenticate the user via biometric sensor",
    ),
)

// MARK: - JSON Helpers

/** Decode a JSONObject into a params data class using reflection. */
@PublishedApi
internal inline fun <reified T : Any> JSONObject.decodeParams(): T {
    return when (T::class) {
        OpenCameraParams::class -> OpenCameraParams(
            facing = optString("facing", "rear").takeIf { it.isNotEmpty() },
            flash = optString("flash", "auto").takeIf { it.isNotEmpty() },
        ) as T
        BiometricParams::class -> BiometricParams(
            type = optString("type", "face").takeIf { it.isNotEmpty() },
            reason = optString("reason", null).takeIf { it != "null" },
        ) as T
        else -> throw IllegalArgumentException("Unknown params type: ${T::class.simpleName}")
    }
}

/** Encode a result data class to a Map for the JS bridge. */
fun encodeResult(result: Any): Map<String, Any?> {
    return when (result) {
        is OpenCameraResult -> mapOf(
            "uri" to result.uri,
            "width" to result.width,
            "height" to result.height,
            "facing" to result.facing,
        )
        is BiometricResult -> mapOf(
            "authenticated" to result.authenticated,
            "method" to result.method,
            "confidence" to result.confidence,
        )
        is HandshakeResult -> mapOf(
            "platform" to result.platform,
            "version" to result.version,
            "features" to result.features,
        )
        else -> throw IllegalArgumentException("Unknown result type: ${result::class.simpleName}")
    }
}
