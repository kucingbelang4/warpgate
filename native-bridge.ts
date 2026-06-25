/**
 * Native Bridge — postMessage-based RPC adapter
 * ──────────────────────────────────────────────
 *
 * On init(), the bridge performs a handshake with the native container:
 *
 *   web ── { id:"__bridge_handshake__", method:"__handshake__" } ──→ native
 *   web ←─ { id:"__bridge_handshake__", platform, features }    ── native
 *
 * If no native container responds before the timeout, `connected` is
 * `false` and the app runs in standalone mode.  Subsequent `invoke()`
 * calls will timeout — the app should check `ready` first.
 *
 * Types are driven by bridge-contracts.ts — the single source of truth.
 *
 * Usage:
 *   const bridge = init();
 *
 *   bridge.ready.then((status) => {
 *     if (status.connected) {
 *       console.log(`Native: ${status.platform}`);
 *     } else {
 *       console.log("Standalone mode");
 *     }
 *   });
 *
 *   const photo = await invoke("open_camera", { facing: "rear" });
 *   console.log(photo.uri);
 */

import type {
  NativeMethod,
  NativeParams,
  NativeResult,
  BridgeStatus,
} from "./bridge-contracts";

// ── Constants ───────────────────────────────────────────────────────────────

/** Fixed handshake request/response ID (not routed through the pending map). */
const HANDSHAKE_ID = "__bridge_handshake__";

/** How long to wait for a handshake response before declaring standalone mode. */
const HANDSHAKE_TIMEOUT = 1_500;

// ── Internal state ──────────────────────────────────────────────────────────

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingRequest>();

let requestIdCounter = 0;
let targetOrigin = "*";
let targetWindow: WindowProxy | null = null;
let _bridgeStatus: BridgeStatus = { connected: false };

// Handshake one-shot
let handshakeResolve: ((status: BridgeStatus) => void) | null = null;
let handshakeTimer: ReturnType<typeof setTimeout> | null = null;

// ── Configuration ───────────────────────────────────────────────────────────

/**
 * Configure where postMessages are sent.
 *
 * @param win    The iframe's contentWindow or the native WebView window.
 *               Defaults to `window.parent` (page → parent frame / WebView).
 * @param origin Restrict target origin for security. Defaults to "*".
 */
export function configure(win?: WindowProxy | null, origin?: string): void {
  targetWindow = win ?? window.parent;
  if (origin !== undefined) targetOrigin = origin;
}

/**
 * The message event handler — wire this up in your bootstrap.
 *
 *   window.addEventListener("message", handleNativeResponse);
 *
 * @internal
 */
export function handleNativeResponse(event: MessageEvent): void {
  const data = event.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object") return;

  const id = data.id as string | undefined;
  if (!id) return;

  // ── Handshake response (handled outside the pending map) ────────
  // Only accept if the native container included `platform` — this
  // prevents our own sent message from looping back in standalone mode.
  if (id === HANDSHAKE_ID && handshakeResolve && data.platform) {
    clearTimeout(handshakeTimer!);
    handshakeTimer = null;

    const status: BridgeStatus = {
      connected: !("error" in data),
      platform: data.platform as BridgeStatus["platform"],
      version: data.version as string | undefined,
      features: data.features as string[] | undefined,
    };

    _bridgeStatus = status;
    handshakeResolve(status);
    handshakeResolve = null;
    return;
  }

  // ── Regular invoke response ──────────────────────────────────────
  if (!pending.has(id)) return;

  const req = pending.get(id)!;
  pending.delete(id);
  clearTimeout(req.timer);

  if ("error" in data) {
    const msg =
      typeof data.error === "string"
        ? data.error
        : JSON.stringify(data.error);
    req.reject(new Error(msg));
  } else {
    req.resolve("result" in data ? data.result : data);
  }
}

// ── Handshake ───────────────────────────────────────────────────────────────

/**
 * Send the handshake probe and wait for a response (or timeout).
 */
function performHandshake(): Promise<BridgeStatus> {
  return new Promise<BridgeStatus>((resolve) => {
    handshakeResolve = resolve;

    // Timeout — assume standalone if no response
    handshakeTimer = setTimeout(() => {
      if (handshakeResolve) {
        _bridgeStatus = { connected: false };
        handshakeResolve(_bridgeStatus);
        handshakeResolve = null;
        handshakeTimer = null;
      }
    }, HANDSHAKE_TIMEOUT);

    const win = targetWindow ?? window.parent;
    win.postMessage(
      { id: HANDSHAKE_ID, method: "__handshake__", params: {} },
      targetOrigin,
    );
  });
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Invoke a native function via the postMessage bridge.
 *
 * The method name and params are type-checked against bridge-contracts.ts.
 * Only registered methods with the correct param shapes will compile.
 *
 * @param method  Native method name — auto-completes from the contract.
 * @param params  Serializable parameters — shape validated by the contract.
 * @param timeout Milliseconds before the promise rejects (default 30 s).
 */
export function invoke<M extends NativeMethod>(
  method: M,
  params: NativeParams<M>,
  timeout?: number,
): Promise<NativeResult<M>>;

// ── Runtime implementation ──────────────────────────────────────────────────

export function invoke(
  method: string,
  params: Record<string, unknown> = {},
  timeout = 30_000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = `native_${++requestIdCounter}_${Date.now()}`;

    const timer = setTimeout(() => {
      pending.delete(id);
      reject(
        new Error(`Native bridge: "${method}" timed out after ${timeout} ms`),
      );
    }, timeout);

    pending.set(id, { resolve, reject, timer });

    const win = targetWindow ?? window.parent;
    win.postMessage({ id, method, params }, targetOrigin);
  });
}

// ── Bridge handle ───────────────────────────────────────────────────────────

export interface BridgeHandle {
  /**
   * Promise that resolves after the handshake completes (or times out).
   *
   * Check `status.connected` to know if the native bridge is available:
   *
   * ```ts
   * const bridge = init();
   * const status = await bridge.ready;
   *
   * if (status.connected) {
   *   // Use native features
   *   invoke("open_camera", {}).then(console.log);
   * } else {
   *   // Standalone — use web fallbacks
   * }
   * ```
   */
  ready: Promise<BridgeStatus>;
}

/**
 * Initialize the bridge.
 *
 * Sets up the message listener and immediately sends a handshake probe
 * to detect if the page is running inside a verified native container.
 *
 * @param origin Optional target origin restriction for security.
 */
export function init(origin?: string): BridgeHandle {
  configure(window.parent, origin);
  window.addEventListener("message", handleNativeResponse);

  const ready = performHandshake();

  return { ready };
}
