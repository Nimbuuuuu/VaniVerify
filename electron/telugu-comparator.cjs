/** Multi-metric Telugu sentence comparator with DP alignment & non-overridable critical safeguards */
const {
  segmentGraphemes,
  normalizeStrict,
  normalizeControlled,
  toSupportingPhoneticKey,
  tokenizeWords,
} = require("./telugu-normalizer.cjs");

const NEGATION_WORDS = new Set([
  "కాదు", "లేదు", "లేరు", "లేవు", "లేడు", "వద్దు", "రాదు",
  "రాను", "వెళ్ళను", "చేయను", "కాను", "లేను", "అవసరంలేదు",
  "లేదా", "కాకపోతే",
  "no", "not", "never", "dont", "cannot", "cant", "wont", "neither", "nor",
]);

const TIME_DATE_WORDS = new Set([
  "ఈరోజు", "ఈనాడు", "నేడు", "రేపు", "నిన్న", "మొన్న", "ఎల్లుండి",
  "ఉదయం", "మధ్యాహ్నం", "సాయంత్రం", "రాత్రి", "గత", "వచ్చే",
  "today", "tomorrow", "yesterday", "tonight", "morning", "evening",
  "జనవరి", "ఫిబ్రవరి", "మార్చి", "ఏప్రిల్", "మే", "జూన్",
  "జులై", "ఆగస్టు", "సెప్టెంబర్", "అక్టోబర్", "నవంబర్", "డిసెంబర్",
  "సోమవారం", "మంగళవారం", "బుధవారం", "గురువారం", "శుక్రవారం", "శనివారం", "ఆదివారం",
]);

function levenshteinItems(left, right) {
  const m = left.length;
  const n = right.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  const ops = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && left[i - 1] === right[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      ops.push({ op: "equal", expected: left[i - 1], detected: right[j - 1] });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ op: "substitute", expected: left[i - 1], detected: right[j - 1] });
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ op: "delete", expected: left[i - 1], detected: null });
      i--;
    } else {
      ops.push({ op: "insert", expected: null, detected: right[j - 1] });
      j--;
    }
  }
  ops.reverse();
  return { distance: dp[m][n], ops };
}

function extractNumbersAndSymbols(text) {
  const norm = normalizeControlled(text);
  // Capture signed decimals, percentages, currencies, and date strings
  return norm.match(/[₹$€]?-?\d+(?:\.\d+)?%?(?:[/-]\d+(?:[/-]\d+)?)?/g) || [];
}

function extractDates(text) {
  return normalizeControlled(text).match(/\b\d{1,4}[/-]\d{1,2}(?:[/-]\d{1,4})?\b/g) || [];
}

function hasNegationSuffix(word) {
  return word.length >= 4 && /(లేదు|కాదు|వద్దు|రాదు)$/.test(word);
}

function detectCriticalDifferences(
  expected,
  detected,
  expWords,
  detWords,
  substitutions,
  missingWords,
  extraWords,
  repeatedWords,
  orderDifferences
) {
  const critical = [];

  // 1. Numerical, decimal, currency, negative, percentage differences
  const expNums = extractNumbersAndSymbols(expected);
  const detNums = extractNumbersAndSymbols(detected);
  if (expNums.join(",") !== detNums.join(",")) {
    critical.push({ type: "NUMBER_MISMATCH", expected: expNums, detected: detNums });
  }

  // 2. Numeric dates & date/time words across substitutions, missingWords, and extraWords
  const expDates = extractDates(expected);
  const detDates = extractDates(detected);
  if (expDates.join(",") !== detDates.join(",")) {
    critical.push({ type: "DATE_TIME_MISMATCH", expected: expDates, detected: detDates });
  }
  for (const sub of substitutions) {
    if (TIME_DATE_WORDS.has(sub.expected) || TIME_DATE_WORDS.has(sub.detected)) {
      critical.push({ type: "DATE_TIME_MISMATCH", expected: sub.expected, detected: sub.detected });
    }
  }
  for (const w of [...missingWords, ...extraWords]) {
    if (TIME_DATE_WORDS.has(w)) {
      critical.push({ type: "DATE_TIME_MISMATCH", word: w });
    }
  }

  // 3. Negation differences across missing, extra, and substituted words
  const allChangedWords = [
    ...missingWords,
    ...extraWords,
    ...substitutions.flatMap((s) => [s.expected, s.detected]),
  ];
  for (const w of allChangedWords) {
    if (NEGATION_WORDS.has(w) || hasNegationSuffix(w)) {
      critical.push({ type: "NEGATION_CHANGE", word: w });
      break;
    }
  }

  // 4. Repeated words not present with same multiplicity in expected
  if (repeatedWords.length > 0) {
    critical.push({ type: "REPEATED_WORD", words: repeatedWords });
  }

  // 5. Missing words (never auto-approve dropped content words like adjectives/nouns/verbs)
  if (missingWords.length > 0) {
    critical.push({ type: "MISSING_WORD", words: missingWords });
  }

  // 6. Extra inserted words that aren't accounted for by simple spacing split
  if (extraWords.length > 0) {
    critical.push({ type: "EXTRA_WORD", words: extraWords });
  }

  // 7. Meaningful word substitution
  for (const sub of substitutions) {
    const gExp = segmentGraphemes(sub.expected);
    const gDet = segmentGraphemes(sub.detected);
    const { distance } = levenshteinItems(gExp, gDet);
    const wordCer = distance / Math.max(1, gExp.length);
    if (wordCer > 0.35 && sub.expected.length >= 2) {
      critical.push({ type: "MEANING_SUBSTITUTION", expected: sub.expected, detected: sub.detected });
    }
  }

  // 8. Word order change
  if (orderDifferences) {
    critical.push({ type: "WORD_ORDER_CHANGE", expectedWords: expWords, detectedWords: detWords });
  }

  // 9. Word-count mismatch
  if (expectedWordsCountDiff(expWords, detWords)) {
    critical.push({
      type: "LENGTH_MISMATCH",
      expectedWords: expWords.length,
      detectedWords: detWords.length,
    });
  }

  return critical;
}

function expectedWordsCountDiff(expWords, detWords) {
  if (!expWords.length) return false;
  return Math.abs(expWords.length - detWords.length) >= Math.max(1, Math.ceil(expWords.length * 0.25));
}

function computeStemSimilarity(expWords, detWords) {
  if (!expWords.length || !detWords.length) return 0;
  // Ordered multiset prefix matching (consumed each detected word at most once)
  const used = new Array(detWords.length).fill(false);
  let hits = 0;
  for (const ew of expWords) {
    const es = segmentGraphemes(ew).slice(0, 3).join("");
    if (!es) continue;
    const idx = detWords.findIndex((dw, i) => !used[i] && segmentGraphemes(dw).slice(0, 3).join("") === es);
    if (idx !== -1) {
      used[idx] = true;
      hits++;
    }
  }
  return Number((hits / Math.max(expWords.length, detWords.length)).toFixed(4));
}

function compareTeluguMulti(expected, transcript) {
  const strictExp = normalizeStrict(expected);
  const strictDet = normalizeStrict(transcript);
  const ctrlExp = normalizeControlled(expected);
  const ctrlDet = normalizeControlled(transcript);

  const strictExactMatch = Boolean(strictExp) && strictExp === strictDet;
  const controlledExactMatch = Boolean(ctrlExp) && ctrlExp === ctrlDet;

  const expWords = tokenizeWords(expected);
  const detWords = tokenizeWords(transcript);
  const wordAlign = levenshteinItems(expWords, detWords);
  const wordErrorRate = expWords.length
    ? Number((wordAlign.distance / expWords.length).toFixed(4))
    : 1;

  const expGraphemes = segmentGraphemes(ctrlExp.replace(/\s+/g, ""));
  const detGraphemes = segmentGraphemes(ctrlDet.replace(/\s+/g, ""));
  const graphemeAlign = levenshteinItems(expGraphemes, detGraphemes);
  const charErrorRate = expGraphemes.length
    ? Number((graphemeAlign.distance / expGraphemes.length).toFixed(4))
    : 1;
  const graphemeSimilarity = Number(Math.max(0, 1 - charErrorRate).toFixed(4));

  const phonExp = segmentGraphemes(toSupportingPhoneticKey(expected));
  const phonDet = segmentGraphemes(toSupportingPhoneticKey(transcript));
  const phonAlign = levenshteinItems(phonExp, phonDet);
  const phoneticSimilarity =
    phonExp.length && phonDet.length
      ? Number(Math.max(0, 1 - phonAlign.distance / Math.max(phonExp.length, phonDet.length)).toFixed(4))
      : 0;

  const stemSimilarity = computeStemSimilarity(expWords, detWords);

  const missingWords = wordAlign.ops.filter((o) => o.op === "delete").map((o) => o.expected);
  const extraWords = wordAlign.ops.filter((o) => o.op === "insert").map((o) => o.detected);
  const substitutions = wordAlign.ops
    .filter((o) => o.op === "substitute")
    .map((o) => ({ expected: o.expected, detected: o.detected }));

  // Detect unexpected repeated words (both adjacent repeats AND multiset frequency excess)
  const expCounts = new Map();
  for (const w of expWords) expCounts.set(w, (expCounts.get(w) || 0) + 1);
  const detCounts = new Map();
  for (const w of detWords) detCounts.set(w, (detCounts.get(w) || 0) + 1);
  const repeatedSet = new Set();
  for (let i = 1; i < detWords.length; i++) {
    if (detWords[i] === detWords[i - 1] && (detCounts.get(detWords[i]) || 0) > (expCounts.get(detWords[i]) || 0)) {
      repeatedSet.add(detWords[i]);
    }
  }
  const repeatedWords = Array.from(repeatedSet);

  const orderDifferences =
    !controlledExactMatch &&
    expWords.length > 1 &&
    expWords.length === detWords.length &&
    [...expWords].sort().join("|") === [...detWords].sort().join("|");

  // If charErrorRate === 0 (e.g. harmless compound word spacing difference like ఈరోజు vs ఈ రోజు), clear word-split false alarms
  const isPureSpacingSplit = Boolean(strictExp && strictDet) && charErrorRate === 0;
  const criticalDifferences = isPureSpacingSplit
    ? []
    : detectCriticalDifferences(
        expected,
        transcript,
        expWords,
        detWords,
        substitutions,
        missingWords,
        extraWords,
        repeatedWords,
        orderDifferences
      );

  return {
    exactMatch: strictExactMatch,
    controlledExactMatch,
    wordErrorRate,
    charErrorRate,
    graphemeDistance: graphemeAlign.distance,
    graphemeSimilarity,
    phoneticSimilarity,
    stemSimilarity,
    missingWords,
    extraWords,
    substitutions,
    repeatedWords,
    orderDifferences,
    lengthDifference: detWords.length - expWords.length,
    criticalDifferences,
    alignment: wordAlign.ops,
  };
}

module.exports = {
  compareTeluguMulti,
  levenshteinItems,
  extractNumbersAndSymbols,
};
