# Android Background Execution & Restrictions

- VaniVerify uses `FOREGROUND_SERVICE_DATA_SYNC` (`VaniSessionForegroundService`) started explicitly when the user taps **Start Fast Verify**.
- A persistent notification displays live state, processed count, confirmed batches, elapsed time, and **Pause / Resume / Stop / Open** actions.
- `WorkManager` (`SessionRecoveryWorker`) checks saved checkpoints and network connectivity for permitted deferred recovery.
- **Honest OEM Limitations:** Android Doze mode and aggressive OEM battery managers (Xiaomi, Vivo, Realme, Samsung) may throttle background WebView timers when the screen is locked. VaniVerify persists atomic checkpoints before batch submissions so sessions resume cleanly without duplicate submissions—it does not use hidden audio loops or fake service categories to bypass OS limits.
