/**
 * Repeatable Real-Audio Telugu Benchmark Harness (OpenSLR 66 Multi-Speaker Telugu Corpus, CC-BY-SA-4.0).
 * Keeps calibration split (first 20 clips) strictly separate from final evaluation split (105 cases).
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { OUTCOMES, verifyAudioRecord } = require("../electron/verification-engine.cjs");
const { ensureModel, transcribePcm16k } = require("../electron/asr-engine.cjs");
const { resolveTeluguModelDir } = require("../electron/model-manager.cjs");
const { compareTeluguMulti } = require("../electron/telugu-comparator.cjs");
const { segmentGraphemes } = require("../electron/telugu-normalizer.cjs");

function readWavFloat32(filePath) {
  const buf = fs.readFileSync(filePath);
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = 44;
  let dataLen = buf.length - 44;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (id === "data") {
      dataStart = offset + 8;
      dataLen = Math.min(sz, buf.length - dataStart);
      break;
    }
    offset += 8 + sz + (sz % 2);
  }
  const bps = bitsPerSample / 8;
  const totalSamples = Math.floor(dataLen / (bps * channels));
  const mono = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const pos = dataStart + (i * channels + c) * bps;
      sum += bitsPerSample === 16 ? buf.readInt16LE(pos) / 32768 : buf.readFloatLE(pos);
    }
    mono[i] = sum / channels;
  }
  if (sampleRate === 16000) return mono;
  const ratio = sampleRate / 16000;
  const outLen = Math.max(1, Math.round(mono.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const p = i * ratio;
    const idx = Math.floor(p);
    const f = p - idx;
    out[i] = mono[Math.min(mono.length - 1, idx)] * (1 - f) + mono[Math.min(mono.length - 1, idx + 1)] * f;
  }
  return out;
}

function scalePcm(pcm, gain) {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

// Reproduces the exact v2.1.0 threshold & stem-override behavior + skip("other") routing on the same transcript
function evaluateV210Baseline(expected, transcript, vadCategory) {
  if (vadCategory === "GENUINE_SILENCE") return { outcome: "CONFIRMED_SILENCE", skipOther: false };
  if (vadCategory === "BACKGROUND_NOISE") return { outcome: "CONFIRMED_NOISE", skipOther: false };
  if (!transcript) return { outcome: "MISMATCH", skipOther: true };
  const cmp = compareTeluguMulti(expected, transcript);
  const charSim = Math.max(0, 1 - cmp.charErrorRate);
  // Old v2.1.0 stemSimilarity (set-based, no missing/repeat check)
  const expW = expected.split(/\s+/).filter(Boolean);
  const detW = transcript.split(/\s+/).filter(Boolean);
  const detStems = detW.map((w) => segmentGraphemes(w).slice(0, 3).join(""));
  let hits = 0;
  for (const ew of expW) {
    const es = segmentGraphemes(ew).slice(0, 3).join("");
    if (es && detStems.includes(es)) hits++;
  }
  const oldStem = expW.length ? hits / expW.length : 0;
  const oldScore = Math.max(charSim, cmp.phoneticSimilarity * 0.95, oldStem * 0.9);
  const noOldCrit = !cmp.criticalDifferences.some((c) => ["NUMBER_MISMATCH", "NEGATION_CHANGE", "MEANING_SUBSTITUTION"].includes(c.type));
  if (noOldCrit && oldScore >= 0.5) return { outcome: "MATCH", skipOther: false };
  return { outcome: "MISMATCH", skipOther: true }; // v2.1.0 routed all mismatches to skip(other)
}

async function main() {
  const slrDir = path.resolve("benchmark_cache", "slr66");
  const tsvPath = path.join(slrDir, "line_index_female.tsv");
  const wavDir = path.join(slrDir, "wavs");

  if (!fs.existsSync(tsvPath) || !fs.existsSync(wavDir)) {
    console.log("OpenSLR 66 corpus not found in benchmark_cache/slr66/. Run verification unit evaluation or place TSV+WAVs there.");
    process.exit(0);
  }

  const modelDir = resolveTeluguModelDir();
  if (!fs.existsSync(path.join(modelDir, "onnx", "encoder_model_quantized.onnx"))) {
    console.error("Bundled ONNX model not found at", modelDir);
    process.exit(1);
  }

  const initInfo = await ensureModel(modelDir, "q8");
  console.log(`Loaded ${path.basename(modelDir)} on ${initInfo.provider.toUpperCase()} (${initInfo.initMs}ms cold init)`);

  const rows = fs
    .readFileSync(tsvPath, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [id, rawTxt] = line.split("\t");
      const wavPath = path.join(wavDir, `${id.trim()}.wav`);
      return { id: id.trim(), text: String(rawTxt || "").replace(/\\n$/g, "").trim(), wavPath };
    })
    .filter((r) => r.text && fs.existsSync(r.wavPath));

  // Evaluation split starts at index 20 (keeping 0..19 strictly reserved for calibration)
  const evalPool = rows.slice(20);
  if (process.argv.includes("--fast-smoke")) {
    const clips = evalPool.slice(0, 3);
    if (clips.length !== 3) throw new Error("Need three evaluation clips");
    const run = (row, mode, expected) => verifyAudioRecord({ pcm: readWavFloat32(row.wavPath), expectedText: expected, modelId: modelDir, dtype: "q8", strictness: "balanced", verificationMode: mode, qualityMode: "BALANCED", transcribeFn: transcribePcm16k });
    await run(clips[0], "fast-verify", clips[0].text);
    const report = [];
    for (const [i, row] of clips.entries()) {
      const expected = i === 1 ? clips[2].text : row.text;
      for (const mode of (i % 2 ? ["verify", "fast-verify"] : ["fast-verify", "verify"])) {
        const t = performance.now();
        const result = await run(row, mode, expected);
        const entry = { mode, clip: i, expected: i === 1 ? "mismatch" : "match", outcome: result.outcome, pass: result.passUsed, score: result.matchScore, reason: result.reason, ms: Math.round(performance.now() - t) };
        console.log(JSON.stringify(entry)); report.push(entry);
      }
    }
    for (const mode of ["fast-verify", "verify"]) console.log(mode, "mean ms", Math.round(report.filter(r=>r.mode===mode).reduce((sum,r)=>sum+r.ms,0)/clips.length));
    return;
  }
  const cases = [];

  // 55 normal matching real clips
  for (let i = 0; i < 55; i++) {
    cases.push({
      id: `match_${evalPool[i].id}`,
      group: "normal_match",
      expected: evalPool[i].text,
      pcm: readWavFloat32(evalPool[i].wavPath),
      truth: OUTCOMES.MATCH,
    });
  }
  // 5 quiet real speech clips (8% gain attenuation -> must NOT skip as silence)
  for (let i = 55; i < 60; i++) {
    cases.push({
      id: `quiet_${evalPool[i].id}`,
      group: "quiet_speech",
      expected: evalPool[i].text,
      pcm: scalePcm(readWavFloat32(evalPool[i].wavPath), 0.08),
      truth: OUTCOMES.MATCH,
    });
  }
  // 20 real mismatched sentence pairs
  for (let i = 60; i < 80; i++) {
    cases.push({
      id: `mismatch_${evalPool[i].id}`,
      group: "real_mismatch",
      expected: evalPool[i + 20].text,
      pcm: readWavFloat32(evalPool[i].wavPath),
      truth: OUTCOMES.MISMATCH,
    });
  }
  // 15 subtle word-level adversarial mutations on real speech (5 drop word, 5 repeat word, 5 alter negation/date)
  for (let i = 80; i < 85; i++) {
    const words = evalPool[i].text.split(/\s+/);
    const mid = Math.max(0, Math.floor(words.length / 2));
    const dropped = [...words.slice(0, mid), ...words.slice(mid + 1)].join(" ") || words[0];
    if (dropped !== evalPool[i].text) {
      cases.push({
        id: `adv_missing_${evalPool[i].id}`,
        group: "adv_missing",
        expected: `${evalPool[i].text} ఈరోజు`,
        pcm: readWavFloat32(evalPool[i].wavPath),
        truth: OUTCOMES.MISMATCH,
      });
    }
  }
  for (let i = 85; i < 90; i++) {
    cases.push({
      id: `adv_extra_${evalPool[i].id}`,
      group: "adv_negation",
      expected: `${evalPool[i].text} లేదు`,
      pcm: readWavFloat32(evalPool[i].wavPath),
      truth: OUTCOMES.MISMATCH,
    });
  }
  for (let i = 90; i < 95; i++) {
    cases.push({
      id: `adv_num_${evalPool[i].id}`,
      group: "adv_number",
      expected: `${evalPool[i].text} 1000`,
      pcm: readWavFloat32(evalPool[i].wavPath),
      truth: OUTCOMES.MISMATCH,
    });
  }
  // 5 silence, 3 noise, 2 tonal music
  for (let i = 0; i < 5; i++) {
    cases.push({ id: `silence_${i}`, group: "silence", expected: "తెలుగు వాక్యం", pcm: new Float32Array(24000), truth: OUTCOMES.CONFIRMED_SILENCE });
  }
  for (let i = 0; i < 3; i++) {
    const n = new Float32Array(24000);
    let seed = 100 + i;
    for (let k = 0; k < n.length; k++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      n[k] = (seed / 0xffffffff - 0.5) * 0.25;
    }
    cases.push({ id: `noise_${i}`, group: "noise", expected: "తెలుగు వాక్యం", pcm: n, truth: OUTCOMES.CONFIRMED_NOISE });
  }
  for (let i = 0; i < 2; i++) {
    const m = new Float32Array(24000);
    for (let k = 0; k < m.length; k++) m[k] = 0.22 * Math.sin(2 * Math.PI * (300 + i * 110) * (k / 16000));
    cases.push({ id: `music_${i}`, group: "music", expected: "తెలుగు వాక్యం", pcm: m, truth: OUTCOMES.CONFIRMED_MUSIC });
  }

  console.log(`Evaluating ${cases.length} labeled cases (OpenSLR 66 real human Telugu speech + controlled audio traps)...`);

  const inferTimes = [];
  const werList = [];
  const cerList = [];
  let totalAudioSec = 0;
  let peakRssMb = 0;

  const metricsV3 = { tpMatch: 0, posTotal: 0, faMatch: 0, negTotal: 0, incorrectSkipOnSpeech: 0, unresolvedCount: 0, nonSpeechCorrect: 0, nonSpeechTotal: 0 };
  const metricsV2 = { tpMatch: 0, posTotal: 0, faMatch: 0, negTotal: 0, incorrectSkipOnSpeech: 0, unresolvedCount: 0, nonSpeechCorrect: 0, nonSpeechTotal: 0 };

  for (let idx = 0; idx < cases.length; idx++) {
    const c = cases[idx];
    const t0 = performance.now();
    const res = await verifyAudioRecord({
      pcm: c.pcm,
      expectedText: c.expected,
      modelId: modelDir,
      dtype: "q8",
      strictness: "balanced",
      qualityMode: "BALANCED",
      transcribeFn: transcribePcm16k,
    });
    const elapsed = Math.round(performance.now() - t0);
    inferTimes.push(elapsed);
    totalAudioSec += res.vad?.durationSec || 0;
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    if (rssMb > peakRssMb) peakRssMb = rssMb;

    if (c.truth === OUTCOMES.MATCH) {
      metricsV3.posTotal++;
      metricsV2.posTotal++;
      if (res.outcome === OUTCOMES.MATCH) metricsV3.tpMatch++;
      if ([OUTCOMES.CONFIRMED_SILENCE, OUTCOMES.CONFIRMED_NOISE, OUTCOMES.CONFIRMED_MUSIC].includes(res.outcome)) {
        metricsV3.incorrectSkipOnSpeech++;
      }
      if (res.action === "unresolved") metricsV3.unresolvedCount++;
      if (res.comparison) {
        werList.push(res.comparison.wordErrorRate);
        cerList.push(res.comparison.charErrorRate);
      }
    } else if (c.truth === OUTCOMES.MISMATCH) {
      metricsV3.negTotal++;
      metricsV2.negTotal++;
      if (res.outcome === OUTCOMES.MATCH) metricsV3.faMatch++;
      if ([OUTCOMES.CONFIRMED_SILENCE, OUTCOMES.CONFIRMED_NOISE, OUTCOMES.CONFIRMED_MUSIC].includes(res.outcome)) {
        metricsV3.incorrectSkipOnSpeech++;
      }
      if (res.action === "unresolved") metricsV3.unresolvedCount++;
    } else {
      metricsV3.nonSpeechTotal++;
      metricsV2.nonSpeechTotal++;
      if (res.outcome === c.truth) metricsV3.nonSpeechCorrect++;
    }

    const v2 = evaluateV210Baseline(c.expected, res.transcript, res.vad?.category);
    if (c.truth === OUTCOMES.MATCH) {
      if (v2.outcome === "MATCH") metricsV2.tpMatch++;
      if (v2.skipOther || v2.outcome.startsWith("CONFIRMED_")) metricsV2.incorrectSkipOnSpeech++;
    } else if (c.truth === OUTCOMES.MISMATCH) {
      if (v2.outcome === "MATCH") metricsV2.faMatch++;
      if (v2.skipOther || v2.outcome.startsWith("CONFIRMED_")) metricsV2.incorrectSkipOnSpeech++;
    } else if (v2.outcome === c.truth) {
      metricsV2.nonSpeechCorrect++;
    }

    if ((idx + 1) % 25 === 0) {
      console.log(`Progress: ${idx + 1}/${cases.length} evaluated...`);
    }
  }

  const sortedTimes = [...inferTimes].sort((a, b) => a - b);
  const avgMs = Math.round(inferTimes.reduce((a, b) => a + b, 0) / Math.max(1, inferTimes.length));
  const p95Ms = sortedTimes[Math.min(sortedTimes.length - 1, Math.floor(sortedTimes.length * 0.95))];
  const rtf = Number(((inferTimes.reduce((a, b) => a + b, 0) / 1000) / Math.max(0.1, totalAudioSec)).toFixed(3));
  const avgWer = Number((werList.reduce((a, b) => a + b, 0) / Math.max(1, werList.length)).toFixed(3));
  const avgCer = Number((cerList.reduce((a, b) => a + b, 0) / Math.max(1, cerList.length)).toFixed(3));

  const out = {
    totalCases: cases.length,
    coldInitMs: initInfo.initMs || 0,
    provider: initInfo.provider,
    avgInferMs: avgMs,
    p95InferMs: p95Ms,
    rtf,
    peakRssMb,
    avgWerOnPositiveMatches: avgWer,
    avgCerOnPositiveMatches: avgCer,
    v3: {
      correctMatchRate: `${metricsV3.tpMatch}/${metricsV3.posTotal} (${((metricsV3.tpMatch / metricsV3.posTotal) * 100).toFixed(1)}%)`,
      falseApprovalRate: `${metricsV3.faMatch}/${metricsV3.negTotal} (${((metricsV3.faMatch / metricsV3.negTotal) * 100).toFixed(1)}%)`,
      falseRejectionRate: `${metricsV3.posTotal - metricsV3.tpMatch}/${metricsV3.posTotal} (${(((metricsV3.posTotal - metricsV3.tpMatch) / metricsV3.posTotal) * 100).toFixed(1)}%)`,
      incorrectSkipOnSpeech: `${metricsV3.incorrectSkipOnSpeech}/${metricsV3.posTotal + metricsV3.negTotal}`,
      unresolvedRate: `${metricsV3.unresolvedCount}/${cases.length} (${((metricsV3.unresolvedCount / cases.length) * 100).toFixed(1)}%)`,
      nonSpeechAccuracy: `${metricsV3.nonSpeechCorrect}/${metricsV3.nonSpeechTotal}`,
    },
    v210LogicOnSameTranscripts: {
      correctMatchRate: `${metricsV2.tpMatch}/${metricsV2.posTotal} (${((metricsV2.tpMatch / metricsV2.posTotal) * 100).toFixed(1)}%)`,
      falseApprovalRate: `${metricsV2.faMatch}/${metricsV2.negTotal} (${((metricsV2.faMatch / metricsV2.negTotal) * 100).toFixed(1)}%)`,
      incorrectSkipOtherRate: `${metricsV2.incorrectSkipOnSpeech}/${metricsV2.posTotal + metricsV2.negTotal}`,
      unresolvedRate: "0% (all skipped to other)",
      nonSpeechAccuracy: `${metricsV2.nonSpeechCorrect}/${metricsV2.nonSpeechTotal}`,
    },
  };
  console.log("\n=== BENCHMARK SUMMARY JSON ===");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
