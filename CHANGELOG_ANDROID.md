# Android Changelog

## [3.1.1] - 2026-12-31 - Permanent signed Android release
- Added dedicated release signing using a permanent Android developer key; debug builds remain independent.
- Enabled release shrinking and minification, and isolated Android update checks from Windows releases.
- Existing debug installations require a one-time uninstall before installing this signed release.

## [3.1.0] - 2026-12-31 - Android reliability update
- Redesigned the dashboard with a compact activity timeline, session controls and glass-style surfaces.
- Added mobile page navigation before batch submission.
- Added automatic portal routing after sign-in and simplified onboarding.
- Preserved the portal view across app tabs, and added checkpoint and timeout handling for interrupted sessions.
- Corrected retry timing, added automatic recovery when new records appear, and preserved pending submissions across interruptions without submitting again.
- Added regression tests for mobile pagination, slow submission reconciliation, and recovery when a new batch appears. All 10 Rust tests and 2 Android unit tests passed; the 1,000-batch simulation passed.
- Background operation remains subject to Android and WebView restrictions. Fast Verify is model-free and does not validate audio.

## [3.1.0] - 2026-12-31 — Initial Android Release (VaniGlass + Rust Core)
- Added platform-independent Rust core (`core/`) with 15-state batch machine, progress watchdog, bounded recovery engine, and JNI bindings (`packages/android-bindings/`).
- Built native Kotlin + Jetpack Compose Android app (`apps/android/`) with VaniGlass UI (Dark/Light + Reduced Transparency), embedded Swecha WebView Portal, SQLite Session History, Foreground Service + WorkManager, 5-step Onboarding, and GitHub Releases APK update checker.
- Added GitHub Actions Android CI workflow (`.github/workflows/android.yml`).
