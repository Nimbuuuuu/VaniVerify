# Building VaniVerify Android

## Prerequisites
- JDK 21
- Android SDK Platform 35, Build-Tools 35.0.0, NDK 27.2.12479018
- Rust toolchain with targets: `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`
- `cargo-ndk` (`cargo install cargo-ndk --locked`)
- Gradle 8.10.2

## Build Steps
```bash
# 1. Run Rust unit & 1000-batch endurance tests
cargo test --workspace

# 2. Cross-compile Rust JNI libraries
cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o apps/android/app/src/main/jniLibs build --release -p vani-android-bindings

# 3. Run Android unit tests & build APKs
cd apps/android
gradle testDebugUnitTest assembleDebug
```
APKs are generated under `apps/android/app/build/outputs/apk/debug/`.
