/**
 * Bridge Contracts — Single Source of Truth
 * ===========================================
 *
 * This file defines EVERY native method the web layer can call,
 * plus the handshake protocol that detects if the web app is running
 * inside a verified native container.
 *
 *   ✦ Add a new user-facing method here first.
 *   ✦ Implement on each platform (iOS / Android / Web).
 *   ✦ The web layer gets full type inference from this file.
 *
 * ── Adding a new method ─────────────────────────────────────────
 *
 *   1. Add an entry to NativeMethodMap with params & result types.
 *   2. Add metadata to NATIVE_METHODS (label, description).
 *   3. Implement the handler in NativeBridge.swift / NativeBridge.kt.
 *   4. Done — TypeScript will enforce the contract at compile time.
 *
 * ── Example: adding get_contacts ────────────────────────────────
 *
 *   NativeMethodMap:
 *     get_contacts: {
 *       params: { query?: string; limit?: number };
 *       result: Array<{ name: string; phone: string }>;
 *     };
 *
 *   NATIVE_METHODS:
 *     get_contacts: {
 *       method: "get_contacts",
 *       label: "Get Contacts",
 *       description: "Fetch device contacts matching a query",
 *     };
 *
 *   Then implement in Swift / Kotlin / Web-layer mock.
 */

// ═════════════════════════════════════════════════════════════════
//  HANDSHAKE — first thing that happens on page load
// ═════════════════════════════════════════════════════════════════

/**
 * Info returned by the native container during the handshake.
 * If no native container responds within the timeout, the bridge
 * assumes standalone mode and `connected` is false.
 */
export interface BridgeStatus {
  /** Whether a verified native container responded. */
  connected: boolean;

  /** Which platform is hosting the WebView. */
  platform?: "ios" | "android" | "iframe";

  /** Native bridge software version. */
  version?: string;

  /** List of features the native container supports. */
  features?: string[];
}

// ═════════════════════════════════════════════════════════════════
//  USER-FACING METHOD MAP — add new methods here
// ═════════════════════════════════════════════════════════════════

export interface NativeMethodMap {
  open_camera: {
    params: {
      facing?: "rear" | "front";
      flash?: "auto" | "on" | "off";
    };
    result: {
      uri: string;
      width: number;
      height: number;
      facing: string;
    };
  };

  biometric: {
    params: {
      type?: "face" | "fingerprint" | "iris";
      reason?: string;
    };
    result: {
      authenticated: boolean;
      method: string;
      confidence: number;
    };
  };

  // ──  Add new methods below this line  ──────────────────────

  // Example:
  // get_contacts: {
  //   params: { query?: string; limit?: number };
  //   result: Array<{ name: string; phone: string }>;
  // };
}

// ═════════════════════════════════════════════════════════════════
//  DERIVED TYPES  (used by native-bridge.ts)
// ═════════════════════════════════════════════════════════════════

/** All valid user-facing method names (e.g. "open_camera" | "biometric"). */
export type NativeMethod = keyof NativeMethodMap;

/** Params type for a given method — inferred from the map. */
export type NativeParams<M extends NativeMethod> = NativeMethodMap[M]["params"];

/** Result type for a given method — inferred from the map. */
export type NativeResult<M extends NativeMethod> = NativeMethodMap[M]["result"];

/** Type‑safe invoke signature. */
export type InvokeFn = <M extends NativeMethod>(
  method: M,
  params: NativeParams<M>,
  timeout?: number,
) => Promise<NativeResult<M>>;

// ═════════════════════════════════════════════════════════════════
//  METHOD METADATA  (documentation, tooltips, admin UI, etc.)
// ═════════════════════════════════════════════════════════════════

export interface NativeMethodDescriptor<M extends NativeMethod = NativeMethod> {
  method: M;
  label: string;
  description: string;
}

/** Every registered method with human-readable metadata. */
export const NATIVE_METHODS: { [K in NativeMethod]: NativeMethodDescriptor<K> } = {
  open_camera: {
    method: "open_camera",
    label: "Open Camera",
    description: "Capture a photo using the device camera",
  },
  biometric: {
    method: "biometric",
    label: "Biometric Auth",
    description: "Authenticate the user via biometric sensor",
  },
};

/** Convenience: all method names as a flat array. */
export const NATIVE_METHOD_NAMES: NativeMethod[] = Object.keys(NATIVE_METHODS) as NativeMethod[];

/** Look up metadata for a method name (with runtime validation). */
export function getMethodDescriptor(method: string): NativeMethodDescriptor | undefined {
  return NATIVE_METHODS[method as NativeMethod];
}

/** Check if a method name is registered in the contract. */
export function isValidMethod(method: string): method is NativeMethod {
  return method in NATIVE_METHODS;
}
