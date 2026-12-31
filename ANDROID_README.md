# VaniVerify Android (VaniGlass Edition)

## Quick start

1. Install the APK from the project's official release source, or join the Google Play test when available.
2. Open VaniVerify and select Sign in. Complete authentication on the official Swecha portal; VaniVerify opens the proofreading page automatically.
3. Return to Dashboard and start a session only for an authorized workflow. Fast Verify does not inspect audio, and its outcomes remain unverified.
4. If a batch or submission is slow, leave the session running; the app checks the portal again without repeating an unconfirmed submission.
5. Android may suspend WebView, stop background execution or restrict the foreground service. Reopen the app to continue a permitted session; the notification provides pause and stop controls.

## Installation and security

Keep Google Play Protect enabled. New sideloaded APKs may prompt for scanning; allow the scan to complete. Signing an APK does not guarantee that a scan prompt will disappear. For simpler student distribution, use a properly signed app bundle on the Google Play internal or closed testing track, subject to Google Play requirements. Do not distribute a debug-signed APK as a stable public release.

VaniVerify Android brings the Swecha Fast Verify workflow to Android 8.0+ (API 26+) using a shared Rust state-machine core (`core/`) and native Kotlin + Jetpack Compose UI (`apps/android/`).

## Key Features
- **Zero Electron / Node.js / Python / Model Downloads:** Lightweight native Compose app backed by compiled Rust `.so` libraries (`arm64-v8a`, `armeabi-v7a`, `x86_64`).
- **VaniGlass Design System:** Smoked translucent emerald-graphite surfaces (`#081513`, `#101F1D`, `#142824`, `#55E6A5`), dark & light modes, plus reduced-transparency toggle.
- **Resilient Batch State Machine & Watchdog:** 15 explicit states prevent silent "Waiting for next batch" stalls across reused card IDs, network drops, and delayed submissions.
- **Permitted Background Operation:** Foreground service (`FOREGROUND_SERVICE_DATA_SYNC`) with persistent Pause/Resume/Stop notification controls and checkpoint persistence.
- **Model-Free Transparency:** Clearly marks Fast Verify actions as **Unverified (Fast Yes)** in Session History (never misrepresenting unchecked audio as verified).
