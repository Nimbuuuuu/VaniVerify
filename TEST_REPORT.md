# Test Report — VaniVerify Android & Cross-Platform Core

## 1. Rust Workspace Tests (`cargo test --workspace`)
- **`vani-batch-manager`:** 2/2 passed (state transitions, reused card ID generation scoping)
- **`vani-portal-adapters`:** 1/1 passed (token/query secret redaction)
- **`vani-recovery-engine`:** 3/3 passed (bounded backoff cap, safe post-submit refresh guard, recovery exhaustion)
- **`vani-rust-engine` (`endurance`):** 1/1 passed — **1,000-batch fault-injection endurance simulation**:
  - `confirmed_submissions`: `1000` (0 duplicates)
  - `processed_records`: `2000`
  - `unverified_fast_yes`: `2000`
  - `failed_actions` recovered: `71`
  - `recoveries`: `329`
  - Simulated faults: periodic network drops, auth expirations, delayed UI confirmations, empty batch waits, reused record IDs, and checkpoint serialization/restoration every 100 batches.

## 2. Android Unit Tests (`gradle testDebugUnitTest`)
- Passed (`com.vaniverify.AndroidCoreTest` — semver downgrade protection & default settings validation).

## 3. Existing Windows Suite Regression Check (`npm run test`)
- **47/47 passed** (`0` failures) — existing Windows v3.1.0 functionality remains intact.

## 4. Not Tested / Hardware Limitations
- Physical Android device / emulator UI & background OEM battery-saver execution tests were not run in this environment (no connected ADB device or AVD emulator).
