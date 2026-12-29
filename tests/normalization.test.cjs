const test = require("node:test");
const assert = require("node:assert/strict");
const {
  segmentGraphemes,
  normalizeStrict,
  normalizeControlled,
} = require("../electron/telugu-normalizer.cjs");

test("strict normalization preserves Telugu vowel and consonant distinctions", () => {
  const pairs = [
    ["కల", "ఖల"],
    ["గది", "ఘది"],
    ["తల", "థల"],
    ["దయ", "ధయ"],
    ["పలం", "ఫలం"],
    ["బలం", "భలం"],
    ["కల", "కళ"],
    ["సమయం", "శమయం"],
    ["అమ్మ", "ఆమ్మ"],
    ["ఇల్లు", "ఈల్లు"],
    ["ఉంది", "ఊంది"],
    ["ఎలా", "ఏలా"],
    ["ఒకటి", "ఓకటి"],
  ];
  for (const [a, b] of pairs) {
    assert.notEqual(normalizeStrict(a), normalizeStrict(b), `${a} and ${b} must remain distinct`);
  }
});

test("strict normalization handles NFC, whitespace, outer punctuation, and English case", () => {
  const nfd = "తెలుగు".normalize("NFD");
  assert.equal(normalizeStrict(`${nfd}   భాష!  Test.`), "తెలుగు భాష test");
});

test("normalizer preserves decimals, negative numbers, percentages, currencies, and dates", () => {
  assert.equal(normalizeStrict("ఉష్ణోగ్రత -5.2 డిగ్రీలు!"), "ఉష్ణోగ్రత -5.2 డిగ్రీలు");
  assert.notEqual(normalizeControlled("విలువ 3.14 ఉంది"), normalizeControlled("విలువ 3.15 ఉంది"));
  assert.equal(normalizeControlled("విలువ ౩.౧౪ ఉంది"), normalizeControlled("విలువ 3.14 ఉంది"));
  assert.equal(normalizeControlled("౧౦౦ రూపాయలు"), normalizeControlled("100 రూపాయలు"));
  assert.equal(normalizeControlled("తేదీ 12/05/2026."), "తేదీ 12/05/2026");
  assert.equal(normalizeControlled("మార్పు 50%."), "మార్పు 50%");
});

test("Intl.Segmenter groups Telugu conjuncts into graphemes", () => {
  const g = segmentGraphemes("తెలుగు");
  assert.equal(g.length, 3);
});
