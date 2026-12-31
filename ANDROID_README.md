# VaniVerify Android (VaniGlass Edition)

VaniVerify Android brings the Swecha Fast Verify workflow to Android 8.0+ (API 26+) using a shared Rust state-machine core (`core/`) and native Kotlin + Jetpack Compose UI (`apps/android/`).

## Key Features
- **Zero Electron / Node.js / Python / Model Downloads:** Lightweight native Compose app backed by compiled Rust `.so` libraries (`arm64-v8a`, `armeabi-v7a`, `x86_64`).
- **VaniGlass Design System:** Smoked translucent emerald-graphite surfaces (`#081513`, `#101F1D`, `#142824`, `#55E6A5`), dark & light modes, plus reduced-transparency toggle.
- **Resilient Batch State Machine & Watchdog:** 15 explicit states prevent silent "Waiting for next batch" stalls across reused card IDs, network drops, and delayed submissions.
- **Permitted Background Operation:** Foreground service (`FOREGROUND_SERVICE_DATA_SYNC`) with persistent Pause/Resume/Stop notification controls and checkpoint persistence.
- **Model-Free Transparency:** Clearly marks Fast Verify actions as **Unverified (Fast Yes)** in Session History (never misrepresenting unchecked audio as verified).
