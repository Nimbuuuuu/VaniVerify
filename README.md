# VaniVerify v3.0.0 — Free & Open Source Edition

**Local-First Telugu Audio Verification & Proofreading Desktop App**

VaniVerify is a free, MIT-licensed Windows desktop application that verifies Telugu audio recordings locally on your machine using an offline Telugu-tuned ONNX Whisper speech recognition engine, multi-feature DSP Voice Activity Detection, and critical-difference linguistic safeguards.

- **Zero license keys, zero accounts, zero telemetry.**
- **Runs completely offline** in Local Audio Files mode, or alongside your official login in Swecha Corpus mode.
- **Zero Python dependencies required at runtime.**

![VaniVerify Dashboard](docs/screenshots/dashboard-1120x740.png)

---

## Key Features

- **100% Local AI & DSP Pipeline:** Stereo-to-mono downmixing, conservative gain normalization, Hann-windowed spectral Voice Activity Detection (detects genuine silence, background noise, and music), and two-pass `vasista22/whisper-telugu-base` INT8 ONNX transcription.
- **Telugu Linguistic Safeguards:** Preserves aspirated consonants and vowel lengths (`క/ఖ`, `త/థ`, `అ/ఆ`), preserves decimals/dates/negatives/currencies (`3.14`, `-5.2`, `12/05/2026`), and blocks false approvals on missing words, repeated words, date changes, negation flips, and numeric mismatches.
- **Adapter Architecture:** Built-in **Swecha Corpus** browser adapter (`persist:swecha` session partition) plus 100% offline **Local Audio Files** mode (CSV/JSON manifests + CSV/JSON result export).
- **Review Queue & Verification Workspace:** Real audio playback, real PCM `<canvas>` waveforms, highlighted word alignment diffs (`−missing`, `+extra`, `substitutions`), WER/CER metrics, and human approval/skip controls.
- **Privacy & Transparency:** Explicit controls in **Settings** to clear app logs, temporary audio, website sessions (confirmation required), and saved preferences, with documented network destinations.
- **GitHub Releases Auto-Updater:** Streaming updater connected directly to `Nimbuuuuu/VaniVerify` GitHub Releases with SHA-512/SHA-256 verification and deferred install during active runs.

![VaniVerify Workspace](docs/screenshots/page-workspace.png)

---

## Installation (Windows 64-bit)

1. Download from the **[Releases](https://github.com/Nimbuuuuu/VaniVerify/releases)** page:
   - **Standard Installer (`VaniVerify Setup.exe`)** — includes the offline Telugu Whisper ONNX model (~500 MB installer, works immediately without downloading models).
   - **Lightweight Installer (`VaniVerify Lite Setup.exe`)** — compact installer; install the verified model inside **Models & HW → Install Model** on first launch.
   - **Portable Edition (`VaniVerify.exe`)** — run directly without installation.
2. Open **VaniVerify** — launches directly into the workspace with no registration or key required.

---

## Quick Start

### Swecha Corpus Mode
1. Click **Show Browser** and sign in directly on `corpus.swecha.org`.
2. Choose **Two-Pass Verify** (or **Fast Verify** with single-pass ASR + safeguards), your Hardware Profile (`AUTO` / `FAST` / `BALANCED` / `ACCURACY`), and strictness (`Lenient` / `Balanced` / `Strict`).
3. Click **Start**. Confirmed matches are marked automatically; mismatches or uncertain clips pause/queue in **Review Queue** instead of silently skipping.

### Offline Local Files Mode
1. Switch Source to **Source: Local Audio**.
2. Click **CSV/JSON** to load expected transcripts alongside `.wav`/`.mp3`/`.ogg`/`.flac` files.
3. Click **Start**, review waveforms and aligned diffs in **Workspace**, and export results in **History**.

---

## System Requirements

- **OS:** Windows 10 / Windows 11 (64-bit)
- **RAM:** 4 GB minimum (8 GB recommended)
- **Disk Space:** ~1 GB free space (when offline model is installed)
- **GPU:** Optional. VaniVerify verifies execution providers in an isolated subprocess and safely falls back to verified CPU execution if DirectML/GPU ops fail warmup.

---

## Development Setup & Testing

```bash
git clone https://github.com/Nimbuuuuu/VaniVerify.git
cd VaniVerify
npm ci
npm run typecheck
npm run lint
npm run test
npm run build
```

See [docs/BUILD.md](docs/BUILD.md) for packaging Standard, Lite, and Portable Windows builds, [docs/MODELS.md](docs/MODELS.md) for ONNX model integrity verification, and [BENCHMARK.md](BENCHMARK.md) for full 105-case OpenSLR 66 real-audio evaluation measurements.

---

## Known Limitations & Privacy

- DirectML (`onnxruntime-node@1.21.0`) currently times out on INT8 quantized Whisper ops on tested GPUs, so VaniVerify runs verified CPU inference by default (`0.815x` real-time factor on i7-14650HX).
- Release executables built without a paid Windows Authenticode certificate are unsigned; integrity relies on SHA-512 / SHA-256 verification against release checksums.
- Read [PRIVACY.md](PRIVACY.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for complete privacy and licensing details.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Licensed under the [MIT License](LICENSE).
