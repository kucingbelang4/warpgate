# Native Bridge — postMessage RPC for WebView Apps

A lightweight JavaScript/TypeScript adapter that lets web code call native
iOS/Android functions through a `postMessage` bridge — and get typed results
back as Promises.

```
invoke("open_camera", { facing: "rear" }).then((photo) => {
  console.log(photo.uri) // "file:///photos/IMG_001.jpg"
})

invoke("biometric", { type: "face" }).then((auth) => {
  console.log(auth.authenticated) // true
})
```

---

## Architecture

```
┌─────────────────────────────────────┐
│  Web page (React / Vue / vanilla)   │
│                                     │
│  invoke("camera")                   │
│    ├─ native-bridge.ts              │
│    └─ parent.postMessage({id,method,params})
└──────────┬──────────────────────────┘
           │
           ▼
┌─────────────────────────────────────┐
│  injected-bridge.js  (inside WebView)│
│                                     │
│  intercepts postMessage → routes to │
│    either:                          │
│    ├─ iOS:    webkit.messageHandlers│
│    └─ Android: NativeBridge class   │
│                                     │
│  also exposes __resolveNativeResponse│
└──────┬──────────────────────┬───────┘
       │                      │
       ▼                      ▼
┌──────────────┐    ┌──────────────┐
│ NativeBridge │    │ NativeBridge │
│ .swift (iOS) │    │ .kt (Android)│
│              │    │              │
│ register()   │    │ register()   │
│ async handler│    │ suspend fn   │
│ evaluateJS() │    │ evaluateJS() │
└──────┬───────┘    └──────┬───────┘
       │                    │
       └────────┬──────────┘
                │
                ▼
┌─────────────────────────────────────┐
│  synthetic MessageEvent             │
│  __resolveNativeResponse({id,result})│
└──────────┬──────────────────────────┘
           │
           ▼
┌─────────────────────────────────────┐
│  handleNativeResponse(event)        │
│    ├─ match {id} → pending promise  │
│    ├─ resolve(result)               │
│    └─ .then(output => …)            │
└─────────────────────────────────────┘
```

---

## Handshake Protocol

On every page load, the bridge performs a **handshake** to detect whether the
app is running inside a verified native container:

```
Page load
  │
  ▼
init()
  ├── Set up message listener
  └── Send handshake probe ── { id:"__bridge_handshake__", method:"__handshake__" } ──→ native
                                 │
                                 ├── Native responds within 1.5s?
                                 │     YES → { platform, version, features }
                                 │            connected: true ✅  → enable native features
                                 │
                                 └── No response in 1.5s?
                                       connected: false ⚠️  → standalone fallback
```

**How the app uses it:**

```typescript
import { init, invoke } from "./native-bridge";

const bridge = init();

bridge.ready.then((status) => {
  if (status.connected) {
    console.log(`Native ${status.platform} — ${status.features?.join(", ")}`);
    // Enable camera, biometric, etc.
  } else {
    console.log("Standalone — using web fallbacks");
  }
});
```

**Detection logic in `injected-bridge.js`:**

| Scenario | postMessage routed to | Handshake result |
|---|---|---|
| Inside iOS WKWebView | `webkit.messageHandlers.nativeBridge` | ✅ `connected: true` |
| Inside Android WebView | `NativeBridge.postMessage()` | ✅ `connected: true` |
| Inside iframe with parent | `window.parent.postMessage()` (forwarded) | ✅ if parent responds |
| Standalone (browser dev) | Dropped (no parent) | ⚠️ Timeout → `connected: false` |

The native side auto-registers the `__handshake__` handler — no developer setup
required. It returns the platform name, version, and a list of registered
features so the web layer knows what's available.

---

## Contract-Driven Development

All native methods are defined in **one TypeScript file** — `bridge-contracts.ts`.
It is the **single source of truth**.

```
                  bridge-contracts.ts
                  (authoritative spec)
                  ───────────────────
                  NativeMethodMap {
                    open_camera  → { facing?, flash? } → { uri, width, height }
                    biometric    → { type?, reason? }  → { authenticated, ... }
                  }
                        │
          ┌─────────────┼─────────────┐
          ▼             ▼             ▼
   BridgeContracts   BridgeContracts  native-bridge.ts
   .swift             .kt             (type-safe invoke)
   (iOS mirror)      (Android mirr.)

   Register:          Register:       Usage:
   registerTyped(     registerTyped(   invoke("open_camera",
     .openCamera) {     OPEN_CAMERA) {  { facing: "rear" })
     (p: Params) in     (p: Params) ->  // ^ auto-completes
       return Result      Result       // params & return type
   }                  }
```

**Adding a new native method requires:**
1. Add to `NativeMethodMap` in `bridge-contracts.ts` (params + return types)
2. Mirror in `BridgeContracts.swift` (structs) and `BridgeContracts.kt` (data classes)
3. Implement the handler on each platform → done

The web layer gets **full type inference** — auto-complete on method names,
params, and return types — all from the contract.

---

## Project Structure

```
native-bridge/
├── bridge-contracts.ts       # ★ SINGLE SOURCE OF TRUTH — all native methods
├── native-bridge.ts          # Web-side TypeScript adapter (invoke, init) — uses contracts
├── native-bridge.js          # Same API, plain JavaScript
├── injected-bridge.js        # WebView shim (intercepts → routes → resolves)
├── NativeBridge.swift        # iOS native handler
├── BridgeContracts.swift     # iOS mirror of bridge-contracts.ts
├── NativeBridge.kt           # Android native handler
├── BridgeContracts.kt        # Android mirror of bridge-contracts.ts
├── native-side-handler.js    # Reference / iframe test stub
├── README.md
└── example/
    ├── web/                  # HTML/JS demo page
    ├── android/              # Minimal Android app
    └── ios/                  # Minimal iOS app
```

---

## Web Usage

### Install

Copy `native-bridge.ts` (or `native-bridge.js`) into your web project.

### Initialize

```typescript
import { init, invoke } from "./native-bridge";

// Call once at app startup — performs handshake automatically
const bridge = init();

// Check if running inside a native container
bridge.ready.then((status) => {
  if (status.connected) {
    console.log(`Connected to ${status.platform}`);
    // Enable native features
  } else {
    console.log("Standalone mode");
  }
});
```

Or with async/await:

```typescript
const bridge = init();
const { connected, platform } = await bridge.ready;

if (connected) {
  const photo = await invoke("open_camera", { facing: "rear" });
}
```

If your page runs inside an iframe with a specific target origin:

```typescript
const bridge = init("https://app.nativehost.com");
```

### Invoke a native function

```typescript
// With .then()
invoke("open_camera", { facing: "rear" }).then((photo) => {
  console.log("Photo:", photo.uri);
}).catch((err) => {
  console.error("Camera failed:", err.message);
});

// With async/await
try {
  const auth = await invoke("biometric", { type: "face" });
  console.log("Authenticated:", auth.authenticated);
} catch (err) {
  console.error("Auth failed:", err.message);
}
```

### Contract-driven type safety (recommended)

```typescript
import { invoke } from "./native-bridge";
// Types come from bridge-contracts.ts — no manual interfaces needed.

// ✅ Method name auto-completes to "open_camera" | "biometric"
// ✅ Params are type-checked against the contract
// ✅ Return value is typed from the contract
const photo = await invoke("open_camera", { facing: "rear" });
console.log(photo.uri);    // string
console.log(photo.width);  // number

const auth = await invoke("biometric", { type: "face" });
console.log(auth.authenticated); // boolean
console.log(auth.confidence);    // number

// ❌ Compile errors:
// invoke("typo", {});                   // unknown method
// invoke("open_camera", { bad: 1 });    // unknown param
```

### Timeout

The third argument sets a custom timeout (default 30s):

```typescript
invoke("slow_operation", {}, 5000) // 5 second timeout
  .catch((err) => console.error("Timed out:", err.message));
```

---

## iOS Integration

### 1. Add files to your Xcode project

| File | Location |
|---|---|
| `NativeBridge.swift` | Your app source group |
| `BridgeContracts.swift` | Your app source group |
| `injected-bridge.js` | App bundle (drag into project, ensure "Copy Bundle Resources") |

### 2. Wire up in your ViewController

Two registration styles — pick one per method:

```swift
import UIKit
import WebKit

class ViewController: UIViewController {

    private var webView: WKWebView!
    private var bridge: NativeBridge!

    override func viewDidLoad() {
        super.viewDidLoad()

        // ── Configure WebView ──────────────────────────────────
        let config = WKWebViewConfiguration()

        bridge = NativeBridge(webView: webView)

        // Option A — Typed (contract-safe, recommended)
        // Uses structs from BridgeContracts.swift
        bridge.registerTyped(.openCamera) { (params: OpenCameraParams) in
            let facing = params.facing ?? "rear"
            let image = try await CameraService.takePhoto(facing: facing)
            return OpenCameraResult(
                uri: image.path,
                width: image.width,
                height: image.height,
                facing: facing
            )
        }

        // Option B — Untyped (flexible, less boilerplate)
        bridge.register("biometric") { params in
            let type = params["type"] as? String ?? "face"
            return try await BiometricService.authenticate(type: type)
        }

        // Inject the bridge shim + message handler
        config.userContentController.add(bridge, name: "nativeBridge")
        config.userContentController.addUserScript(bridge.injectedScript)

        // ── Create WebView ─────────────────────────────────────
        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(webView)

        // ── Load your app ──────────────────────────────────────
        if let url = Bundle.main.url(forResource: "index", withExtension: "html",
                                     subdirectory: "web") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }
}
```

### 3. Mock services for testing

```swift
enum CameraService {
    static func takePhoto(facing: String) async throws -> [String: Any] {
        return [
            "uri": "file:///photos/IMG_\(Int(Date().timeIntervalSince1970)).jpg",
            "width": 1920,
            "height": 1080
        ]
    }
}

enum BiometricService {
    static func authenticate(type: String) async throws -> [String: Any] {
        return ["authenticated": true, "method": type]
    }
}
```

---

## Android Integration

### 1. Add files to your project

| File | Location |
|---|---|
| `NativeBridge.kt` | `app/src/main/java/com/yourapp/` |
| `BridgeContracts.kt` | `app/src/main/java/com/yourapp/bridge/` |
| `injected-bridge.js` | `app/src/main/assets/` |

### 2. Wire up in your MainActivity

Two registration styles — pick one per method:

```kotlin
package com.yourapp

import android.os.Bundle
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var bridge: NativeBridge

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)

        bridge = NativeBridge(webView)

        // Option A — Typed (contract-safe, recommended)
        // Uses data classes from BridgeContracts.kt
        bridge.registerTyped(NativeMethod.OPEN_CAMERA) { params: OpenCameraParams ->
            val image = CameraService.takePhoto(params.facing ?: "rear")
            OpenCameraResult(
                uri = image.path,
                width = image.width,
                height = image.height,
                facing = params.facing ?: "rear"
            )
        }

        // Option B — Untyped (flexible, less boilerplate)
        bridge.register("biometric") { params ->
            val type = params["type"] as? String ?: "face"
            BiometricService.authenticate(type)
        }

        // Enable JavaScript and attach bridge
        webView.settings.javaScriptEnabled = true
        webView.addJavascriptInterface(bridge, "NativeBridge")
        bridge.inject()

        setContentView(webView)

        // Load your web app
        webView.loadUrl("file:///android_asset/web/index.html")
    }

    override fun onDestroy() {
        super.onDestroy()
        bridge.destroy()
    }
}
```

### 3. Mock services for testing

```kotlin
object CameraService {
    suspend fun takePhoto(facing: String): Map<String, Any?> {
        return mapOf(
            "uri" to "file:///photos/IMG_${System.currentTimeMillis()}.jpg",
            "width" to 1920,
            "height" to 1080
        )
    }
}

object BiometricService {
    suspend fun authenticate(type: String): Map<String, Any?> {
        return mapOf("authenticated" to true, "method" to type)
    }
}
```

### 4. AndroidManifest.xml

```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.yourapp">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />

    <application
        android:allowBackup="true"
        android:label="Bridge Demo"
        android:supportsRtl="true"
        android:theme="@style/Theme.AppCompat.Light">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
```

### 5. Dependencies (app/build.gradle.kts)

```kotlin
plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "com.yourapp"
    compileSdk = 34

    defaultConfig {
        minSdk = 24
        targetSdk = 34
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
}
```

---

## End-to-End Example

Here's the full lifecycle for an `open_camera` call across all three layers:

### Step 0 — Handshake (page load)

```typescript
// Web: init() sends handshake probe
const bridge = init();

bridge.ready.then((status) => {
  if (status.connected) {
    // Native responded — bridge is active
  }
});
```

```javascript
// Injected shim intercepts handshake, routes to native platform
window.parent.postMessage({ id: "__bridge_handshake__", method: "__handshake__" }, "*");
```

```swift
// iOS: auto-registered __handshake__ handler responds
// No developer setup needed — NativeBridge.init() registers it.
{
  "platform": "ios",
  "version": "1.0.0",
  "features": ["camera", "biometric"]
}
```

```kotlin
// Android: same — auto-registered in NativeBridge init block
{
  "platform": "android",
  "version": "1.0.0",
  "features": ["camera", "biometric"]
}
```

### Step 1 — Web calls invoke

```typescript
// Web: user taps "Open Camera"
const photo = await invoke("open_camera", {
  facing: "rear",
  flash: "auto",
});
// Step 5: Promise resolves with the native result
showPreview(photo.uri);
```

### Step 2 — Shim intercepts postMessage

```javascript
// Injected shim relays to native platform
window.parent.postMessage = function (data, targetOrigin) {
  // Routes to platform bridge:
  if (window.webkit?.messageHandlers?.nativeBridge) {
    window.webkit.messageHandlers.nativeBridge.postMessage(data);  // iOS
  } else if (window.NativeBridge) {
    window.NativeBridge.postMessage(JSON.stringify(data));         // Android
  }
};
```

### Step 3 — Native executes

// iOS // Android

```swift
// ── Step 3: iOS receives message ───────────────────────────────────
bridge.register("open_camera") { params in
    // Step 4: Execute native function
    let image = try await AVCaptureService.takePhoto(
        facing: params["facing"] as? String ?? "rear"
    )

    // Step 5: Return result → automatically sent back to JS
    return [
        "uri": image.filePath,
        "width": image.width,
        "height": image.height,
    ]
}
```

```kotlin
// ── Step 3: Android receives message ───────────────────────────────
bridge.register("open_camera") { params ->
    // Step 4: Execute native function
    val image = CameraService.takePhoto(
        facing = params["facing"] as? String ?: "rear"
    )

    // Step 5: Return result → automatically sent back to JS
    mapOf(
        "uri" to image.filePath,
        "width" to image.width,
        "height" to image.height,
    )
}
```

### Web (resolution)

```typescript
// ── Step 6: Web receives result via synthetic MessageEvent ─────────
// __resolveNativeResponse({id:"native_1_...", result:{uri:"..."}})
//   → handleNativeResponse(event)
//   → resolve(result)
//   → .then(photo => showPreview(photo.uri))

invoke<PhotoResult>("open_camera", { facing: "rear" }).then(showPreview);
```

---

## API Reference

### Contract (bridge-contracts.ts)

| Export | Description |
|---|---|
| `NativeMethodMap` | Interface map — method name → `{ params, result }` |
| `NativeMethod` | `"open_camera" \| "biometric"` (union type) |
| `NativeParams<M>` | Params type for method `M` |
| `NativeResult<M>` | Result type for method `M` |
| `NATIVE_METHODS` | Runtime metadata (label, description) |
| `isValidMethod(method)` | Runtime method name guard |

### Web Side (native-bridge.ts)

| Function | Description |
|---|---|
| `init(origin?)` | Set up listener + send handshake probe. Returns `BridgeHandle` |
| `handle.ready` | `Promise<BridgeStatus>` — resolves when handshake completes or times out |
| `configure(win, origin?)` | Custom target window and origin restriction |
| `invoke(method, params, timeout?)` | Send RPC call — fully typed from contract |
| `handleNativeResponse(event)` | Message event handler (wired up automatically by `init`) |

**Types:**

| Type | Fields |
|---|---|
| `BridgeStatus` | `{ connected: boolean, platform?: string, version?: string, features?: string[] }` |
| `BridgeHandle` | `{ ready: Promise<BridgeStatus> }` |

### Native Side — iOS (NativeBridge.swift)

| Method | Description |
|---|---|
| `register(method, handler)` | Register a handler with `[String: Any]` params |
| `registerTyped(.method, handler)` | Register with typed `Codable` params/result from BridgeContracts |
| `unregister(method)` | Remove a registered function |

### Native Side — Android (NativeBridge.kt)

| Method | Description |
|---|---|
| `register(method, handler)` | Register a handler with `Map<String, Any?>` params |
| `registerTyped(METHOD, handler)` | Register with typed data class params/result from BridgeContracts |
| `unregister(method)` | Remove a registered function |
| `inject()` | Inject the bridge shim JS into the WebView |
| `destroy()` | Cancel coroutines and release resources |

---

## Browser Dev / Testing

When testing in a desktop browser (no native bridge), the injected shim falls
back to the original `window.parent.postMessage`. For iframe-based testing the
`native-side-handler.js` file provides stub handlers that respond with mock
data — useful for developing the web layer without a device.
