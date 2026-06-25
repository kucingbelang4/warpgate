/**
 * Native Bridge — postMessage-based RPC adapter (JavaScript)
 *
 * On init(), the bridge performs a handshake with the native container.
 * Check `bridge.ready` to know if the app is running inside native:
 *
 * Usage:
 *   const bridge = init();
 *   bridge.ready.then((status) => {
 *     if (status.connected) {
 *       console.log(`Native: ${status.platform}`);
 *     } else {
 *       console.log("Standalone mode");
 *     }
 *   });
 *
 *   const photo = await invoke("open_camera", { facing: "rear" });
 *   const auth  = await invoke("biometric", { type: "face" });
 */

// ── Constants ──────────────────────────────────────────────────
const HANDSHAKE_ID = "__bridge_handshake__";
const HANDSHAKE_TIMEOUT = 1500;

// ── State ──────────────────────────────────────────────────────
const pending = new Map();
let idCounter = 0;
let targetWindow = null;
let targetOrigin = "*";
let _bridgeStatus = { connected: false };

let handshakeResolve = null;
let handshakeTimer = null;

// ── Configuration ──────────────────────────────────────────────
export function configure(win, origin) {
  targetWindow = win ?? window.parent;
  if (origin !== undefined) targetOrigin = origin;
}

// ── Message handler ────────────────────────────────────────────
export function handleNativeResponse(event) {
  const data = event.data;
  if (!data || typeof data !== "object" || !data.id) return;

  // Handshake response?
  if (data.id === HANDSHAKE_ID && handshakeResolve && data.platform) {
    clearTimeout(handshakeTimer);
    handshakeTimer = null;
    _bridgeStatus = {
      connected: !data.error,
      platform: data.platform,
      version: data.version,
      features: data.features,
    };
    handshakeResolve(_bridgeStatus);
    handshakeResolve = null;
    return;
  }

  // Regular invoke response?
  if (!pending.has(data.id)) return;
  const req = pending.get(data.id);
  pending.delete(data.id);
  clearTimeout(req.timer);
  if (data.error) {
    req.reject(new Error(typeof data.error === "string" ? data.error : JSON.stringify(data.error)));
  } else {
    req.resolve(data.result !== undefined ? data.result : data);
  }
}

// ── Handshake ──────────────────────────────────────────────────
function performHandshake() {
  return new Promise((resolve) => {
    handshakeResolve = resolve;
    handshakeTimer = setTimeout(() => {
      if (handshakeResolve) {
        _bridgeStatus = { connected: false };
        handshakeResolve(_bridgeStatus);
        handshakeResolve = null;
        handshakeTimer = null;
      }
    }, HANDSHAKE_TIMEOUT);

    const win = targetWindow ?? window.parent;
    win.postMessage({ id: HANDSHAKE_ID, method: "__handshake__", params: {} }, targetOrigin);
  });
}

// ── Public API ─────────────────────────────────────────────────

/**
 * Invoke a native function. Returns a Promise.
 *
 * @param {string} method   Native method name
 * @param {object} params   Serializable arguments
 * @param {number} timeout  Milliseconds before timeout (default 30000)
 * @returns {Promise<any>}
 */
export function invoke(method, params = {}, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const id = `native_${++idCounter}_${Date.now()}`;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Native bridge: "${method}" timed out after ${timeout}ms`));
    }, timeout);
    pending.set(id, { resolve, reject, timer });
    const win = targetWindow ?? window.parent;
    win.postMessage({ id, method, params }, targetOrigin);
  });
}

/**
 * Initialize the bridge. Sets up the message listener and performs
 * a handshake to detect if running inside a native container.
 *
 * @param {string} [origin]  Optional target origin restriction
 * @returns {{ ready: Promise<{connected, platform, version, features}> }}
 */
export function init(origin) {
  configure(window.parent, origin);
  window.addEventListener("message", handleNativeResponse);
  const ready = performHandshake();
  return { ready };
}
