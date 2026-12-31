# Future iOS & Linux Migration Guide (Shared Rust Core)

Both iOS and Linux reuse `core/rust-engine`, `core/batch-manager`, `core/recovery-engine`, `core/session-manager`, and `core/portal-adapters` directly:

## iOS (`apps/ios/` + `packages/ios-bindings/`)
1. Add UniFFI or C-ABI `staticlib` target in `packages/ios-bindings/` (`aarch64-apple-ios`, `aarch64-apple-ios-sim`).
2. Build SwiftUI UI using `shared/design-system/tokens.json` VaniGlass colors and `WKWebView` with `WKWebsiteDataStore.default()` persistent cookies.
3. Use `BGProcessingTask` / `BGAppRefreshTask` cleanly within Apple's background execution limits (checkpointing before suspension).

## Linux (`apps/linux/`)
1. Link `vani-rust-engine` directly in Rust (`cargo`).
2. Build native GTK4 + libadwaita UI with `webkit2gtk` (`WebKitWebView`) and `libnotify` / `org.freedesktop.Notifications` portal notifications.
