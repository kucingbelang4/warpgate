import Foundation

// ═════════════════════════════════════════════════════════════════
//  Bridge Contracts — iOS Native Mirror
// ═════════════════════════════════════════════════════════════════
//
//  Mirror of bridge-contracts.ts. When adding a new method:
//    1. Edit bridge-contracts.ts first (authoritative spec).
//    2. Mirror the changes here.
//    3. Implement the handler in NativeBridge.swift.
//
//  Each method has three things:
//    ✦ An enum case in NativeMethod
//    ✦ A Params struct (Codable)
//    ✦ A Result struct (Codable)
//  ─────────────────────────────────────────────────────────────────

// MARK: - Handshake (system method, not user-facing)

/// Response sent back to the web layer during the handshake probe.
/// The web layer uses `platform` presence to verify the response is
/// from a real native container (not a self-sent message loopback).
struct HandshakeResult: Codable {
    /// Which platform is hosting the WebView.
    let platform: String  // "ios" | "android" | "iframe"

    /// Native bridge version.
    let version: String

    /// List of features the native container supports.
    let features: [String]
}

// MARK: - Method Enum

/// Every native method the web layer can call.
/// Add new cases here when adding methods.
enum NativeMethod: String, CaseIterable {
    case openCamera   = "open_camera"
    case biometric    = "biometric"

    // ── Add new methods below this line  ──────────────────────
    // case getContacts = "get_contacts"
}

// MARK: - Params Structs

/// Parameters for open_camera.
struct OpenCameraParams: Codable {
    var facing: String?   // "rear" | "front" — nil defaults to "rear"
    var flash: String?    // "auto" | "on" | "off"
}

/// Parameters for biometric.
struct BiometricParams: Codable {
    var type: String?     // "face" | "fingerprint" | "iris"
    var reason: String?   // Auth prompt message
}

// Add new Params structs below this line ──────────────────────────
// struct GetContactsParams: Codable {
//     var query: String?
//     var limit: Int?
// }

// MARK: - Result Structs

/// Result for open_camera.
struct OpenCameraResult: Codable {
    var uri: String
    var width: Int
    var height: Int
    var facing: String
}

/// Result for biometric.
struct BiometricResult: Codable {
    var authenticated: Bool
    var method: String
    var confidence: Double
}

// Add new Result structs below this line ─────────────────────────
// struct GetContactsResult: Codable {
//     var name: String
//     var phone: String
// }

// MARK: - Contract Validation

/// Metadata for a registered native method.
struct MethodDescriptor {
    let method: NativeMethod
    let label: String
    let description: String
}

/// All registered methods with metadata.
let allMethods: [NativeMethod: MethodDescriptor] = [
    .openCamera: MethodDescriptor(
        method: .openCamera,
        label: "Open Camera",
        description: "Capture a photo using the device camera"
    ),
    .biometric: MethodDescriptor(
        method: .biometric,
        label: "Biometric Auth",
        description: "Authenticate the user via biometric sensor"
    ),
]

/// Validate that a JSON string contains valid params for a method.
/// Returns decoded params or throws.
func decodeParams<T: Codable>(for method: NativeMethod, from json: [String: Any]) throws -> T {
    let data = try JSONSerialization.data(withJSONObject: json)
    return try JSONDecoder().decode(T.self, from: data)
}

/// Encode a result struct to JSON dictionary for the JS bridge.
func encodeResult<T: Codable>(_ result: T) throws -> [String: Any] {
    let data = try JSONEncoder().encode(result)
    let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    return json ?? [:]
}
