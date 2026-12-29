const test = require("node:test");
const assert = require("node:assert/strict");
const { compareTeluguMulti } = require("../electron/telugu-comparator.cjs");
const { isHighConfidenceMatch } = require("../electron/verification-engine.cjs");

test("exact match with punctuation and whitespace", () => {
  const r = compareTeluguMulti("నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.", "నేను  ఈరోజు పాఠశాలకు వెళ్తున్నాను");
  assert.equal(r.exactMatch, true);
  assert.equal(r.wordErrorRate, 0);
  assert.equal(r.criticalDifferences.length, 0);
  assert.equal(isHighConfidenceMatch(r, "balanced"), true);
});

test("CRITICAL REGRESSION: missing word 'అది మంచి పుస్తకం' vs 'అది పుస్తకం' MUST NOT approve", () => {
  const r = compareTeluguMulti("అది మంచి పుస్తకం", "అది పుస్తకం");
  assert.deepEqual(r.missingWords, ["మంచి"]);
  assert.ok(r.criticalDifferences.some((c) => c.type === "MISSING_WORD"));
  assert.equal(isHighConfidenceMatch(r, "lenient"), false);
  assert.equal(isHighConfidenceMatch(r, "balanced"), false);
  assert.equal(isHighConfidenceMatch(r, "strict"), false);
});

test("CRITICAL REGRESSION: missing date word 'అతను ఈరోజు ఇంటికి వచ్చాడు' vs 'అతను ఇంటికి వచ్చాడు' MUST NOT approve", () => {
  const r = compareTeluguMulti("అతను ఈరోజు ఇంటికి వచ్చాడు", "అతను ఇంటికి వచ్చాడు");
  assert.deepEqual(r.missingWords, ["ఈరోజు"]);
  assert.ok(r.criticalDifferences.some((c) => c.type === "DATE_TIME_MISMATCH"));
  assert.equal(isHighConfidenceMatch(r, "lenient"), false);
  assert.equal(isHighConfidenceMatch(r, "balanced"), false);
});

test("CRITICAL REGRESSION: repeated word 'అది పుస్తకం' vs 'అది అది పుస్తకం' MUST NOT approve", () => {
  const r = compareTeluguMulti("అది పుస్తకం", "అది అది పుస్తకం");
  assert.deepEqual(r.repeatedWords, ["అది"]);
  assert.ok(r.criticalDifferences.some((c) => c.type === "REPEATED_WORD"));
  assert.equal(isHighConfidenceMatch(r, "lenient"), false);
  assert.equal(isHighConfidenceMatch(r, "balanced"), false);
});

test("detects date/time substitution, numeric dates, decimals, negatives, negation, and word order", () => {
  const dateSub = compareTeluguMulti("నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.", "నేను రేపు పాఠశాలకు వెళ్తున్నాను.");
  assert.ok(dateSub.criticalDifferences.some((c) => c.type === "DATE_TIME_MISMATCH"));
  assert.equal(isHighConfidenceMatch(dateSub, "lenient"), false);

  const decSub = compareTeluguMulti("ధర 3.14 ఉంది", "ధర 3.15 ఉంది");
  assert.ok(decSub.criticalDifferences.some((c) => c.type === "NUMBER_MISMATCH"));
  assert.equal(isHighConfidenceMatch(decSub, "lenient"), false);

  const negSub = compareTeluguMulti("నేను వస్తాను.", "నేను రాను.");
  assert.ok(negSub.criticalDifferences.some((c) => c.type === "NEGATION_CHANGE"));
  assert.equal(isHighConfidenceMatch(negSub, "lenient"), false);

  const numSub = compareTeluguMulti("అతనికి 100 రూపాయలు ఇచ్చాను.", "అతనికి 1000 రూపాయలు ఇచ్చాను.");
  assert.ok(numSub.criticalDifferences.some((c) => c.type === "NUMBER_MISMATCH"));

  const reordered = compareTeluguMulti("రాము బడికి వెళ్ళాడు", "బడికి రాము వెళ్ళాడు");
  assert.equal(reordered.orderDifferences, true);
  assert.equal(isHighConfidenceMatch(reordered, "balanced"), false);
});

test("supports English and Telugu mixed speech and similar-sounding distinction rejection", () => {
  const mixed = compareTeluguMulti("ఈరోజు Meeting ఉంది.", "ఈరోజు meeting ఉంది");
  assert.equal(mixed.exactMatch, true);
  assert.equal(isHighConfidenceMatch(mixed), true);

  const phonDiff = compareTeluguMulti("ఇది ఫలం", "ఇది బలం");
  assert.equal(isHighConfidenceMatch(phonDiff, "balanced"), false);
});
