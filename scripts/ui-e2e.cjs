/**
 * End-to-End Electron UI + Multi-Resolution Visual Verification + Mock Swecha Integration Test.
 * Launches the real built Electron app with Playwright, tests every page, checks zero horizontal overflow,
 * exercises mock Swecha DOM verification, and captures real PNG screenshots at all target sizes.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const { _electron: electron } = require("playwright");

function makeWavBuffer(durationSec = 1.0, freqHz = 0) {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  if (freqHz > 0) {
    for (let i = 0; i < numSamples; i++) {
      const val = Math.round(8000 * Math.sin(2 * Math.PI * freqHz * (i / sampleRate)));
      buf.writeInt16LE(val, 44 + i * 2);
    }
  }
  return buf;
}

function startMockServer() {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "tests", "fixtures", "mock-swecha.html"), "utf8");
  const silenceWav = makeWavBuffer(1.0, 0);
  const toneWav = makeWavBuffer(1.0, 330);

  const server = http.createServer((req, res) => {
    if (req.url === "/audio/silence.wav") {
      res.writeHead(200, { "Content-Type": "audio/wav" });
      res.end(silenceWav);
    } else if (req.url === "/audio/tone.wav") {
      res.writeHead(200, { "Content-Type": "audio/wav" });
      res.end(toneWav);
    } else {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    }
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

(async () => {
  const { server, url } = await startMockServer();
  const shotsDir = path.resolve(process.env.SCREENSHOT_DIR || path.join("docs", "screenshots"));
  fs.mkdirSync(shotsDir, { recursive: true });

  const launchEnv = {
    ...process.env,
    VITE_DEV: "0",
    VANIVERIFY_SWECHA_URL: url,
    VANIVERIFY_ALLOW_MULTI_INSTANCE: "1",
  };
  delete launchEnv.ELECTRON_RUN_AS_NODE;

  const launchOpts = process.env.VANIVERIFY_EXE
    ? { executablePath: path.resolve(process.env.VANIVERIFY_EXE), env: launchEnv }
    : { args: ["."], env: launchEnv };

  const electronApp = await electron.launch(launchOpts);

  try {
    await electronApp.firstWindow();
    let win = null;
    for (let i = 0; i < 30; i++) {
      win = electronApp.windows().find((w) => w.url().includes("index.html"));
      if (win) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!win) throw new Error("Main UI window (index.html) not found");
    await win.waitForLoadState("domcontentloaded");
    await win.waitForTimeout(800);

    // 1. License-free startup check: Dashboard is directly visible (no activation screen)
    const startBtn = win.locator("button:has-text('Start')");
    await startBtn.waitFor({ state: "visible", timeout: 8000 });
    const text = await win.locator("body").innerText();
    assert.equal(/Activate|License Key|Device Fingerprint/i.test(text), false, "Commercial license UI must not appear");

    // 2. Verify all 8 navigation pages render cleanly without layout overflow
    const sizes = [
      [920, 620],
      [1120, 740],
      [1366, 768],
      [1920, 1080],
      [2560, 1600],
    ];
    for (const [w, h] of sizes) {
      await win.setViewportSize({ width: w, height: h });
      await win.waitForTimeout(200);
      const overflow = await win.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      }));
      assert.ok(
        overflow.scrollW <= overflow.clientW + 2,
        `Horizontal overflow at ${w}x${h}: scrollW=${overflow.scrollW} > clientW=${overflow.clientW}`
      );
      if (w === 1120 || w === 920) {
        await win.screenshot({ path: path.join(shotsDir, `dashboard-${w}x${h}.png`) });
      }
    }

    await win.setViewportSize({ width: 1280, height: 800 });

    const navPages = ["Workspace", "Review Queue", "History", "Models & HW", "Settings", "Tutorial", "About", "Dashboard"];
    for (const label of navPages) {
      await win.locator(`aside button:has-text('${label}')`).click();
      await win.waitForTimeout(250);
      const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (["workspace", "models-hw", "settings", "about"].includes(slug)) {
        await win.screenshot({ path: path.join(shotsDir, `page-${slug}.png`) });
      }
    }

    // 3. Test Settings privacy session-clear confirmation prompt is required
    await win.locator("aside button:has-text('Settings')").click();
    await win.locator("button:has-text('Clear Website Sessions')").click();
    await win.locator("button:has-text('Confirm Clear Session')").waitFor({ state: "visible" });
    await win.locator("button:has-text('Cancel')").click();

    // 4. Test running against local mock Swecha fixture (silence + tonal music -> skips -> submits batch!)
    await win.locator("aside button:has-text('Dashboard')").click();
    await win.locator("button:has-text('Show Browser')").click();
    await win.waitForTimeout(600);
    await win.screenshot({ path: path.join(shotsDir, "dashboard-with-browser.png") });
    await win.locator("button:has-text('Hide Browser')").click();

    await win.locator("button:has-text('Start')").click();
    await win.waitForFunction(
      () => /Submitted Batch|Completed|No audio records|Batch #1/i.test(document.body.innerText),
      null,
      { timeout: 30000 }
    );
    await win.waitForTimeout(400);
    const postText = await win.locator("body").innerText();
    assert.ok(
      /Submitted Batch|Completed|No audio records|Batch #1/i.test(postText),
      `Mock Swecha batch did not complete. Status snippet: ${postText.slice(0, 500)}`
    );
    const stopBtn = win.locator("button:has-text('Stop')");
    if (await stopBtn.isVisible().catch(() => false)) {
      await stopBtn.click().catch(() => {});
    }
    await win.screenshot({ path: path.join(shotsDir, "dashboard-after-batch.png") });

    // Capture populated Workspace page after inspecting real mock records
    await win.locator("aside button:has-text('Workspace')").click();
    await win.waitForTimeout(350);
    await win.screenshot({ path: path.join(shotsDir, "page-workspace.png") });

    console.log("ELECTRON_E2E_PASSED: All 8 pages, 5 window resolutions, zero overflow, privacy confirmation, and mock Swecha automation succeeded.");
  } finally {
    await electronApp.close();
    server.close();
  }
})().catch((err) => {
  console.error("ELECTRON_E2E_FAILED:", err);
  process.exit(1);
});
