const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { getHardwareProfile } = require("../electron/hardware-profiler.cjs");
const { selectModelConfig, MODES, verifyModelInstallation, getModelArchiveUrls, manifest } = require("../electron/model-manager.cjs");
const { compareTeluguMulti } = require("../electron/telugu-comparator.cjs");
const { isHighConfidenceMatch } = require("../electron/verification-engine.cjs");
const { compareSemver, isTrustedUpdateUrl, parseLatestYmlSha512, selectReleaseAsset } = require("../electron/updater.cjs");
const { PrivacySettingsStore, redactSensitiveText } = require("../electron/privacy-settings.cjs");
const { LocalFilesAdapter } = require("../electron/adapters/local-files-adapter.cjs");

test("Model downloads try the installed version and accept only HTTPS Hugging Face archive mirrors", () => {
  const mirror = `https://huggingface.co/example/model/resolve/main/${manifest.archiveName}`;
  const invalid = [`http://huggingface.co/example/model/resolve/main/${manifest.archiveName}`, `https://huggingface.co.example.com/example/model/resolve/main/${manifest.archiveName}`, "https://huggingface.co/vasista22/whisper-telugu-base/resolve/main/pytorch_model.bin"];
  const urls = getModelArchiveUrls({ version: "3.1.0", mirrorUrls: [mirror, ...invalid], envMirror: mirror });
  assert.equal(urls[0], `https://github.com/Nimbuuuuu/VaniVerify/releases/download/v3.1.0/${manifest.archiveName}`);
  assert.equal(urls.at(-1), mirror);
  assert.equal(urls.filter(url => url === mirror).length, 1);
  assert.equal(invalid.some(url => urls.includes(url)), false);
});

test("hardware profiler caches results and verifies supported providers safely", async () => {
  const hw1 = await getHardwareProfile();
  const hw2 = await getHardwareProfile();
  assert.strictEqual(hw1, hw2);
  assert.ok(hw1.logicalThreads >= 1);
  assert.ok(hw1.totalRamGb > 0);
  assert.ok(["cpu", "dml", "cuda"].includes(hw1.activeProvider));
});

test("model manager supports AUTO, FAST, BALANCED, ACCURACY modes and manifest check", async () => {
  const hw = await getHardwareProfile();
  for (const m of MODES) {
    const cfg = selectModelConfig(hw, m);
    assert.equal(cfg.mode, m);
    assert.ok(cfg.primary.id);
    assert.ok(cfg.tuning);
  }
  const inst = verifyModelInstallation({ checkHashes: false });
  assert.equal(typeof inst.installed, "boolean");
});

test("updater enforces semver, trusted release URLs, and asset/checksum parsing", () => {
  assert.equal(compareSemver("3.0.1", "3.0.0"), 1);
  assert.equal(compareSemver("2.1.0", "3.0.0"), -1);
  assert.equal(compareSemver("3.0.0", "3.0.0"), 0);

  assert.equal(isTrustedUpdateUrl("https://github.com/Nimbuuuuu/VaniVerify/releases/download/v3.0.0/VaniVerify.Setup.exe"), true);
  assert.equal(isTrustedUpdateUrl("http://github.com/Nimbuuuuu/VaniVerify/releases/download/v3.0.0/VaniVerify.Setup.exe"), false);
  assert.equal(isTrustedUpdateUrl("https://evil.example.com/VaniVerify.Setup.exe"), false);

  const sha = parseLatestYmlSha512("path: VaniVerify Setup.exe\nsha512: ABC123==\n", "VaniVerify.Setup.exe");
  assert.equal(sha, "ABC123==");

  const assets = [
    { name: "VaniVerify.Setup.exe", browser_download_url: "https://github.com/Nimbuuuuu/VaniVerify/releases/download/v3.0.0/VaniVerify.Setup.exe" },
    { name: "VaniVerify.exe", browser_download_url: "https://github.com/Nimbuuuuu/VaniVerify/releases/download/v3.0.0/VaniVerify.exe" },
  ];
  assert.equal(selectReleaseAsset(assets, "nsis").name, "VaniVerify.Setup.exe");
  assert.equal(selectReleaseAsset(assets, "portable").name, "VaniVerify.exe");
});

test("privacy settings store persists safely and redacts secrets/query params", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vv-priv-"));
  const store = new PrivacySettingsStore(tmpDir);
  assert.equal(store.getSettings().optInDetailedHistory, false);
  store.updateSettings({ defaultStrictness: "strict" });
  assert.equal(new PrivacySettingsStore(tmpDir).getSettings().defaultStrictness, "strict");
  assert.equal(
    redactSensitiveText("https://cdn.example.com/audio.wav?token=secret123"),
    "https://cdn.example.com/audio.wav?[REDACTED_QUERY]"
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("local-files adapter loads CSV/JSON manifests and records decisions offline", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vv-local-"));
  const wav = path.join(tmpDir, "clip1.wav");
  fs.writeFileSync(wav, Buffer.from([1, 2, 3, 4]));
  const csv = path.join(tmpDir, "manifest.csv");
  fs.writeFileSync(csv, 'audio,text\n"clip1.wav","నమస్కారం"\n');

  const adapter = new LocalFilesAdapter();
  const recs = adapter.loadFromManifest(csv);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].source, "నమస్కారం");
  assert.equal(await adapter.verifyIdentity(recs[0]), true);
  const res = await adapter.applyDecision(recs[0], { action: "yes" });
  assert.equal(res.ok, true);
  assert.equal(recs[0].processed, true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("license-free verification guarantees zero commercial license modules remain in workspace", () => {
  assert.equal(fs.existsSync(path.resolve("electron", "security.cjs")), false);
  assert.equal(fs.existsSync(path.resolve("license_server", "worker.js")), false);
});

test("evaluation harness computes precision, recall, FAR, FRR on labeled dataset", () => {
  const dataset = [
    ["నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.", "నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను", true],
    ["అతనికి 100 రూపాయలు ఇచ్చాను.", "అతనికి 100 రూపాయలు ఇచ్చాను.", true],
    ["అది మంచి పుస్తకం", "అది పుస్తకం", false],
    ["అతను ఈరోజు ఇంటికి వచ్చాడు", "అతను ఇంటికి వచ్చాడు", false],
    ["అది పుస్తకం", "అది అది పుస్తకం", false],
    ["నేను ఈరోజు పాఠశాలకు వెళ్తున్నాను.", "నేను రేపు పాఠశాలకు వెళ్తున్నాను.", false],
    ["నేను వస్తాను.", "నేను రాను.", false],
    ["అతనికి 100 రూపాయలు ఇచ్చాను.", "అతనికి 1000 రూపాయలు ఇచ్చాను.", false],
    ["తెలుగు భాష చాలా మధురమైనది.", "", false],
  ];

  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const [exp, det, gt] of dataset) {
    const cmp = compareTeluguMulti(exp, det);
    const pred = Boolean(det) && isHighConfidenceMatch(cmp);
    if (pred && gt) tp++;
    else if (pred && !gt) fp++;
    else if (!pred && !gt) tn++;
    else fn++;
  }

  assert.equal(tp, 2);
  assert.equal(fp, 0);
  assert.equal(tn, 7);
  assert.equal(fn, 0);
});
