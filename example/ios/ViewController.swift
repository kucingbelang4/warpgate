import UIKit
import WebKit

/// Minimal iOS example wiring the native bridge.
///
/// What this demonstrates:
///   1. Create a WKWebView with a WKUserContentController
///   2. Create a NativeBridge and register functions
///   3. Add the bridge script + message handler to the WebView config
///   4. Load the web page that calls invoke()
final class ViewController: UIViewController {

    private var webView: WKWebView!
    private var bridge: NativeBridge!

    override func viewDidLoad() {
        super.viewDidLoad()

        // ── 1. WebView configuration ─────────────────────────────
        let config = WKWebViewConfiguration()

        // ── 2. Create bridge + register functions ────────────────
        bridge = NativeBridge(webView: webView)

        bridge.register("open_camera") { params in
            let facing = params["facing"] as? String ?? "rear"
            print("[NativeBridge] open_camera(facing: \(facing))")

            // Call your real AVCaptureDevice API here
            return [
                "uri": "file:///photos/IMG_\(Int(Date().timeIntervalSince1970)).jpg",
                "width": 1920,
                "height": 1080,
                "facing": facing,
            ] as [String: Any]
        }

        bridge.register("biometric") { params in
            let type = params["type"] as? String ?? "face"
            print("[NativeBridge] biometric(type: \(type))")

            // Call your real LocalAuthentication API here
            return [
                "authenticated": true,
                "method": type,
                "confidence": 0.97,
            ] as [String: Any]
        }

        // ── 3. Inject bridge script + add message handler ────────
        config.userContentController.add(bridge, name: "nativeBridge")
        config.userContentController.addUserScript(bridge.injectedScript)

        // ── 4. Create WebView ────────────────────────────────────
        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(webView)

        // ── 5. Load web content ──────────────────────────────────
        if let url = Bundle.main.url(forResource: "index", withExtension: "html",
                                     subdirectory: "web") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }
}
