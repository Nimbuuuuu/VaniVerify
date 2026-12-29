/** Local-Files Verification Adapter (100% offline: WAV/MP3/OGG/FLAC + CSV/JSON manifest). */
const fs = require("fs");
const path = require("path");
const { BaseSourceAdapter } = require("./base-adapter.cjs");

function parseCsvLine(line) {
  const cols = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"' && inQuotes) {
      cur += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseManifestFile(manifestPath) {
  const resolved = path.resolve(manifestPath);
  const baseDir = path.dirname(resolved);
  const raw = fs.readFileSync(resolved, "utf8");
  const records = [];

  if (/\.json$/i.test(resolved)) {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed)
      ? parsed
      : Object.entries(parsed).map(([audio, text]) => ({ audio, text }));
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const rel = it.audio || it.file || it.path || it.audioPath;
      const expected = it.text || it.expected || it.transcript || it.sentence || "";
      if (!rel) continue;
      const abs = path.isAbsolute(rel) ? path.resolve(rel) : path.resolve(baseDir, rel);
      records.push({
        id: `local-${i + 1}-${path.basename(abs)}`,
        idx: i,
        audioPath: abs,
        fileName: path.basename(abs),
        source: String(expected).trim(),
        processed: false,
        decision: null,
      });
    }
    return records;
  }

  // CSV parsing
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = header.some((h) => ["file", "audio", "path", "audiopath", "text", "expected", "transcript", "sentence"].includes(h));
  const fileIdx = hasHeader ? Math.max(0, header.findIndex((h) => ["file", "audio", "path", "audiopath"].includes(h))) : 0;
  const textIdx = hasHeader ? Math.max(1, header.findIndex((h) => ["text", "expected", "transcript", "sentence"].includes(h))) : 1;

  for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const rel = cols[fileIdx];
    const expected = cols[textIdx] || "";
    if (!rel) continue;
    const abs = path.isAbsolute(rel) ? path.resolve(rel) : path.resolve(baseDir, rel);
    records.push({
      id: `local-${records.length + 1}-${path.basename(abs)}`,
      idx: records.length,
      audioPath: abs,
      fileName: path.basename(abs),
      source: String(expected).trim(),
      processed: false,
      decision: null,
    });
  }
  return records;
}

class LocalFilesAdapter extends BaseSourceAdapter {
  constructor() {
    super("local-files", "Local Audio Files");
    this.records = [];
  }

  loadFromManifest(manifestPath) {
    this.records = parseManifestFile(manifestPath);
    return this.records;
  }

  loadStandaloneFiles(filePaths, expectedByBase = {}) {
    this.records = (filePaths || []).map((fp, i) => {
      const abs = path.resolve(fp);
      const base = path.basename(abs);
      return {
        id: `local-${i + 1}-${base}`,
        idx: i,
        audioPath: abs,
        fileName: base,
        source: String(expectedByBase[base] || expectedByBase[abs] || "").trim(),
        processed: false,
        decision: null,
      };
    });
    return this.records;
  }

  clearRecords() {
    this.records = [];
  }

  isSupportedSource(id) {
    return id === "local-files";
  }

  async discoverRecords() {
    return this.records;
  }

  async verifyIdentity(record) {
    return Boolean(record && record.audioPath && fs.existsSync(record.audioPath));
  }

  async acquireAudio(record, _retries, signal) {
    const buf = await fs.promises.readFile(record.audioPath, { signal });
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }

  async applyDecision(record, decision) {
    const found = this.records.find((r) => r.id === record.id);
    if (!found) return { ok: false, error: "LOCAL_RECORD_NOT_FOUND" };
    found.processed = true;
    found.decision = decision;
    return { ok: true };
  }
}

module.exports = {
  LocalFilesAdapter,
  parseManifestFile,
  parseCsvLine,
};
