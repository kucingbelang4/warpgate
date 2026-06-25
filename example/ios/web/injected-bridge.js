/**
 * Injected Bridge — runs inside every WebView page at document start.
 *
 * What it does:
 *   1. Intercepts window.parent.postMessage calls from the web layer
 *      and routes them to the platform-specific native bridge.
 *   2. Exposes __resolveNativeResponse() so native code can send
 *      results back, which dispatches a synthetic MessageEvent that
 *      the web layer's handleNativeResponse() picks up.
 *
 * Native platforms inject this script via:
 *   iOS:    WKUserScript with .atDocumentStart
 *   Android: WebView.loadUrl("javascript:...") at
 *            onPageStarted, or addJavascriptInterface + inject
 *
 * The shim is transparent — if no native bridge is detected it falls
 * back to the original window.parent.postMessage, so the app still
 * works in a normal browser for development.
 */

(function () {
  "use strict";

  // ── Preserve original API for fallback ────────────────────────────────
  var originalPostMessage = window.parent.postMessage.bind(window.parent);

  // ── Intercept postMessage calls from @native-bridge/web ───────────────
  window.parent.postMessage = function (data, targetOrigin) {
    // iOS: WKUserContentController handler named "nativeBridge"
    if (
      window.webkit &&
      window.webkit.messageHandlers &&
      window.webkit.messageHandlers.nativeBridge
    ) {
      window.webkit.messageHandlers.nativeBridge.postMessage(data);
      return;
    }

    // Android: @JavascriptInterface on NativeBridge class
    if (window.NativeBridge) {
      window.NativeBridge.postMessage(JSON.stringify(data));
      return;
    }

    // Fallback — no native bridge available (browser dev, SSR, etc.)
    originalPostMessage(data, targetOrigin != null ? targetOrigin : "*");
  };

  // ── Native calls this to resolve / reject a pending invoke() ──────────
  window.__resolveNativeResponse = function (data) {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: data,
        origin: window.location.origin,
        source: window,
      })
    );
  };

  // If running as a top-level page (not in an iframe), also alias
  // window.postMessage so it routes through the same shim.
  if (window.parent === window) {
    window.postMessage = window.parent.postMessage;
  }
})();
