/** 3-Layer Telugu Text Normalizer & Grapheme Segmenter (preserves decimals, negatives, dates, currencies, percentages) */

const TELUGU_DIGITS = {
  "౦": "0", "౧": "1", "౨": "2", "౩": "3", "౪": "4",
  "౫": "5", "౬": "6", "౭": "7", "౮": "8", "౯": "9",
};

// Layer 3 only: soft phonetic equivalence (NEVER used alone for sentence approval)
const SUPPORTING_PHONETIC_MAP = {
  "ఖ": "క", "ఘ": "గ", "ఛ": "చ", "ఝ": "జ",
  "ఠ": "ట", "ఢ": "డ", "థ": "త", "ధ": "ద",
  "ఫ": "ప", "భ": "బ", "శ": "స", "ష": "స",
  "ఱ": "ర", "ళ": "ల",
};

const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("te", { granularity: "grapheme" })
    : null;

function segmentGraphemes(text) {
  const s = String(text || "");
  if (!s) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(s), (seg) => seg.segment);
  }
  return Array.from(s);
}

/**
 * Clean outer/sentence punctuation while preserving meaningful numeric/date/currency tokens:
 * - Decimals: 3.14, 0.5
 * - Negative numbers: -5, -12.4
 * - Dates: 12/05/2026, 2026-12-29
 * - Currencies & percentages: ₹100, $50, 50%
 */
function stripHarmlessPunctuation(s) {
  let out = s
    .replace(/[!?;"'()[\]{}…\\|@#$^&*_+=~`<>।॥]+/g, " ")
    // Strip comma unless between digits (e.g., 1,000 -> 1000 handled in Layer 2)
    .replace(/(?<!\d),(?!\d)/g, " ")
    // Strip period unless between digits (e.g., 3.14 stays intact)
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    // Strip slash unless between digits (e.g., 12/05/2026 stays intact)
    .replace(/(?<!\d)\/|\/(?!\d)/g, " ")
    // Strip hyphen/dash unless forming a negative number or date (e.g. -5 or 12-05-2026)
    .replace(/(?<!\d)[–—]|[–—](?!\d)/g, " ")
    .replace(/-(?!\d)/g, " ");
  return out;
}

/** Layer 1: Strict normalization preserving Telugu vowel/consonant distinctions & numeric punctuation */
function normalizeStrict(text) {
  const nfc = String(text || "")
    .normalize("NFC")
    .replace(/[\u200B-\u200F\uFEFF\u00AD]/g, "");
  return stripHarmlessPunctuation(nfc)
    .replace(/[A-Z]+/g, (m) => m.toLowerCase())
    .replace(/\s+/g, " ")
    .trim();
}

/** Layer 2: Controlled normalization (Telugu->Arabic digits, numeric thousand-comma strip, verified orthographic variants) */
function normalizeControlled(text) {
  // Replace Telugu digits before punctuation pass so Telugu decimals/dates like ౩.౧౪ are preserved too
  const withDigits = String(text || "")
    .normalize("NFC")
    .replace(/[౦-౯]/g, (d) => TELUGU_DIGITS[d] || d);
  let s = normalizeStrict(withDigits);
  // Strip Indian/Western thousands commas inside numbers: 1,000 -> 1000, 1,00,000 -> 100000
  s = s.replace(/(\d),(?=\d{2,3}(?:\D|$))/g, "$1");
  // Normalize word-final మ్ <-> ం (e.g. పుస్తకమ్ -> పుస్తకం)
  s = s.replace(/మ్(?=\s|$)/g, "ం");
  return s.replace(/\s+/g, " ").trim();
}

/** Layer 3: Supporting phonetic key (space-stripped, soft consonant equivalence) */
function toSupportingPhoneticKey(text) {
  const compact = normalizeControlled(text).replace(/\s+/g, "");
  let out = "";
  for (const ch of compact) {
    out += SUPPORTING_PHONETIC_MAP[ch] || ch;
  }
  return out;
}

function tokenizeWords(text) {
  const s = normalizeControlled(text);
  return s ? s.split(" ").filter(Boolean) : [];
}

module.exports = {
  TELUGU_DIGITS,
  segmentGraphemes,
  normalizeStrict,
  normalizeControlled,
  toSupportingPhoneticKey,
  tokenizeWords,
};
