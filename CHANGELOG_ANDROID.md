# Android Changelog

## [3.1.0] - 2026-12-31 — Initial Android Release (VaniGlass + Rust Core)
- Added platform-independent Rust core (`core/`) with 15-state batch machine, progress watchdog, bounded recovery engine, and JNI bindings (`packages/android-bindings/`).
- Built native Kotlin + Jetpack Compose Android app (`apps/android/`) with VaniGlass UI (Dark/Light + Reduced Transparency), embedded Swecha WebView Portal, SQLite Session History, Foreground Service + WorkManager, 5-step Onboarding, and GitHub Releases APK update checker.
- Added GitHub Actions Android CI workflow (`.github/workflows/android.yml`).
