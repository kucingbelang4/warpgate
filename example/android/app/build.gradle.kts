plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "com.example.bridge"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.example.bridge"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    // WebView is part of the Android SDK — no extra dependency needed.
    // The NativeBridge uses org.json which is also built-in.

    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
}
