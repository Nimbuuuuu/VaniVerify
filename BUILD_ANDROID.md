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

## Permanent signed release (Windows)

Run `pwsh -File scripts/build-android-release.ps1` from the repository root.

The script loads the existing app signing key from the ignored `android-signing/` directory. The stored password is protected by Windows DPAPI and can only be decrypted by the Windows profile that created it. Back up the PKCS#12 signing key and its password using a secure offline backup or password manager before distributing the first production release. Never commit, upload, or share the private key or password. A lost key prevents direct updates using the same signing identity.

For another trusted build machine or CI, securely provide `VANI_ANDROID_KEYSTORE`, `VANI_ANDROID_STORE_PASSWORD`, `VANI_ANDROID_KEY_ALIAS`, and `VANI_ANDROID_KEY_PASSWORD` through environment variables. Use the original key, not a new one. Release signing is required for `assembleRelease` and `bundleRelease`.

The release script runs tests, compiles the Rust libraries, builds optimized signed APKs for each architecture plus the universal APK, builds the signed AAB, verifies signatures, and produces checksums in `android-dist/`.

Publish Android releases using tags such as `android-v3.1.1`. Keep the Windows release marked as the repository's latest release. Android checks only stable `android-vX.Y.Z` tags containing the universal `VaniVerify-Android.apk` asset.

Existing debug-signed installations must be uninstalled before installing the new production-signed APK; uninstalling clears app-local data. Future APKs signed with the same permanent key and increasing version codes can update in place. For Play Console distribution, preserve the same app-signing identity and follow Play App Signing requirements before publishing.
