/**
 * Open-Source Streaming GitHub Releases Updater (zero commercial license dependency).
 * Supports NSIS & Portable editions, SHA-512/SHA-256 verification, Authenticode inspection,
 * streaming disk writes, duplicate-download prevention, and deferred install until idle.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { execFile, spawn } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const GITHUB_OWNER = "Nimbuuuuu";
const GITHUB_REPO = "VaniVerify";
const GITHUB_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);

function compareSemver(a, b) {
  const pa = String(a || "0.0.0").replace(/^v/i, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0.0.0").replace(/^v/i, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function isTrustedUpdateUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    if (u.protocol !== "https:") return false;
    if (!ALLOWED_DOWNLOAD_HOSTS.has(u.hostname)) return false;
    if (u.hostname === "github.com" && !u.pathname.startsWith(`/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function detectEdition() {
  if (process.env.PORTABLE_EXECUTABLE_FILE) return "portable";
  return "nsis";
}

function selectReleaseAsset(assets, edition = detectEdition()) {
  if (!Array.isArray(assets)) return null;
  const exes = assets.filter(
    (a) => a && typeof a.name === "string" && /\.exe$/i.test(a.name) && isTrustedUpdateUrl(a.browser_download_url)
  );
  if (edition === "portable") {
    return (
      exes.find((a) => !/setup/i.test(a.name) && /vaniverify/i.test(a.name)) ||
      exes.find((a) => /setup/i.test(a.name) && !/lite/i.test(a.name)) ||
      exes[0] ||
      null
    );
  }
  return (
    exes.find((a) => /setup/i.test(a.name) && !/lite/i.test(a.name)) ||
    exes.find((a) => /setup/i.test(a.name)) ||
    exes[0] ||
    null
  );
}

function parseLatestYmlSha512(ymlText, assetName) {
  if (!ymlText) return null;
  const normalizedTarget = String(assetName || "").replace(/\s+/g, ".").toLowerCase();
  const blocks = ymlText.split(/\r?\n\s*-\s+url:/);
  for (const blk of blocks) {
    const firstLine = blk.split(/\r?\n/)[0]?.trim().replace(/['"]/g, "").toLowerCase() || "";
    const normalizedBlock = firstLine.replace(/\s+/g, ".");
    if (!assetName || normalizedBlock.includes(normalizedTarget) || firstLine.includes(String(assetName).toLowerCase())) {
      const m = blk.match(/sha512:\s*([A-Za-z0-9+/=]+)/);
      if (m) return m[1];
    }
  }
  const top = ymlText.match(/\nsha512:\s*([A-Za-z0-9+/=]+)/);
  return top ? top[1] : null;
}

function parseSha256Sums(sumsText, assetName) {
  if (!sumsText || !assetName) return null;
  const norm = assetName.toLowerCase();
  for (const line of sumsText.split(/\r?\n/)) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (m && m[2].trim().toLowerCase().replace(/\s+/g, ".") === norm.replace(/\s+/g, ".")) {
      return m[1].toLowerCase();
    }
  }
  return null;
}

async function computeFileDigest(filePath, algo) {
  const hash = crypto.createHash(algo);
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (d) => hash.update(d));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return algo === "sha512" ? hash.digest("base64") : hash.digest("hex").toLowerCase();
}

async function inspectAuthenticodeSignature(filePath) {
  if (process.platform !== "win32") return { signed: false, status: "UnsupportedPlatform" };
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Get-AuthenticodeSignature -LiteralPath '${filePath.replace(/'/g, "''")}' | Select-Object Status,@{N='Subject';E={$_.SignerCertificate.Subject}} | ConvertTo-Json -Compress`,
      ],
      { windowsHide: true, timeout: 5000 }
    );
    const parsed = JSON.parse(stdout || "{}");
    const signed = parsed.Status === 0 || parsed.Status === "Valid";
    return {
      signed,
      status: signed ? "Valid" : String(parsed.Status === 3 ? "NotSigned" : parsed.Status || "NotSigned"),
      subject: parsed.Subject || null,
    };
  } catch {
    return { signed: false, status: "CheckFailed", subject: null };
  }
}

class UpdateManager {
  constructor(currentVersion) {
    this.currentVersion = String(currentVersion || "3.0.0").replace(/^v/i, "");
    this.edition = detectEdition();
    this.latestRelease = null;
    this.downloadedFile = null;
    this.downloadPromise = null;
    this.abortCtrl = null;
    this.pendingInstall = false;
  }

  async checkForUpdate() {
    let rel;
    try {
      const gh = await fetch(GITHUB_RELEASE_API, {
        headers: {
          "User-Agent": `VaniVerify/${this.currentVersion}`,
          Accept: "application/vnd.github+json",
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!gh.ok) {
        return {
          updateAvailable: false,
          offline: gh.status >= 500,
          currentVersion: this.currentVersion,
          latestVersion: this.currentVersion,
          edition: this.edition,
          releaseNotes: "",
          releaseUrl: GITHUB_RELEASES_PAGE,
          error: `GitHub returned HTTP ${gh.status}`,
        };
      }
      rel = await gh.json();
    } catch (err) {
      return {
        updateAvailable: false,
        offline: true,
        currentVersion: this.currentVersion,
        latestVersion: this.currentVersion,
        edition: this.edition,
        releaseNotes: "",
        releaseUrl: GITHUB_RELEASES_PAGE,
        error: err?.message || "Offline or unreachable",
      };
    }

    const latestVersion = String(rel.tag_name || this.currentVersion).replace(/^v/i, "");
    const isNewer = compareSemver(latestVersion, this.currentVersion) > 0;
    const asset = selectReleaseAsset(rel.assets, this.edition);

    if (!isNewer || !asset) {
      this.latestRelease = null;
      return {
        updateAvailable: false,
        offline: false,
        currentVersion: this.currentVersion,
        latestVersion,
        edition: this.edition,
        releaseNotes: String(rel.body || "").slice(0, 4000),
        releaseUrl: rel.html_url || GITHUB_RELEASES_PAGE,
      };
    }

    // Fetch latest.yml and/or SHA256SUMS.txt if published alongside the asset
    let expectedSha512 = null;
    let expectedSha256 = null;
    const ymlAsset = (rel.assets || []).find((a) => /^latest\.yml$/i.test(a.name) && isTrustedUpdateUrl(a.browser_download_url));
    if (ymlAsset) {
      try {
        const yr = await fetch(ymlAsset.browser_download_url, { signal: AbortSignal.timeout(5000) });
        if (yr.ok) expectedSha512 = parseLatestYmlSha512(await yr.text(), asset.name);
      } catch {}
    }
    const sumAsset = (rel.assets || []).find((a) => /^SHA256SUMS(\.txt)?$/i.test(a.name) && isTrustedUpdateUrl(a.browser_download_url));
    if (sumAsset) {
      try {
        const sr = await fetch(sumAsset.browser_download_url, { signal: AbortSignal.timeout(5000) });
        if (sr.ok) expectedSha256 = parseSha256Sums(await sr.text(), asset.name);
      } catch {}
    }

    this.latestRelease = {
      version: latestVersion,
      assetName: asset.name,
      assetSize: Number(asset.size || 0),
      downloadUrl: asset.browser_download_url,
      releaseUrl: rel.html_url || GITHUB_RELEASES_PAGE,
      releaseNotes: String(rel.body || "").slice(0, 4000),
      expectedSha512,
      expectedSha256,
    };

    return {
      updateAvailable: true,
      offline: false,
      currentVersion: this.currentVersion,
      latestVersion,
      edition: this.edition,
      assetName: asset.name,
      assetSize: this.latestRelease.assetSize,
      hasChecksum: Boolean(expectedSha512 || expectedSha256),
      releaseNotes: this.latestRelease.releaseNotes,
      releaseUrl: this.latestRelease.releaseUrl,
    };
  }

  async downloadVerifiedUpdate(onProgress) {
    if (!this.latestRelease || !isTrustedUpdateUrl(this.latestRelease.downloadUrl)) {
      throw new Error("No verified update metadata available. Run Check for Updates first.");
    }
    if (this.downloadPromise) {
      return this.downloadPromise;
    }

    const rel = this.latestRelease;
    const safeName = path.basename(rel.assetName).replace(/[^a-zA-Z0-9._-]/g, "_");
    if (!safeName.toLowerCase().endsWith(".exe")) {
      throw new Error("Rejected unexpected update artifact extension.");
    }

    const destDir = path.join(os.tmpdir(), "vaniverify-updates");
    fs.mkdirSync(destDir, { recursive: true });
    const dest = path.join(destDir, `${rel.version}-${safeName}`);

    this.abortCtrl = new AbortController();
    this.downloadPromise = (async () => {
      try {
        const res = await fetch(rel.downloadUrl, { signal: this.abortCtrl.signal });
        if (!res.ok) throw new Error(`Update download failed (HTTP ${res.status})`);
        if (!isTrustedUpdateUrl(res.url || rel.downloadUrl)) {
          throw new Error("Redirected update URL failed host allowlist check.");
        }

        const total = Number(res.headers.get("content-length") || rel.assetSize || 0);
        if (total > 1024 * 1024 * 1024) {
          throw new Error("Update artifact exceeds safety size limit (1 GB).");
        }

        let received = 0;
        let lastPct = -1;
        const partDest = `${dest}.part`;
        const fileStream = fs.createWriteStream(partDest);
        const reader = Readable.fromWeb(res.body);
        reader.on("data", (chunk) => {
          received += chunk.length;
          if (total > 0) {
            const pct = Math.min(99, Math.round((received / total) * 100));
            if (pct !== lastPct) {
              lastPct = pct;
              onProgress?.({ stage: "downloading", pct, received, total });
            }
          }
        });

        await pipeline(reader, fileStream);
        fs.renameSync(partDest, dest);

        if (rel.assetSize > 0 && fs.statSync(dest).size !== rel.assetSize) {
          fs.rmSync(dest, { force: true });
          throw new Error("Downloaded installer size mismatch.");
        }

        onProgress?.({ stage: "verifying", pct: 99, received, total });

        let checksumVerified = false;
        if (rel.expectedSha512) {
          const actual512 = await computeFileDigest(dest, "sha512");
          if (actual512 !== rel.expectedSha512) {
            fs.rmSync(dest, { force: true });
            throw new Error("SHA-512 integrity check failed. Update discarded.");
          }
          checksumVerified = true;
        }
        if (rel.expectedSha256) {
          const actual256 = await computeFileDigest(dest, "sha256");
          if (actual256 !== rel.expectedSha256) {
            fs.rmSync(dest, { force: true });
            throw new Error("SHA-256 integrity check failed. Update discarded.");
          }
          checksumVerified = true;
        }

        const sig = await inspectAuthenticodeSignature(dest);
        this.downloadedFile = {
          path: dest,
          version: rel.version,
          checksumVerified,
          signatureStatus: sig.status,
          signed: sig.signed,
          subject: sig.subject,
        };
        onProgress?.({ stage: "ready", pct: 100, received, total, ...this.downloadedFile });
        return this.downloadedFile;
      } finally {
        this.downloadPromise = null;
        this.abortCtrl = null;
      }
    })();

    return this.downloadPromise;
  }

  cancelDownload() {
    this.abortCtrl?.abort();
  }

  installDownloadedUpdate({ isBusy = false } = {}) {
    if (!this.downloadedFile || !fs.existsSync(this.downloadedFile.path)) {
      throw new Error("No verified update file ready to install.");
    }
    if (isBusy) {
      this.pendingInstall = true;
      return { deferred: true, reason: "Verification active; installer will launch after current task stops." };
    }
    if (!this.downloadedFile.checksumVerified && !this.downloadedFile.signed) {
      return {
        deferred: false,
        manualFallbackRequired: true,
        filePath: this.downloadedFile.path,
        releaseUrl: this.latestRelease?.releaseUrl || GITHUB_RELEASES_PAGE,
        reason: "Release metadata lacks checksums and binary is unsigned; verify manually before executing.",
      };
    }

    if (this.edition === "portable" && !/setup/i.test(this.downloadedFile.path)) {
      return {
        deferred: false,
        manualFallbackRequired: true,
        filePath: this.downloadedFile.path,
        releaseUrl: this.latestRelease?.releaseUrl || GITHUB_RELEASES_PAGE,
        reason: "Portable executable downloaded. Close VaniVerify and replace your current executable with the downloaded file.",
      };
    }

    const child = spawn(this.downloadedFile.path, ["/S"], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
    this.pendingInstall = false;
    return { deferred: false, launched: true, filePath: this.downloadedFile.path };
  }
}

module.exports = {
  GITHUB_RELEASE_API,
  GITHUB_RELEASES_PAGE,
  compareSemver,
  isTrustedUpdateUrl,
  detectEdition,
  selectReleaseAsset,
  parseLatestYmlSha512,
  parseSha256Sums,
  UpdateManager,
};
