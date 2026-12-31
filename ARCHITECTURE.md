# VaniVerify Cross-Platform Architecture

```
VaniVerify/
  core/                    # Platform-independent Rust workspace
    batch-manager/         # 15-state BatchState machine, BatchTracker, generation scoping
    recovery-engine/       # ProgressWatchdog, bounded exponential backoff, safe refresh rules
    session-manager/       # SessionConfig, SessionStats, ErrorCode, SessionCheckpoint
    portal-adapters/       # Swecha DOM snapshot/action JS scripts + token redaction
    rust-engine/           # VaniEngine orchestrating ticks, stats, timeline, checkpoints
  packages/
    android-bindings/      # JNI cdylib (libvaniverify_core.so)
  apps/
    android/               # Kotlin + Jetpack Compose + WebView + ForegroundService + WorkManager
  shared/
    design-system/         # VaniGlass tokens.json
  electron/, src/          # Existing stable Windows Desktop Electron/React/ONNX app (preserved)
```
