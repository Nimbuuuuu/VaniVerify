# Building VaniVerify from Source

## Prerequisites
- **Node.js:** 20 LTS or newer
- **OS:** Windows 10 / 11 (x64) for Windows NSIS & portable packaging

## Setup & Checks
```bash
git clone https://github.com/Nimbuuuuu/VaniVerify.git
cd VaniVerify
npm ci
npm run typecheck
npm run lint
npm run test
npm run build
```

## Model Installation for Fresh Clones
Large ONNX binaries are not committed directly into Git history. Place the verified INT8 ONNX model files matching `electron/model-manifest.json` under either:
- `./models/whisper-telugu-base/` (for bundling offline into the Standard Windows installer), OR
- `%LOCALAPPDATA%\VaniVerifyData\models\whisper-telugu-base\` (or use the in-app **Models & HW → Install Model** button in Lite builds).

## Packaging Windows Executables
- **Standard Offline Installer + Portable** (requires `./models/whisper-telugu-base`):
  ```bash
  npm run dist:win
  ```
  Outputs: `release\VaniVerify Setup.exe` and `release\VaniVerify.exe`.
- **Lightweight Installer** (downloads model on first run):
  ```bash
  npm run dist:win:lite
  ```
  Output: `release\VaniVerify Lite Setup.exe`.

> **Note on Code Signing:** Release binaries built without an EV/OV Windows Authenticode certificate are unsigned (`NotSigned`). Integrity verification still enforces SHA-512 / SHA-256 release checksums via `latest.yml` and `SHA256SUMS.txt`. To produce signed releases in CI, provide `CSC_LINK` and `CSC_KEY_PASSWORD` as protected GitHub Actions secrets.

## Release gate

Upload the verified `whisper-telugu-base-onnx-int8.zip` to an existing GitHub release and set the repository variable `VANIVERIFY_MODEL_ASSET_TAG` to that tag (or choose it in workflow dispatch). The release workflow downloads and verifies the model before building the full offline installer and portable executable, and includes the ZIP in the release. It fails instead of publishing a broken model-less release. The Lite target remains available locally.
