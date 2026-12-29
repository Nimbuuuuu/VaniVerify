# Creating Source Adapters

VaniVerify decouples website automation from the audio/text verification engine via `electron/adapters/`.

## Adapter Interface (`electron/adapters/base-adapter.cjs`)
Every adapter implements:
- `id`, `name`, `supportsBrowser`
- `isSupportedSource(target)` — identifies matching URLs or source keys
- `getAuthStatus()` — returns `{ authenticated, ... }`
- `discoverRecords()` — returns array of `{ id, idx, processed, source, audioSrc / audioPath }`
- `verifyIdentity(record)` — re-verifies DOM / file identity immediately before mutating anything
- `acquireAudio(record, maxRetries)` — returns `ArrayBuffer` of audio data
- `applyDecision(record, { action, skipReason })` — executes `"yes"` or `"skip"` and polls for confirmation
- `advanceOrSubmitBatch()` — moves between records/pages and confirms batch submission

## Included Adapters
1. **SwechaAdapter** (`electron/adapters/swecha-adapter.cjs`) — Tested against `https://corpus.swecha.org/tools/audio-proofreading` and `tests/fixtures/mock-swecha.html`.
2. **LocalFilesAdapter** (`electron/adapters/local-files-adapter.cjs`) — Pure offline adapter for local CSV/JSON manifests and audio files.

Register additional adapters in `electron/adapters/adapter-registry.cjs` only after writing mock integration tests under `tests/`.
