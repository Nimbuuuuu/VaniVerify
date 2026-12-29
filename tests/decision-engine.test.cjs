const test = require("node:test");
const assert = require("node:assert/strict");
const { OUTCOMES, verifyAudioRecord } = require("../electron/verification-engine.cjs");

function makeSpeechLikePcm() {
  const pcm = new Float32Array(32000);
  for (let i = 4000; i < 28000; i++) {
    pcm[i] = 0.12 * Math.sin(2 * Math.PI * 240 * (i / 16000)) + 0.06 * Math.sin(2 * Math.PI * 620 * (i / 16000));
  }
  return pcm;
}

test("decision engine routes MATCH->yes, MISMATCH->no, SILENCE/NOISE/MUSIC->skip, DECODE/ASR/NETWORK/CANCELLED safely", async () => {
  const speech = makeSpeechLikePcm();

  const matchRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.",
    transcribeFn: async () => ({ text: "నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను", provider: "cpu", modelId: "mock" }),
  });
  assert.equal(matchRes.outcome, OUTCOMES.MATCH);
  assert.equal(matchRes.action, "yes");

  // Mismatch marks No (NEVER silent 'other' skip)
  const mismatchRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.",
    transcribeFn: async () => ({ text: "అది పూర్తిగా వేరే వాక్యం", provider: "cpu", modelId: "mock" }),
  });
  assert.equal(mismatchRes.outcome, OUTCOMES.MISMATCH);
  assert.equal(mismatchRes.action, "no");
  assert.equal(mismatchRes.skipReason, null);

  // Missing/repeated word regressions must route to MISMATCH/no
  const missingWord = await verifyAudioRecord({
    pcm: speech,
    expectedText: "అది మంచి పుస్తకం",
    transcribeFn: async () => ({ text: "అది పుస్తకం", provider: "cpu", modelId: "mock" }),
  });
  assert.equal(missingWord.outcome, OUTCOMES.MISMATCH);
  assert.equal(missingWord.action, "no");

  // Inter-pass disagreement -> UNCERTAIN -> unresolved (no confirmation bias)
  let pass = 0;
  const disagreeRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "తెలుగు భాష చాలా మధురమైనది",
    transcribeFn: async () => {
      pass++;
      return pass === 1
        ? { text: "తెలుగు భాష వేరే కవిత", provider: "cpu", modelId: "mock" }
        : { text: "తెలుగు భాష చాలా మధురమైనది", provider: "cpu", modelId: "mock" };
    },
  });
  assert.equal(disagreeRes.outcome, OUTCOMES.UNCERTAIN);
  assert.equal(disagreeRes.action, "unresolved");

  // Empty ASR output on clean speech -> UNCERTAIN + unresolved (never CONFIRMED_NOISE)
  const emptyAsrRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "తెలుగు",
    transcribeFn: async () => ({ text: "", provider: "cpu", modelId: "mock" }),
  });
  assert.equal(emptyAsrRes.outcome, OUTCOMES.UNCERTAIN);
  assert.equal(emptyAsrRes.action, "unresolved");

  // Genuine silence -> CONFIRMED_SILENCE
  const silentRes = await verifyAudioRecord({
    pcm: new Float32Array(16000),
    expectedText: "తెలుగు",
    transcribeFn: async () => {
      throw new Error("Should not invoke ASR on silence");
    },
  });
  assert.equal(silentRes.outcome, OUTCOMES.CONFIRMED_SILENCE);
  assert.equal(silentRes.action, "skip");
  assert.equal(silentRes.skipReason, "silent");

  // Music -> CONFIRMED_MUSIC
  const music = new Float32Array(19200);
  for (let i = 0; i < music.length; i++) music[i] = 0.25 * Math.sin(2 * Math.PI * 330 * (i / 16000));
  const musicRes = await verifyAudioRecord({
    pcm: music,
    expectedText: "తెలుగు",
    transcribeFn: async () => {
      throw new Error("Should not invoke ASR on music");
    },
  });
  assert.equal(musicRes.outcome, OUTCOMES.CONFIRMED_MUSIC);
  assert.equal(musicRes.action, "skip");
  assert.equal(musicRes.skipReason, "music");

  // Corrupted PCM -> DECODE_ERROR
  const corruptRes = await verifyAudioRecord({
    pcm: new Float32Array([Number.NaN, 0, 0]),
    expectedText: "తెలుగు",
  });
  assert.equal(corruptRes.outcome, OUTCOMES.DECODE_ERROR);
  assert.equal(corruptRes.skipReason, null);

  // Timeout -> ASR_ERROR
  const timeoutRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "తెలుగు",
    transcribeFn: async () => {
      throw new Error("INFERENCE_TIMEOUT");
    },
  });
  assert.equal(timeoutRes.outcome, OUTCOMES.ASR_ERROR);
  assert.equal(timeoutRes.skipReason, null);

  // Cancellation -> CANCELLED without modifying record
  const cancelRes = await verifyAudioRecord({
    pcm: speech,
    expectedText: "తెలుగు",
    cancelSignal: { aborted: true },
  });
  assert.equal(cancelRes.outcome, OUTCOMES.CANCELLED);
  assert.equal(cancelRes.action, "cancelled");
});

test("Internal single-pass ASR performs one greedy pass (not the model-free app mode)", async () => {
  let calls = 0;
  const result = await verifyAudioRecord({ pcm: makeSpeechLikePcm(), expectedText: "one two three", verificationMode: "fast-verify", qualityMode: "ACCURACY", transcribeFn: async (_pcm, opts) => { calls++; assert.equal(opts.numBeams, 1); return { text: "one two", provider: "cpu", modelId: "mock" }; } });
  assert.equal(calls, 1); assert.equal(result.action, "no"); assert.equal(result.skipReason, null);
});
