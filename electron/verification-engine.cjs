/**
 * Centralized Verification Decision Engine & Multi-Pass Telugu Pipeline.
 * Never approves missing/repeated/critical-difference sentences.
 * Never routes uncertain or mismatched speech into silent/noisy/other skips.
 */
const { preprocessPcm } = require("./audio-dsp.cjs");
const { analyzeVoiceActivity } = require("./voice-activity.cjs");
const { compareTeluguMulti } = require("./telugu-comparator.cjs");
const { normalizeStrict } = require("./telugu-normalizer.cjs");
const { transcribePcm16k } = require("./asr-engine.cjs");

const OUTCOMES = {
  MATCH: "MATCH",
  MISMATCH: "MISMATCH",
  UNCERTAIN: "UNCERTAIN",
  CONFIRMED_SILENCE: "CONFIRMED_SILENCE",
  CONFIRMED_NOISE: "CONFIRMED_NOISE",
  CONFIRMED_MUSIC: "CONFIRMED_MUSIC",
  DECODE_ERROR: "DECODE_ERROR",
  ASR_ERROR: "ASR_ERROR",
  NETWORK_ERROR: "NETWORK_ERROR",
  CANCELLED: "CANCELLED",
};

function mapOutcomeToAction(outcome) {
  switch (outcome) {
    case OUTCOMES.MATCH:
      return { action: "yes", skipReason: null };
    case OUTCOMES.MISMATCH:
      return { action: "no", skipReason: null };
    case OUTCOMES.CONFIRMED_SILENCE:
      return { action: "skip", skipReason: "silent" };
    case OUTCOMES.CONFIRMED_NOISE:
      return { action: "skip", skipReason: "noisy" };
    case OUTCOMES.CONFIRMED_MUSIC:
      return { action: "skip", skipReason: "music" };
    case OUTCOMES.UNCERTAIN:
      return { action: "unresolved", skipReason: null };
    case OUTCOMES.CANCELLED:
      return { action: "cancelled", skipReason: null };
    case OUTCOMES.DECODE_ERROR:
    case OUTCOMES.ASR_ERROR:
    case OUTCOMES.NETWORK_ERROR:
    default:
      return { action: "error", skipReason: null };
  }
}

// Strictness bounds for non-critical minor orthographic/ASR inflection tolerance only
const STRICTNESS_LIMITS = {
  lenient: { minGraphemeSim: 0.78, maxWer: 0.34 },
  balanced: { minGraphemeSim: 0.85, maxWer: 0.25 },
  strict: { minGraphemeSim: 0.94, maxWer: 0.1 },
};

function computeMatchScore(cmp) {
  if (!cmp) return 0;
  const wordSim = Math.max(0, 1 - cmp.wordErrorRate);
  const charSim = cmp.graphemeSimilarity ?? Math.max(0, 1 - cmp.charErrorRate);
  // Phonetic similarity only gives small supporting lift when character similarity is already strong;
  // stemSimilarity is informational only and never drives auto-approval.
  const base = wordSim * 0.55 + charSim * 0.45;
  return Number(Math.max(0, Math.min(1, base)).toFixed(4));
}

function isHighConfidenceMatch(cmp, strictness = "balanced") {
  if (!cmp) return false;
  if (cmp.criticalDifferences && cmp.criticalDifferences.length > 0) return false;
  if (cmp.exactMatch || cmp.controlledExactMatch) return true;
  if (cmp.charErrorRate === 0) return true;

  const lim = STRICTNESS_LIMITS[strictness] || STRICTNESS_LIMITS.balanced;
  const charSim = cmp.graphemeSimilarity ?? Math.max(0, 1 - cmp.charErrorRate);
  if (charSim < lim.minGraphemeSim) return false;
  if (cmp.wordErrorRate > lim.maxWer) return false;
  return true;
}

function classifyErrorOutcome(err) {
  const msg = String(err?.message || err || "");
  if (/CANCELLED/i.test(msg)) return OUTCOMES.CANCELLED;
  if (/EXPIRED_URL|ENOTFOUND|ECONNRESET|ETIMEDOUT|HTTP 5\d\d|fetch failed|Audio fetch/i.test(msg)) {
    return OUTCOMES.NETWORK_ERROR;
  }
  return OUTCOMES.ASR_ERROR;
}

async function verifyAudioRecord({
  pcm,
  expectedText,
  modelId = "vasista22/whisper-telugu-base",
  dtype = "q8",
  strictness = "balanced",
  verificationMode = "verify",
  qualityMode = "AUTO",
  bypassVad = false,
  cancelSignal = null,
  onLog = null,
  transcribeFn = transcribePcm16k,
}) {
  const timings = {};
  const tStart = performance.now();

  if (cancelSignal?.aborted) {
    return {
      outcome: OUTCOMES.CANCELLED,
      ...mapOutcomeToAction(OUTCOMES.CANCELLED),
      transcript: "",
      normalizedTranscript: "",
      comparison: null,
      matchScore: 0,
      vad: null,
      passUsed: 0,
      timings: { totalMs: 0 },
      reason: "Verification cancelled before audio preprocessing.",
    };
  }

  const tPrep = performance.now();
  const prep = preprocessPcm(pcm, { sampleRate: 16000, channels: 1 });
  timings.preprocessMs = Math.round(performance.now() - tPrep);

  if (!prep.valid) {
    return {
      outcome: OUTCOMES.DECODE_ERROR,
      ...mapOutcomeToAction(OUTCOMES.DECODE_ERROR),
      transcript: "",
      normalizedTranscript: "",
      comparison: null,
      matchScore: 0,
      vad: { category: "CORRUPTED", reason: prep.validation.reason },
      passUsed: 0,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: prep.validation.reason,
    };
  }

  const tVad = performance.now();
  const vad = analyzeVoiceActivity(prep.original, 16000);
  timings.vadMs = Math.round(performance.now() - tVad);

  if (!bypassVad) {
    if (vad.category === "GENUINE_SILENCE") {
      return {
        outcome: OUTCOMES.CONFIRMED_SILENCE,
        ...mapOutcomeToAction(OUTCOMES.CONFIRMED_SILENCE),
        transcript: "",
        normalizedTranscript: "",
        comparison: null,
        matchScore: 0,
        vad,
        passUsed: 0,
        timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
        reason: `Confirmed genuine silence (peak ${vad.peakDbfs} dBFS, SNR ${vad.snrDb} dB)`,
      };
    }

    if (vad.category === "BACKGROUND_NOISE" && vad.speechProbability < 0.2) {
      return {
        outcome: OUTCOMES.CONFIRMED_NOISE,
        ...mapOutcomeToAction(OUTCOMES.CONFIRMED_NOISE),
        transcript: "",
        normalizedTranscript: "",
        comparison: null,
        matchScore: 0,
        vad,
        passUsed: 0,
        timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
        reason: `Confirmed background noise (flatness ${vad.spectralFlatness}, SNR ${vad.snrDb} dB)`,
      };
    }

    if (vad.category === "MUSIC" && vad.speechProbability < 0.25) {
      return {
        outcome: OUTCOMES.CONFIRMED_MUSIC,
        ...mapOutcomeToAction(OUTCOMES.CONFIRMED_MUSIC),
        transcript: "",
        normalizedTranscript: "",
        comparison: null,
        matchScore: 0,
        vad,
        passUsed: 0,
        timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
        reason: `Confirmed sustained tonal audio/music (flatness ${vad.spectralFlatness}, mod ${vad.envelopeModulation} dB)`,
      };
    }
  }

  // Pass 1: transcribe original unmodified PCM
  let asr1;
  try {
    const tAsr1 = performance.now();
    asr1 = await transcribeFn(prep.original, {
      modelId,
      dtype,
      numBeams: verificationMode === "fast-verify" ? 1 : qualityMode === "ACCURACY" ? 2 : 1,
      audioDurationSec: vad.durationSec,
      cancelSignal,
      onLog,
    });
    timings.asr1Ms = Math.round(performance.now() - tAsr1);
  } catch (err) {
    const out = classifyErrorOutcome(err);
    return {
      outcome: out,
      ...mapOutcomeToAction(out),
      transcript: "",
      normalizedTranscript: "",
      comparison: null,
      matchScore: 0,
      vad,
      passUsed: 1,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: err?.message || "Pass 1 ASR failure",
    };
  }

  if (cancelSignal?.aborted) {
    return {
      outcome: OUTCOMES.CANCELLED,
      ...mapOutcomeToAction(OUTCOMES.CANCELLED),
      transcript: "",
      normalizedTranscript: "",
      comparison: null,
      matchScore: 0,
      vad,
      passUsed: 1,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: "Verification cancelled after Pass 1.",
    };
  }

  const tCmp1 = performance.now();
  const cmp1 = compareTeluguMulti(expectedText, asr1.text);
  timings.compareMs = Math.round(performance.now() - tCmp1);
  const score1 = computeMatchScore(cmp1);

  if (!asr1.truncated && asr1.text && isHighConfidenceMatch(cmp1, strictness)) {
    return {
      outcome: OUTCOMES.MATCH,
      ...mapOutcomeToAction(OUTCOMES.MATCH),
      transcript: asr1.text,
      normalizedTranscript: normalizeStrict(asr1.text),
      comparison: cmp1,
      matchScore: score1,
      vad,
      passUsed: 1,
      provider: asr1.provider,
      modelId: asr1.modelId,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: cmp1.exactMatch
        ? "Pass 1 exact normalized match"
        : `Pass 1 verified (${Math.round(score1 * 100)}% score, WER ${cmp1.wordErrorRate}, CER ${cmp1.charErrorRate}, mode=${strictness})`,
    };
  }

  const shouldSkipPass2 =
    verificationMode === "fast-verify" ||
    qualityMode === "FAST" ||
    (Boolean(asr1.text) && score1 < 0.35 && cmp1.criticalDifferences.length > 0 && vad.category === "NORMAL_SPEECH");

  if (shouldSkipPass2) {
    const out = asr1.truncated || !asr1.text ? OUTCOMES.UNCERTAIN : OUTCOMES.MISMATCH;
    const critDesc = cmp1.criticalDifferences.map((c) => c.type).join(", ");
    return {
      outcome: out,
      ...mapOutcomeToAction(out),
      transcript: asr1.text,
      normalizedTranscript: normalizeStrict(asr1.text),
      comparison: cmp1,
      matchScore: score1,
      vad,
      passUsed: 1,
      provider: asr1.provider,
      modelId: asr1.modelId,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: asr1.truncated ? "Transcript may be truncated; left unresolved" : !asr1.text
        ? `No speech recognized in Pass 1 (VAD: ${vad.category})`
        : critDesc
          ? `Mismatch safeguards triggered (${critDesc}; score ${Math.round(score1 * 100)}%)`
          : `Below ${strictness} threshold (score ${Math.round(score1 * 100)}%, WER ${cmp1.wordErrorRate})`,
    };
  }

  // Pass 2: retry on preprocessed/gain-normalized audio with beam=2
  let asr2;
  try {
    const tAsr2 = performance.now();
    asr2 = await transcribeFn(prep.processed, {
      modelId,
      dtype,
      numBeams: qualityMode === "ACCURACY" ? 3 : 2,
      audioDurationSec: vad.durationSec,
      cancelSignal,
      onLog,
    });
    timings.asr2Ms = Math.round(performance.now() - tAsr2);
  } catch (err) {
    const out = classifyErrorOutcome(err);
    return {
      outcome: out,
      ...mapOutcomeToAction(out),
      transcript: asr1.text,
      normalizedTranscript: normalizeStrict(asr1.text),
      comparison: cmp1,
      matchScore: score1,
      vad,
      passUsed: 2,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: err?.message || "Pass 2 ASR failure",
    };
  }

  const interPass = compareTeluguMulti(asr1.text, asr2.text);
  const cmp2 = compareTeluguMulti(expectedText, asr2.text);
  const score2 = computeMatchScore(cmp2);

  // Empty output across both passes -> only classify noise if VAD independently confirms noise
  if (!asr1.text && !asr2.text) {
    const out = OUTCOMES.UNCERTAIN;
    return {
      outcome: out,
      ...mapOutcomeToAction(out),
      transcript: "",
      normalizedTranscript: "",
      comparison: cmp2,
      matchScore: 0,
      vad,
      passUsed: 2,
      provider: asr2.provider,
      modelId: asr2.modelId,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason:
        out === OUTCOMES.CONFIRMED_NOISE
          ? "VAD confirmed background noise and ASR produced empty transcript"
          : `Empty ASR transcript across both passes (VAD: ${vad.category}) — left unresolved`,
    };
  }

  // If Pass 1 produced text and strongly disagrees with Pass 2, require human review (prevent confirmation bias)
  const passesDisagreeStrongly = Boolean(asr1.truncated || asr2.truncated || !asr1.text || !asr2.text || interPass.wordErrorRate >= 0.45);

  if (passesDisagreeStrongly) {
    return {
      outcome: OUTCOMES.UNCERTAIN,
      ...mapOutcomeToAction(OUTCOMES.UNCERTAIN),
      transcript: asr2.text,
      normalizedTranscript: normalizeStrict(asr2.text),
      comparison: cmp2,
      matchScore: score2,
      interPassWer: interPass.wordErrorRate,
      vad,
      passUsed: 2,
      provider: asr2.provider,
      modelId: asr2.modelId,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: asr1.truncated || asr2.truncated || !asr1.text || !asr2.text ? "Incomplete transcription; left unresolved" : `Pass 1 and Pass 2 transcripts diverged substantially (inter-pass WER ${interPass.wordErrorRate}) — left unresolved`,
    };
  }

  if (asr2.text && isHighConfidenceMatch(cmp2, strictness)) {
    return {
      outcome: OUTCOMES.MATCH,
      ...mapOutcomeToAction(OUTCOMES.MATCH),
      transcript: asr2.text,
      normalizedTranscript: normalizeStrict(asr2.text),
      comparison: cmp2,
      matchScore: score2,
      interPassWer: interPass.wordErrorRate,
      vad,
      passUsed: 2,
      provider: asr2.provider,
      modelId: asr2.modelId,
      timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
      reason: cmp2.exactMatch
        ? "Pass 2 exact normalized match"
        : `Pass 2 verified (${Math.round(score2 * 100)}% score, WER ${cmp2.wordErrorRate}, CER ${cmp2.charErrorRate}, mode=${strictness})`,
    };
  }

  const critDesc = cmp2.criticalDifferences.map((c) => c.type).join(", ");
  return {
    outcome: OUTCOMES.MISMATCH,
    ...mapOutcomeToAction(OUTCOMES.MISMATCH),
    transcript: asr2.text || asr1.text,
    normalizedTranscript: normalizeStrict(asr2.text || asr1.text),
    comparison: cmp2,
    matchScore: score2,
    interPassWer: interPass.wordErrorRate,
    vad,
    passUsed: 2,
    provider: asr2.provider,
    modelId: asr2.modelId,
    timings: { ...timings, totalMs: Math.round(performance.now() - tStart) },
    reason: critDesc
      ? `Mismatch safeguards triggered (${critDesc}; score ${Math.round(score2 * 100)}%)`
      : `Below ${strictness} threshold after 2 passes (score ${Math.round(score2 * 100)}%, WER ${cmp2.wordErrorRate})`,
  };
}

module.exports = {
  OUTCOMES,
  STRICTNESS_LIMITS,
  computeMatchScore,
  mapOutcomeToAction,
  verifyAudioRecord,
  isHighConfidenceMatch,
};
