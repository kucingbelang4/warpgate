import WebKit

// MARK: - Error type

enum BridgeError: LocalizedError {
    case unknownMethod(String)
    case invalidMessage(String)
    case decodeFailed(String)

    var errorDescription: String? {
        switch self {
        case .unknownMethod(let m): return "Native bridge: unknown method \"\(m)\""
        case .invalidMessage(let d): return "Native bridge: invalid message - \(d)"
        case .decodeFailed(let m): return "Native bridge: param decode failed - \(m)"
        }
    }
}

// MARK: - Bridge

/// Native-side bridge for iOS WKWebView.
///
/// Types are driven by `BridgeContracts.swift` — the iOS mirror of
/// `bridge-contracts.ts`. You can register handlers two ways:
///
/// **Untyped (fast):**
/// ```swift
/// bridge.register("open_camera") { params in
///     let facing = params["facing"] as? String ?? "rear"
///     return try await CameraService.takePhoto(facing: facing)
/// }
/// ```
///
/// **Typed (contract-safe):**
/// ```swift
/// bridge.registerTyped(.openCamera) { (params: OpenCameraParams) in
///     let facing = params.facing ?? "rear"
///     let image = try await CameraService.takePhoto(facing: facing)
///     return OpenCameraResult(uri: image.path, width: 1920, height: 1080, facing: facing)
/// }
/// ```
final class NativeBridge: NSObject {
    private weak var webView: WKWebView?
    private var handlers: [String: @Sendable ([String: Any]) async throws -> Any] = [:]

    // MARK: Public API

    init(webView: WKWebView) {
        self.webView = webView
        super.init()
        registerSystemHandlers()
    }

    /// Auto-register the __handshake__ handler so the web layer can
    /// detect whether a native container is present. This is always
    /// available and does not need to be registered by the developer.
    private func registerSystemHandlers() {
        handlers["__handshake__"] = { [weak self] _ in
            guard let self else {
                return [
                    "platform": "ios",
                    "version": "1.0.0",
                    "features": [] as [String],
                ]
            }
            // Check for supported features
            var features: [String] = []
            if handlers["open_camera"] != nil { features.append("camera") }
            if handlers["biometric"] != nil { features.append("biometric") }

            return [
                "platform": "ios",
                "version": "1.0.0",
                "features": features,
            ] as [String: Any]
        }
    }

    /// Register a handler for a raw method name (untyped params).
    ///
    /// - Parameters:
    ///   - method: Method name (matches the `method` field from `invoke()`).
    ///   - handler: Async closure receiving `[String: Any]` params, returns
    ///              a JSON-serializable value.
    func register(_ method: String, handler: @escaping @Sendable ([String: Any]) async throws -> Any) {
        handlers[method] = handler
    }

    /// Register a handler with typed params and typed result via the contract.
    ///
    /// Example:
    /// ```swift
    /// bridge.registerTyped(.openCamera) { (params: OpenCameraParams) in
    ///     let image = try await CameraService.takePhoto(facing: params.facing ?? "rear")
    ///     return OpenCameraResult(uri: image.path, width: 1920, height: 1080, facing: image.facing)
    /// }
    /// ```
    func registerTyped<P: Codable, R: Codable>(
        _ method: NativeMethod,
        handler: @escaping @Sendable (P) async throws -> R
    ) {
        handlers[method.rawValue] = { [weak self] json in
            guard let self else { throw BridgeError.invalidMessage("Bridge deallocated") }
            let params: P = try decodeParams(from: json)
            let result = try await handler(params)
            return result
        }
    }

    /// Unregister a method.
    func unregister(_ method: String) {
        handlers.removeValue(forKey: method)
    }

    /// The JavaScript that must be injected into every page at document start.
    var injectedScript: WKUserScript {
        guard let path = Bundle.main.path(forResource: "injected-bridge", ofType: "js"),
              let source = try? String(contentsOfFile: path) else {
            fatalError("Missing injected-bridge.js — add it to your app bundle")
        }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: false)
    }

    // MARK: Sending responses back to JS

    /// Send a successful result to the web layer.
    private func sendResponse(id: String, result: Any, to webView: WKWebView) {
        let dict: [String: Any] = ["id": id, "result": result]
        guard let json = String(jsonObject: dict) else {
            sendError(id: id, error: BridgeError.invalidMessage("Failed to encode response"), to: webView)
            return
        }
        DispatchQueue.main.async {
            webView.evaluateJavaScript("__resolveNativeResponse(\(json))")
        }
    }

    /// Send an error to the web layer.
    private func sendError(id: String, error: Error, to webView: WKWebView) {
        let message = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        let dict: [String: Any] = ["id": id, "error": message]
        guard let json = String(jsonObject: dict) else { return }
        DispatchQueue.main.async {
            webView.evaluateJavaScript("__resolveNativeResponse(\(json))")
        }
    }
}

// MARK: - WKScriptMessageHandler

extension NativeBridge: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == "nativeBridge" else { return }

        guard let body = message.body as? [String: Any],
              let id = body["id"] as? String,
              let method = body["method"] as? String else {
            return // malformed — silently drop
        }

        let params = body["params"] as? [String: Any] ?? [:]

        // Must have a webView to send response back
        guard let webView = message.webView ?? self.webView else { return }

        Task {
            do {
                guard let handler = handlers[method] else {
                    throw BridgeError.unknownMethod(method)
                }
                let result = try await handler(params)
                sendResponse(id: id, result: result, to: webView)
            } catch {
                sendError(id: id, error: error, to: webView)
            }
        }
    }
}

// MARK: - Contract-aware helpers

private extension NativeBridge {
    /// Decode a JSON dictionary into a Codable params struct.
    func decodeParams<T: Codable>(from json: [String: Any]) throws -> T {
        let data = try JSONSerialization.data(withJSONObject: json)
        let decoder = JSONDecoder()
        // Allow missing keys to map to optionals without throwing
        return try decoder.decode(T.self, from: data)
    }
}

// MARK: - JSON helper

private extension String {
    /// Build a JavaScript-evaluable string from a JSON-serializable dictionary.
    /// The output is a valid JS value literal, safe to interpolate into
    /// `evaluateJavaScript()`.
    init?(jsonObject: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: jsonObject),
              let str = String(data: data, encoding: .utf8) else {
            return nil
        }
        self = str
    }
}
