# Contributing to VaniVerify

Thank you for helping improve VaniVerify!

## Development Setup

```bash
git clone https://github.com/Nimbuuuuu/VaniVerify.git
cd VaniVerify
npm ci
```

## Quality Checks Before Opening a Pull Request

Run all checks locally and ensure zero errors:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Pull Request Guidelines

- Keep changes focused and well-tested; add regression tests under `tests/` for any bug fixes in normalization, comparison, DSP/VAD, adapters, or decision routing.
- Maintain strict local-first privacy: never add telemetry, hardware fingerprinting, or hidden network requests.
- Preserve existing Telugu script distinctions (aspirated consonants, long vs. short vowels) and never weaken critical-difference safeguards.
- Document new adapters in `docs/ADAPTERS.md` and test them against local mock fixtures (never against production datasets).
