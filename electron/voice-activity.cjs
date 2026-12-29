/**
 * Multi-feature adaptive DSP Voice Activity Detector & Audio Quality Classifier.
 * Uses unaliased windowed DFT at full sampleRate (16 kHz -> Nyquist 8 kHz) with verified frequency bands.
 */
const { validatePcm } = require("./audio-dsp.cjs");

function computeSpectralFeatures(frame, sampleRate = 16000) {
  const N = frame.length;
  const maxBin = Math.floor(N / 2);
  const binHz = sampleRate / N; // 50 Hz for N=320 @ 16kHz
  let geoLogSum = 0;
  let arithSum = 0;
  let lowEnergy = 0;  // 50 - 500 Hz
  let midEnergy = 0;  // 500 - 2500 Hz (speech formants)
  let highEnergy = 0; // 2500 - 8000 Hz (fricatives / noise)
  let measuredBins = 0;

  // Evaluate every 2nd bin across full 0..Nyquist using ALL N samples (Hann-windowed) -> zero aliasing
  for (let k = 1; k < maxBin; k += 2) {
    let re = 0;
    let im = 0;
    const freqStep = (2 * Math.PI * k) / N;
    for (let n = 0; n < N; n++) {
      const win = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (N - 1)));
      const v = frame[n] * win;
      const ang = freqStep * n;
      re += v * Math.cos(ang);
      im -= v * Math.sin(ang);
    }
    const power = re * re + im * im + 1e-12;
    geoLogSum += Math.log(power);
    arithSum += power;
    measuredBins++;

    const freqHz = k * binHz;
    if (freqHz <= 500) lowEnergy += power;
    else if (freqHz <= 2500) midEnergy += power;
    else highEnergy += power;
  }

  const flatness = measuredBins > 0
    ? Math.min(1, Math.exp(geoLogSum / measuredBins) / (arithSum / measuredBins))
    : 1;
  const total = lowEnergy + midEnergy + highEnergy + 1e-12;
  return {
    spectralFlatness: flatness,
    lowRatio: lowEnergy / total,
    midRatio: midEnergy / total,
    highRatio: highEnergy / total,
  };
}

function analyzeVoiceActivity(pcm, sampleRate = 16000) {
  const val = validatePcm(pcm, sampleRate, 1);
  if (!val.valid) {
    return {
      category: "CORRUPTED",
      durationSec: 0,
      rmsDbfs: -90,
      peakDbfs: -90,
      noiseFloorDbfs: -90,
      snrDb: 0,
      speechDurationSec: 0,
      speechRatio: 0,
      sustainedRatio: 0,
      envelopeModulation: 0,
      maxConsecutiveSpeechFrames: 0,
      zcr: 0,
      spectralFlatness: 1,
      lowBandRatio: 0,
      midBandRatio: 0,
      highBandRatio: 0,
      clippingRatio: val.clippingRatio,
      speechProbability: 0,
      reason: val.reason,
    };
  }

  const n = pcm.length;
  const durationSec = Number((n / sampleRate).toFixed(3));
  let sumSq = 0;
  let peak = 0;
  let crossings = 0;

  for (let i = 0; i < n; i++) {
    const v = pcm[i];
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
    if (i > 0 && ((pcm[i - 1] < 0 && v >= 0) || (pcm[i - 1] >= 0 && v < 0))) crossings++;
  }

  const rmsDbfs = Number((20 * Math.log10(Math.sqrt(sumSq / n) + 1e-12)).toFixed(2));
  const peakDbfs = Number((20 * Math.log10(peak + 1e-12)).toFixed(2));
  const zcr = Number((crossings / Math.max(1, n - 1)).toFixed(4));

  const frameLen = Math.floor(0.02 * sampleRate); // 20ms (320 samples at 16kHz)
  const frameCount = Math.floor(n / frameLen);
  const frameDb = new Float32Array(frameCount);
  let sustainedActiveFrames = 0;

  for (let f = 0; f < frameCount; f++) {
    let fSum = 0;
    const off = f * frameLen;
    for (let k = 0; k < frameLen; k++) {
      const v = pcm[off + k];
      fSum += v * v;
    }
    const db = 20 * Math.log10(Math.sqrt(fSum / frameLen) + 1e-12);
    frameDb[f] = db;
    if (db > -40) sustainedActiveFrames++;
  }

  const sorted = Array.from(frameDb).sort((a, b) => a - b);
  const noiseFloorDbfs = Number(sorted[Math.floor(sorted.length * 0.15)].toFixed(2));
  const sigPeakDb = sorted[Math.floor(sorted.length * 0.9)];
  const snrDb = Number(Math.max(0, sigPeakDb - noiseFloorDbfs).toFixed(2));

  // Modulation index: frame-to-frame dB std dev (speech has high modulation from syllables & pauses; steady tones/drones are flat)
  let meanDb = 0;
  for (let f = 0; f < frameCount; f++) meanDb += frameDb[f];
  meanDb /= Math.max(1, frameCount);
  let varDb = 0;
  for (let f = 0; f < frameCount; f++) {
    const d = frameDb[f] - meanDb;
    varDb += d * d;
  }
  const envelopeModulation = Number(Math.sqrt(varDb / Math.max(1, frameCount)).toFixed(2));

  const activeThresh = Math.max(-56, noiseFloorDbfs + 5.5);

  let activeFrames = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  let flatSum = 0;
  let lowSum = 0;
  let midSum = 0;
  let highSum = 0;
  let specSamples = 0;

  const stride = Math.max(1, Math.floor(frameCount / 20));
  for (let f = 0; f < frameCount; f++) {
    if (frameDb[f] > activeThresh) {
      activeFrames++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
      if (f % stride === 0 && specSamples < 20) {
        const spec = computeSpectralFeatures(pcm.subarray(f * frameLen, (f + 1) * frameLen), sampleRate);
        flatSum += spec.spectralFlatness;
        lowSum += spec.lowRatio;
        midSum += spec.midRatio;
        highSum += spec.highRatio;
        specSamples++;
      }
    } else {
      consecutive = 0;
    }
  }

  if (specSamples === 0 && frameCount > 0) {
    const sampleStep = Math.max(1, Math.floor(frameCount / 5));
    for (let f = 0; f < frameCount && specSamples < 5; f += sampleStep) {
      const spec = computeSpectralFeatures(pcm.subarray(f * frameLen, (f + 1) * frameLen), sampleRate);
      flatSum += spec.spectralFlatness;
      lowSum += spec.lowRatio;
      midSum += spec.midRatio;
      highSum += spec.highRatio;
      specSamples++;
    }
  }

  const spectralFlatness = Number((flatSum / Math.max(1, specSamples)).toFixed(4));
  const lowBandRatio = Number((lowSum / Math.max(1, specSamples)).toFixed(4));
  const midBandRatio = Number((midSum / Math.max(1, specSamples)).toFixed(4));
  const highBandRatio = Number((highSum / Math.max(1, specSamples)).toFixed(4));
  const speechRatio = Number((activeFrames / Math.max(1, frameCount)).toFixed(3));
  const sustainedRatio = Number((sustainedActiveFrames / Math.max(1, frameCount)).toFixed(3));
  const speechDurationSec = Number((activeFrames * 0.02).toFixed(2));

  // Detect tonal non-speech music / steady drone: very low spectral flatness + sustained energy + flat amplitude envelope
  const isSustainedTonalMusic =
    durationSec >= 0.8 &&
    spectralFlatness < 0.075 &&
    sustainedRatio >= 0.72 &&
    envelopeModulation < 2.6 &&
    (midBandRatio < 0.35 || lowBandRatio > 0.55);

  let prob = 0;
  if (snrDb >= 6) prob += 0.35;
  else if (snrDb >= 3.5) prob += 0.18;
  if (maxConsecutive >= 6) prob += 0.25;
  if (speechRatio >= 0.08 && speechRatio <= 0.96) prob += 0.2;
  if (!isSustainedTonalMusic && spectralFlatness < 0.34 && midBandRatio > 0.2) prob += 0.2;
  const speechProbability = Number(Math.min(1, prob).toFixed(3));

  let category = "NORMAL_SPEECH";
  if (peakDbfs < -58 && snrDb < 2.5 && maxConsecutive < 3 && speechProbability < 0.15) {
    category = "GENUINE_SILENCE";
  } else if (isSustainedTonalMusic) {
    category = "MUSIC";
  } else if (rmsDbfs < -44 && snrDb >= 4.0 && maxConsecutive >= 4 && spectralFlatness < 0.42) {
    category = "QUIET_SPEECH";
  } else if (spectralFlatness > 0.44 && zcr > 0.24 && snrDb < 5.0 && speechProbability < 0.2) {
    category = "BACKGROUND_NOISE";
  } else if (snrDb < 3.0 && rmsDbfs > -42 && maxConsecutive < 3 && speechProbability < 0.2) {
    category = "BACKGROUND_NOISE";
  } else if (speechProbability < 0.25) {
    category = "UNCERTAIN";
  }

  return {
    category,
    durationSec,
    rmsDbfs,
    peakDbfs,
    noiseFloorDbfs,
    snrDb,
    speechDurationSec,
    speechRatio,
    sustainedRatio,
    envelopeModulation,
    maxConsecutiveSpeechFrames: maxConsecutive,
    zcr,
    spectralFlatness,
    lowBandRatio,
    midBandRatio,
    highBandRatio,
    clippingRatio: val.clippingRatio,
    speechProbability,
    reason: null,
  };
}

module.exports = {
  computeSpectralFeatures,
  analyzeVoiceActivity,
};
