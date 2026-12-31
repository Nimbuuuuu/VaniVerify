# Performance Report — VaniVerify Android

## Measured Build & Binary Artifacts
- **Debug Universal APK (`app-universal-debug.apk`):** `18,571,531` bytes (`17.71 MiB`) — meets `< 20 MB` target even in un-minified debug packaging with 3 ABI `.so` files.
- **Debug ARM64 APK (`app-arm64-v8a-debug.apk`):** `17,100,579` bytes (`16.31 MiB`)
- **Debug ARMv7 APK (`app-armeabi-v7a-debug.apk`):** `16,855,751` bytes (`16.07 MiB`)
- **Debug x86_64 APK (`app-x86_64-debug.apk`):** `17,080,245` bytes (`16.29 MiB`)
- **Rust Cross-Compile Time (`cargo-ndk`, 3 ABIs release):** `49s` total.
- **Rust Endurance Simulation Latency (1,000 batches / 4,872 ticks):** `0.13s` total execution time.

## Architectural Optimizations Implemented
- Zero Electron, Node.js, Python, or AI/ONNX model downloads on Android.
- Lazy foreground service initialization only on explicit user **Start Fast Verify**.
- Optional **Reduced Transparency** mode in VaniGlass to eliminate translucent compositing cost on low-end GPUs.

## Unmeasured Targets (Require Physical Android Device)
- Cold startup time (`< 2s` target), idle RSS RAM (`< 100 MB` target), frame timing (`60 FPS`), and multi-hour battery drain were not measured without a physical Android device or emulator.
