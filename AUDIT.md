# VaniVerify — Complete Code Audit (v2.1.0 -> v3.0.0)

## 1. Environment & Dependency Baseline
- **Runtime:** Electron `35.7.5`, Node.js `v26.13.0` (dev), Vite `6.4.6`, React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS `v4.3.5`
- **ML Inference:** `@huggingface/transformers@3.8.1`, `onnxruntime-node@1.21.0` (`cpu` and `dml` backends listed; CUDA EP not bundled in prebuilt `onnxruntime-node`)
- **Primary Bundled Model:** `vasista22/whisper-telugu-base` (INT8 ONNX, Apache-2.0, ~326 MB on disk)

## 2. Git & Secrets Audit
- Inspected `recovery-v2.1.0` (`6b308a5`..`edba47f`) and `public/main` (`bc54b2e`..`0bec112`).
- **Findings:**
  - `recovery-v2.1.0` contains tracked commercial files (`license_server/worker.js`, `license_server/key-manager.mjs`, `license_server/schema.sql`, `license_server/__pycache__/*.pyc`, `electron/security.cjs`, `wrangler.toml`, `neon.ts`, `Generate-Keys.bat`, `Delete-Keys.bat`) and `@neon/config` / `@neon/env` dependencies.
  - Regex scan across `origin/main` commits and `.pyc` files detected **0** PostgreSQL URIs, `npg_` tokens, GitHub PATs, AWS keys, or PEM private keys; only the public Ed25519 verify key (`electron/security.cjs`) and public Worker URL (`license_server/worker.js`, `electron/updater.cjs`) were present.
  - `public/main` (`https://github.com/Nimbuuuuu/VaniVerify`) contains only `README.md` and scratch test file `vaniverify` cleanly separated from `SweattyGood`.

## 3. Defects & Gaps Identified in v2.1.0
1. **Commercial Gate & Privacy:** Hardware fingerprinting (`MachineGuid`, `vol C:`, CPU hash), `tasklist` anti-analysis scanning, encrypted `license.enc`, periodic checks, and Worker `/version` coupling block open-source use.
2. **Updater (`electron/updater.cjs`):** Buffers ~500 MB installer in RAM via `Buffer.concat`, couples `/version` to commercial Worker, lacks SHA-256/512 and Authenticode verification, lacks release notes / cancel / retry / portable-mode handling, and does not defer install during active verification.
3. **Verification Accuracy (`electron/telugu-normalizer.cjs`, `telugu-comparator.cjs`, `verification-engine.cjs`):**
   - `normalizeStrict` strips `.` and `-`, turning `3.14` -> `3 14` and `-5` -> `5`.
   - `stemSimilarity` + missing multiplicity/content checks allow approvals of missing words (`అది మంచి పుస్తకం` vs `అది పుస్తకం`), missing date words (`అతను ఈరోజు ఇంటికి వచ్చాడు` vs `అతను ఇంటికి వచ్చాడు`), and repeated words (`అది పుస్తకం` vs `అది అది పుస్తకం`).
   - `interPass` is computed and ignored; empty/uncertain results are converted into `skipReason: "other"` or `CONFIRMED_NOISE`; `Fast Yes` unconditionally approves without analyzing audio; hardcoded `55%` messages contradict configured thresholds.
4. **DSP & VAD (`electron/audio-dsp.cjs`, `electron/voice-activity.cjs`, `src/App.tsx`):**
   - `src/App.tsx` reads only channel 0 instead of proper multi-channel mono downmixing, assumes 16 kHz without validation/resampling, and leaks `AudioContext` when `decodeAudioData` throws.
   - `computeSpectralFeatures` downsamples `n += 2` (Nyquist 4 kHz) while iterating `k = 1..64` (100–6400 Hz), causing high-band aliasing back into mid-band and mismatching documented frequency ranges.
   - `MUSIC` rule (`speechRatio > 0.85 && snrDb < 5`) is mathematically contradictory under `activeThresh = noiseFloor + 5.5`.
5. **Model & Hardware Execution (`electron/hardware-profiler.cjs`, `asr-engine.cjs`, `generation_config.json`):**
   - Hardware profiler hardcodes `cpu` without isolated provider probe (`onnxruntime-node@1.21.0` DirectML hangs >25s on `q8` Whisper, verified by isolated child-process probe).
   - `asr-engine.cjs` `Promise.race` timeout leaves timed-out ONNX work inside `queueTail`.
   - `generation_config.json` sets `"use_cache": false`; no chunking for >30s audio, no `FAST`/`BALANCED`/`ACCURACY` behavioral differentiation, and no model manifest/hash installer.
6. **Automation, Adapters & UI (`electron/main.cjs`, `src/App.tsx`, `performance-monitor.cjs`):**
   - Swecha DOM logic is coupled directly inside `main.cjs`; no Local Files mode; no Pause/Resume/Review Queue; `prefetchedNext` can resolve `null` before `Buffer.from`; no Submit confirmation verification.
   - Monolithic `src/App.tsx`, missing `tsconfig.json`, `npm run typecheck`, `npm run lint`, `npm run test`, Playwright Electron UI tests, and outdated extension-based `README.md`.
