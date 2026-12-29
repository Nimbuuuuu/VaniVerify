# Changelog

## [3.1.0] - Unreleased

- Removed the review queue and pending-review dashboard card.
- Accuracy Verify routes mismatches and unverifiable speech through No → Skip → Other on Swecha; confirmed non-speech uses its specific reason.
- Fast Verify restores model-free Swecha Yes automation; only Accuracy Verify runs the local speech model. Auto-submit continues to the next batch by default, with an optional batch limit.
- Added replayable first-run onboarding and on-demand local audio previews.
- Added safeguards for retries, incomplete transcripts, and unconfirmed submissions.
- Fast Verify no longer blocks per card on the confirmation timeout; delayed portal responses are reconciled after clicks. Both modes wait for new batches instead of treating stale completed cards as stalled progress.
- Model ZIP recovery works offline with checksum validation; releases require and include the model archive.

## [3.0.0] - 2026-12-29 — Free and Open Source Edition

### Breaking Changes
- Removed all commercial licensing gates, device fingerprinting (`MachineGuid`, volume serials), license key storage, anti-analysis checks, Neon dependencies, and Cloudflare Worker version/licensing dependencies. Existing v2.x users upgrade cleanly into the unlocked workspace with no key required.
- Removed unconditional **Fast Yes** mode and replaced it with **Fast Verify (1-Pass + Safeguards)** so no record is approved without checking audio and critical-difference rules.

### Added
- Multi-website adapter architecture (`electron/adapters/`) separating Swecha DOM logic (`swecha-adapter.cjs`) from the generic verification engine and adding 100% offline **Local Audio Files** mode (`local-files-adapter.cjs`, CSV/JSON manifests + export).
- 8-page React + TypeScript desktop UI (`Dashboard`, `Workspace`, `Review Queue`, `History`, `Models & HW`, `Settings`, `Tutorial`, `About`) with resizable split Swecha browser and live `<canvas>` audio waveforms.
- Privacy & Transparency controls inside **Settings** with documented storage paths, network destinations, and separate clear buttons (confirmation required for clearing website sessions).
- Hardened GitHub Releases streaming auto-updater (`electron/updater.cjs`) with SHA-512 / SHA-256 verification, downgrade protection, cancel/retry, NSIS & portable edition support, and deferred install until idle.
- Model manifest (`electron/model-manifest.json`), hash verification, isolated-process ONNX Execution Provider probing (`electron/hardware-profiler.cjs`), and Lightweight installer target (`npm run dist:win:lite`).

### Fixed
- **Verification Accuracy:** Fixed missing-word approvals (`అది మంచి పుస్తకం` vs `అది పుస్తకం`), missing date-word approvals (`అతను ఈరోజు ఇంటికి వచ్చాడు` vs `అతను ఇంటికి వచ్చాడు`), repeated-word approvals (`అది పుస్తకం` vs `అది అది పుస్తకం`), decimal/negative/currency/date stripping in normalizer, unused `interPass` agreement check, and silent `"other"` fallback skips for mismatches/uncertain clips.
- **Audio DSP & VAD:** Fixed stereo downmixing, non-16kHz resampling, `AudioContext` leak on decode error, unaliased 50 Hz-resolution Hann-windowed spectral DFT in `voice-activity.cjs`, and contradictory music thresholds.
- **Automation Reliability:** Fixed DOM re-query inside Swecha card action confirmation loops, prefetch `null` crash guard, explicit batch submission verification, Pause/Resume/Stop controls, and worker recycling on inference timeout.
