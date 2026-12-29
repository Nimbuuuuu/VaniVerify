const test = require("node:test");
const assert = require("node:assert/strict");
const {
  downmixToMono,
  resampleTo16k,
  validatePcm,
  preprocessPcm,
  computeWaveformEnvelope,
} = require("../electron/audio-dsp.cjs");
const { computeSpectralFeatures, analyzeVoiceActivity } = require("../electron/voice-activity.cjs");

test("validatePcm rejects empty, NaN, Infinity, bad sample rate, and truncated buffers", () => {
  assert.equal(validatePcm(new Float32Array(0)).reason, "EMPTY_BUFFER");
  const nanBuf = new Float32Array(3200);
  nanBuf[10] = Number.NaN;
  assert.equal(validatePcm(nanBuf).reason, "CONTAINS_NAN");
  const infBuf = new Float32Array(3200);
  infBuf[10] = Infinity;
  assert.equal(validatePcm(infBuf).reason, "CONTAINS_INFINITY");
  assert.equal(validatePcm(new Float32Array(3200), 44100, 1).reason, "INVALID_SAMPLE_RATE_44100");
  assert.equal(validatePcm(new Float32Array(3200), 16000, 2).reason, "INVALID_CHANNELS_2");
  assert.equal(validatePcm(new Float32Array(800), 16000, 1).reason, "TRUNCATED_RECORDING");
});

test("downmixToMono averages stereo channels and resampleTo16k converts sample rates", () => {
  const left = new Float32Array([0.6, -0.4, 0.2, 0.0]);
  const right = new Float32Array([0.2, 0.4, 0.6, -0.8]);
  const mono = downmixToMono([left, right]);
  assert.ok(Math.abs(mono[0] - 0.4) < 1e-5);
  assert.ok(Math.abs(mono[1] - 0.0) < 1e-5);
  assert.ok(Math.abs(mono[2] - 0.4) < 1e-5);
  assert.ok(Math.abs(mono[3] - -0.4) < 1e-5);

  const at32k = new Float32Array(32000);
  for (let i = 0; i < at32k.length; i++) at32k[i] = Math.sin(2 * Math.PI * 300 * (i / 32000));
  const down16k = resampleTo16k(at32k, 32000);
  assert.equal(down16k.length, 16000);
});

test("spectral frequency bins accurately classify low, mid, and high frequency bands without aliasing", () => {
  const frameLen = 320;
  const makeTone = (hz) => {
    const f = new Float32Array(frameLen);
    for (let n = 0; n < frameLen; n++) f[n] = 0.5 * Math.sin(2 * Math.PI * hz * (n / 16000));
    return f;
  };
  const low = computeSpectralFeatures(makeTone(300), 16000);
  assert.ok(low.lowRatio > 0.7, `300Hz lowRatio should dominate, got ${low.lowRatio}`);

  const mid = computeSpectralFeatures(makeTone(1200), 16000);
  assert.ok(mid.midRatio > 0.7, `1200Hz midRatio should dominate, got ${mid.midRatio}`);

  const high = computeSpectralFeatures(makeTone(4500), 16000);
  assert.ok(high.highRatio > 0.7, `4500Hz highRatio should dominate without aliasing, got ${high.highRatio}`);
});

test("VAD distinguishes silence, quiet speech, broadband noise, and sustained tonal music", () => {
  assert.equal(analyzeVoiceActivity(new Float32Array(16000)).category, "GENUINE_SILENCE");

  // Quiet modulated speech (~ -50 dBFS with pauses + formant bursts)
  const quiet = new Float32Array(32000);
  for (let i = 8000; i < 20000; i++) {
    quiet[i] = 0.008 * Math.sin(2 * Math.PI * 220 * (i / 16000)) + 0.004 * Math.sin(2 * Math.PI * 660 * (i / 16000));
  }
  const qVad = analyzeVoiceActivity(quiet);
  assert.notEqual(qVad.category, "GENUINE_SILENCE");
  assert.ok(qVad.snrDb >= 5);

  // Broadband white noise
  const noise = new Float32Array(16000);
  let seed = 12345;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = (seed / 0xffffffff - 0.5) * 0.2;
  }
  assert.equal(analyzeVoiceActivity(noise).category, "BACKGROUND_NOISE");

  // Sustained pure harmonic music drone (1.2s at 330Hz continuous)
  const music = new Float32Array(19200);
  for (let i = 0; i < music.length; i++) {
    music[i] = 0.25 * Math.sin(2 * Math.PI * 330 * (i / 16000));
  }
  assert.equal(analyzeVoiceActivity(music).category, "MUSIC");
});

test("preprocessPcm preserves original PCM, boosts quiet speech, and computes waveform envelope", () => {
  const quiet = new Float32Array(16000);
  for (let i = 2000; i < 14000; i++) {
    quiet[i] = 0.01 * Math.sin(2 * Math.PI * 300 * (i / 16000));
  }
  const res = preprocessPcm(quiet);
  assert.equal(res.valid, true);
  assert.strictEqual(res.original, quiet);
  assert.ok(res.appliedGainDb > 0);
  const env = computeWaveformEnvelope(quiet, 32);
  assert.equal(env.length, 32);
  assert.ok(Math.max(...env) > 0);
});
