/**
 * native-side-handler.js
 *
 * THIS FILE IS A REFERENCE — the real native platform code lives in:
 *   - NativeBridge.swift  (iOS)
 *   - NativeBridge.kt     (Android)
 *
 * This module is for development / testing in a browser, or for scenarios
 * where the "native" layer is actually an iframe (not a mobile WebView).
 *
 * ── Full message flow ─────────────────────────────────────────────────────
 *
 *   Web page                  Injected shim               Native platform
 *   ────────                  ─────────────               ──────────────
 *   invoke("camera",{})
 *     │
 *     ├─ parent.postMessage({id, method, params})
 *     │     │
 *     │     ├── injected-bridge.js intercepts ──→  iOS:  webkit.messageHandlers.nativeBridge
 *     │     │                                       Android: NativeBridge.postMessage()
 *     │     │
 *     │     │                                        NativeBridge receives call
 *     │     │                                          ├─ parse {id, method, params}
 *     │     │                                          ├─ dispatch to registered handler
 *     │     │                                          └─ execute (camera, biometric, …)
 *     │     │
 *     │     │                                        Result sent back:
 *     │     │                                          evaluateJavaScript("__resolveNativeResponse(...)")
 *     │     │
 *     │     ├── synthetic MessageEvent ──────────┘
 *     │
 *     ├─ handleNativeResponse(event)
 *     │     ├─ match id → pending promise
 *     │     ├─ resolve(result) / reject(error)
 *     │     └─ .then(output => …)
 *
 * ── Real native usage ─────────────────────────────────────────────────────
 *
 *   iOS (NativeBridge.swift):
 *     ┌─────────────────────────────────────────────────────────────┐
 *     │ let bridge = NativeBridge(webView: webView)                │
 *     │ bridge.register("open_camera") { params in                 │
 *     │     try await CameraService.takePhoto()                    │
 *     │ }                                                          │
 *     └─────────────────────────────────────────────────────────────┘
 *
 *   Android (NativeBridge.kt):
 *     ┌─────────────────────────────────────────────────────────────┐
 *     │ val bridge = NativeBridge(webView)                         │
 *     │ bridge.register("open_camera") { params ->                 │
 *     │     CameraService.takePhoto()                              │
 *     │ }                                                          │
 *     │ webView.addJavascriptInterface(bridge, "NativeBridge")    │
 *     └─────────────────────────────────────────────────────────────┘
 *
 * ── Dev / iframe test handler ───────────────────────────────────────────
 *
 *   If you're testing in a browser with an iframe acting as "native",
 *   the iframe should listen for postMessage and respond:
 *
 *     window.addEventListener("message", async (event) => {
 *       const { id, method, params } = event.data
 *       if (!id || !method) return
 *
 *       try {
 *         const result = await dispatch(method, params)
 *         event.source.postMessage({ id, result }, event.origin)
 *       } catch (err) {
 *         event.source.postMessage({ id, error: err.message }, event.origin)
 *       }
 *     })
 */

// ── Stub handlers for dev/testing ─────────────────────────────────────────

const nativeFunctions = {
  async open_camera(params) {
    console.log("[native] open_camera called with", params)
    return { uri: "file:///photos/example.jpg", width: 1920, height: 1080 }
  },

  async biometric(params) {
    console.log("[native] biometric called with", params)
    return { authenticated: true, method: params.type ?? "face" }
  },

  async get_contacts(params) {
    console.log("[native] get_contacts called with", params)
    return [
      { name: "Alice", phone: "+1-555-0100" },
      { name: "Bob", phone: "+1-555-0101" },
    ]
  },
}

async function dispatch(method, params) {
  const fn = nativeFunctions[method]
  if (!fn) throw new Error(`Native bridge: unknown method "${method}"`)
  return await fn(params)
}

// Auto-register listener if this runs as a standalone iframe
if (typeof window !== "undefined" && window.parent !== window) {
  window.addEventListener("message", async (event) => {
    const { id, method, params } = event.data
    if (!id || !method) return
    try {
      const result = await dispatch(method, params)
      event.source.postMessage({ id, result }, event.origin)
    } catch (err) {
      event.source.postMessage({ id, error: err.message }, event.origin)
    }
  })
}
