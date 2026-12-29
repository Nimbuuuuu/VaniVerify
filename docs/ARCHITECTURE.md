# VaniVerify Architecture

VaniVerify separates UI rendering, browser DOM automation, hardware probing, and ONNX ML inference cleanly across isolated Electron contexts:

```
Renderer (React 19 + Vite + Tailwind v4)
  ├─ Decodes WebAudio via AudioContext -> multi-channel mono downmix -> 16 kHz resample
  ├─ Sends Float32Array PCM over contextBridge (Uint8Array view)
  └─ Displays Dashboard, Workspace (waveform + diff), Review Queue, History, Models, Settings

Main Process (electron/main.cjs)
  ├─ AdapterRegistry -> SwechaAdapter (WebContentsView) | LocalFilesAdapter (CSV/JSON/files)
  ├─ UpdateManager (electron/updater.cjs) -> GitHub Releases streaming downloader + SHA verification
  ├─ PrivacySettingsStore -> JSON settings, log redaction, isolated session clearing
  └─ Worker Thread (electron/inference-worker.cjs) -> non-blocking DSP + VAD + ASR pipeline
       ├─ audio-dsp.cjs (validation, DC removal, 80 Hz HPF, quiet gain norm, boundary trim)
       ├─ voice-activity.cjs (unaliased Hann-windowed 50 Hz DFT, modulation & spectral flatness)
       ├─ hardware-profiler.cjs (isolated child-process EP probe -> verified CPU / DML fallback)
       ├─ asr-engine.cjs (shared init, bounded queue, >28s chunking, truncation retry)
       ├─ telugu-normalizer.cjs & telugu-comparator.cjs (3-layer norm + DP word alignment + critical diffs)
       └─ verification-engine.cjs (10 explicit outcomes, inter-pass agreement check, review routing)
```
