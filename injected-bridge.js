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
 * ── Routing logic ──────────────────────────────────────────────
 *
 *   Native bridge available?    → route to native (iOS / Android)
 *   No native + inside iframe?  → forward to parent via original postMessage
 *   No native + standalone?     → drop silently (no one to receive)
 *
 *   The handshake probe uses the same routing. If dropped in standalone
 *   mode, the web layer's timeout resolves with connected:false.
 */

(function () {
  "use strict";

  // ── Preserve original API for fallback ────────────────────────────────
  var originalPostMessage = window.parent.postMessage.bind(window.parent);

  // ── Detect iframe context ─────────────────────────────────────────────
  var isEmbedded = window.parent !== window;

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

    // ── No native bridge available ────────────────────────────────

    if (!isEmbedded) {
      // Standalone mode (browser dev, SSR, no parent frame).
      // Dropping the message is correct — there's no one to receive it.
      // invoke() calls or the handshake probe will time out naturally
      // and resolve with connected: false, which is the expected fallback.
      return;
    }

    // Inside an iframe with a real parent frame.
    // Forward the message as-is — the parent is responsible for
    // handling it (or forwarding further to native).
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
  if (!isEmbedded) {
    window.postMessage = window.parent.postMessage;
  }
})();
