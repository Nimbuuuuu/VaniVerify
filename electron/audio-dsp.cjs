/** Audio PCM validation, stereo downmixing, resampling, waveform extraction & conservative preprocessing */

function downmixToMono(channels) {
  if (!Array.isArray(channels) || channels.length === 0) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return channels[0] instanceof Float32Array ? channels[0] : new Float32Array(channels[0]);
  }
  const len = channels[0]?.length || 0;
  if (len === 0) return new Float32Array(0);
  for (let c = 1; c < channels.length; c++) {
    if (!channels[c] || channels[c].length !== len) {
      throw new Error("CHANNEL_LENGTH_MISMATCH");
    }
  }
  const out = new Float32Array(len);
  const inv = 1 / channels.length;
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let c = 0; c < channels.length; c++) {
      sum += channels[c][i];
    }
    out[i] = sum * inv;
  }
  return out;
}

function resampleTo16k(pcm, sourceRate) {
  if (!pcm || !pcm.length) return new Float32Array(0);
  if (!Number.isFinite(sourceRate) || sourceRate <= 0) {
    throw new Error(`INVALID_SAMPLE_RATE_${sourceRate}`);
  }
  if (sourceRate === 16000) return pcm instanceof Float32Array ? pcm : new Float32Array(pcm);
  const ratio = sourceRate / 16000;
  const outLen = Math.max(1, Math.round(pcm.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = pcm[Math.min(pcm.length - 1, idx)];
    const s1 = pcm[Math.min(pcm.length - 1, idx + 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function validatePcm(pcm, sampleRate = 16000, channels = 1) {
  if (!pcm || typeof pcm.length !== "number" || pcm.length === 0) {
    return { valid: false, reason: "EMPTY_BUFFER", nanCount: 0, infCount: 0, clippingRatio: 0 };
  }
  if (sampleRate !== 16000) {
    return { valid: false, reason: `INVALID_SAMPLE_RATE_${sampleRate}`, nanCount: 0, infCount: 0, clippingRatio: 0 };
  }
  if (channels !== 1) {
    return { valid: false, reason: `INVALID_CHANNELS_${channels}`, nanCount: 0, infCount: 0, clippingRatio: 0 };
  }

  let nanCount = 0;
  let infCount = 0;
  let clipped = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (Number.isNaN(v)) nanCount++;
    else if (!Number.isFinite(v)) infCount++;
    else if (Math.abs(v) >= 0.995) clipped++;
  }

  if (nanCount > 0 || infCount > 0) {
    return {
      valid: false,
      reason: nanCount > 0 ? "CONTAINS_NAN" : "CONTAINS_INFINITY",
      nanCount,
      infCount,
      clippingRatio: Number((clipped / pcm.length).toFixed(4)),
    };
  }

  if (pcm.length < 1600) {
    return {
      valid: false,
      reason: "TRUNCATED_RECORDING",
      nanCount: 0,
      infCount: 0,
      clippingRatio: Number((clipped / pcm.length).toFixed(4)),
    };
  }

  return {
    valid: true,
    reason: null,
    nanCount: 0,
    infCount: 0,
    clippingRatio: Number((clipped / pcm.length).toFixed(4)),
  };
}

function removeDcOffset(pcm) {
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i];
  const mean = sum / pcm.length;
  if (Math.abs(mean) < 1e-4) return pcm;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] - mean;
  return out;
}

function highPassFilter(pcm, cutoffHz = 80, sampleRate = 16000) {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  const out = new Float32Array(pcm.length);
  let prevY = 0;
  let prevX = pcm[0] || 0;
  out[0] = 0;
  for (let i = 1; i < pcm.length; i++) {
    const x = pcm[i];
    prevY = alpha * (prevY + x - prevX);
    out[i] = prevY;
    prevX = x;
  }
  return out;
}

function computeRmsAndPeak(pcm) {
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, pcm.length));
  return {
    rms,
    peak,
    rmsDbfs: 20 * Math.log10(rms + 1e-12),
    peakDbfs: 20 * Math.log10(peak + 1e-12),
  };
}

function computeWaveformEnvelope(pcm, bins = 96) {
  if (!pcm || !pcm.length) return [];
  const step = Math.max(1, Math.floor(pcm.length / bins));
  const envelope = [];
  for (let b = 0; b < bins; b++) {
    const start = b * step;
    if (start >= pcm.length) break;
    const end = Math.min(pcm.length, start + step);
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(pcm[i]);
      if (Number.isFinite(a) && a > maxAbs) maxAbs = a;
    }
    envelope.push(Number(Math.min(1, maxAbs).toFixed(3)));
  }
  return envelope;
}

function trimSilenceBoundaries(pcm, sampleRate = 16000, padMs = 150) {
  const frameLen = Math.floor(0.02 * sampleRate); // 20ms
  const frameCount = Math.floor(pcm.length / frameLen);
  if (frameCount < 5) return pcm;

  const frameRmsDb = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let s = 0;
    const off = f * frameLen;
    for (let k = 0; k < frameLen; k++) {
      const v = pcm[off + k];
      s += v * v;
    }
    frameRmsDb[f] = 20 * Math.log10(Math.sqrt(s / frameLen) + 1e-12);
  }

  const sorted = Array.from(frameRmsDb).sort((a, b) => a - b);
  const floorDb = sorted[Math.floor(sorted.length * 0.15)];
  const activeThresh = Math.min(-34, Math.max(-56, floorDb + 6));

  let firstActive = -1;
  let lastActive = -1;
  for (let f = 0; f < frameCount; f++) {
    if (frameRmsDb[f] > activeThresh) {
      if (firstActive === -1) firstActive = f;
      lastActive = f;
    }
  }
  if (firstActive === -1) return pcm;

  const padFrames = Math.ceil((padMs / 1000) * (sampleRate / frameLen));
  const startSample = Math.max(0, (firstActive - padFrames) * frameLen);
  const endSample = Math.min(pcm.length, (lastActive + 1 + padFrames) * frameLen);
  if (endSample - startSample < 1600) return pcm;
  return pcm.subarray(startSample, endSample);
}

function preprocessPcm(originalPcm, options = {}) {
  const sampleRate = options.sampleRate || 16000;
  const validation = validatePcm(originalPcm, sampleRate, options.channels || 1);
  if (!validation.valid) {
    return { valid: false, validation, original: originalPcm, processed: null, appliedGainDb: 0 };
  }

  const baseStats = computeRmsAndPeak(originalPcm);
  if (baseStats.rmsDbfs >= -26 && baseStats.rmsDbfs <= -12 && baseStats.peak <= 0.98) {
    const trimmed = trimSilenceBoundaries(originalPcm, sampleRate);
    return { valid: true, validation, original: originalPcm, processed: trimmed, appliedGainDb: 0 };
  }

  let work = removeDcOffset(originalPcm);
  if (options.highPass !== false) {
    work = highPassFilter(work, 80, sampleRate);
  }
  work = trimSilenceBoundaries(work, sampleRate);

  const stats = computeRmsAndPeak(work);
  let appliedGainDb = 0;
  if (stats.rmsDbfs < -26 && stats.rmsDbfs > -62) {
    const targetRmsDb = -20;
    const desiredGainDb = Math.min(18, targetRmsDb - stats.rmsDbfs);
    const linearGain = Math.pow(10, desiredGainDb / 20);
    const maxSafeGain = stats.peak > 0 ? 0.95 / stats.peak : 1;
    const finalGain = Math.min(linearGain, maxSafeGain);
    if (finalGain > 1.05) {
      appliedGainDb = Number((20 * Math.log10(finalGain)).toFixed(2));
      const out = new Float32Array(work.length);
      for (let i = 0; i < work.length; i++) {
        const s = work[i] * finalGain;
        out[i] = s > 0.98 ? 0.98 : s < -0.98 ? -0.98 : s;
      }
      work = out;
    }
  }

  return {
    valid: true,
    validation,
    original: originalPcm,
    processed: work,
    appliedGainDb,
  };
}

module.exports = {
  downmixToMono,
  resampleTo16k,
  validatePcm,
  removeDcOffset,
  highPassFilter,
  preprocessPcm,
  computeRmsAndPeak,
  computeWaveformEnvelope,
  trimSilenceBoundaries,
};
