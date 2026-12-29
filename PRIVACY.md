# Privacy Policy & Transparency

VaniVerify v3.0.0 is designed around a strict local-first architecture.

## What Stays Strictly on Your Computer

- All audio decoding, stereo-to-mono conversion, DSP normalization, Voice Activity Detection (VAD), and Telugu Whisper speech recognition run locally inside your machine.
- Raw audio recordings are never uploaded to developer servers or external ASR APIs.
- Transcript text is excluded from persistent session history unless you explicitly opt into detailed history in **Settings**.
- Website login sessions stay inside Electron's isolated `persist:swecha` browser partition. VaniVerify never reads, stores, or transmits your password or session cookies.

## What Was Removed in v3.0.0

All v2.x commercial licensing code—including license key validation, hardware fingerprinting (`MachineGuid`, volume serial numbers), encrypted license caches, and external license servers—has been completely removed.

## Documented Network Destinations

1. **`corpus.swecha.org`** — Only used in Swecha Corpus mode to let you sign in cleanly, fetch assigned records/audio, and apply actions you trigger. Disabled in Offline Local Files mode.
2. **`api.github.com` / `github.com/Nimbuuuuu/VaniVerify`** — Used to check for new open-source releases and download checksum-verified updates (can be toggled off in **Settings**).
3. **`huggingface.co`** — Referenced for upstream model metadata; lightweight builds only fetch open-source ONNX weights when requested by the user in **Model Manager**.

## Managing Local Data

Inside **Settings → Privacy & Local Data Transparency**, separate buttons allow you to clear:
- Application logs (`%LOCALAPPDATA%\VaniVerifyData\logs`)
- Temporary audio caches
- Swecha website cookies/session storage (with explicit confirmation prompt)
- Saved preferences & in-memory session history
