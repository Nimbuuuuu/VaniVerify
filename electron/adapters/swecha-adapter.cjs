/** Swecha Corpus Audio Proofreading Adapter (encapsulates all Swecha DOM selectors & confirmations). */
const { BaseSourceAdapter } = require("./base-adapter.cjs");

const DEFAULT_SWECHA_URL = "https://corpus.swecha.org/tools/audio-proofreading";

class SwechaAdapter extends BaseSourceAdapter {
  constructor({ webContentsView, targetUrl = DEFAULT_SWECHA_URL } = {}) {
    super("swecha", "Swecha Corpus");
    this.view = webContentsView || null;
    this.targetUrl = targetUrl;
  }

  get supportsBrowser() {
    return true;
  }

  setView(webContentsView) {
    this.view = webContentsView;
  }

  isSupportedSource(url) {
    try {
      const u = new URL(url);
      return u.hostname === "corpus.swecha.org" || url.startsWith(this.targetUrl);
    } catch {
      return false;
    }
  }

  async evalDom(code) {
    if (!this.view || this.view.webContents.isDestroyed()) {
      throw new Error("SWECHA_VIEW_UNAVAILABLE");
    }
    return this.view.webContents.executeJavaScript(code, true);
  }

  async ensureLoaded() {
    const cur = this.view?.webContents?.getURL() || "";
    if (!cur || !cur.startsWith(this.targetUrl)) {
      await this.view.webContents.loadURL(this.targetUrl);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async getAuthStatus() {
    const st = await this.evalDom(`(() => {
      const hasPw = Boolean(document.querySelector('input[type="password"]'));
      const cards = Array.from(document.querySelectorAll('[data-testid^="record-card-"]'));
      const body = document.body.innerText || "";
      const needsLogin = location.pathname.includes("/login") || hasPw;
      const noRecords = /No audio records needing ASR proofreading/i.test(body);
      const hasLoadBtn = Boolean(
        Array.from(document.querySelectorAll("button")).find(
          (b) => /^(load batch|try fetching again)$/i.test(b.innerText?.trim() || "") && !b.disabled
        )
      );
      return { needsLogin, cardCount: cards.length, noRecords, hasLoadBtn };
    })()`);
    return {
      authenticated: !st.needsLogin,
      ...st,
    };
  }

  async clickLoadBatch() {
    return this.evalDom(
      `Boolean(Array.from(document.querySelectorAll("button")).find(b => /^(load batch|try fetching again)$/i.test(b.innerText?.trim() || "") && !b.disabled)?.click() || true)`
    );
  }

  async discoverRecords() {
    return this.evalDom(`(() => {
      return Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).map(el => {
        const m = (el.getAttribute("data-testid") || "").match(/^record-card-(\\d+)$/);
        const idx = m ? Number(m[1]) : -1;
        const badgeText = el.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || "";
        const prog = badgeText.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        const actioned = prog ? (Number(prog[2]) > 0 && Number(prog[1]) >= Number(prog[2])) : false;
        const processed = Boolean(el.querySelector('[data-testid="record-processed-' + idx + '"]')) || actioned;
        const source = el.querySelector('[data-testid="source-sentence-' + idx + '"]')?.innerText?.trim() || "";
        const audioSrc = el.querySelector("audio")?.src || "";
        const id = idx + "|" + audioSrc + "|" + source;
        return { id, idx, processed, source, audioSrc };
      }).filter(r => r.idx >= 0).sort((a, b) => a.idx - b.idx);
    })()`);
  }

  async verifyIdentity(record) {
    return this.evalDom(`(() => {
      const el = document.querySelector('[data-testid="record-card-${record.idx}"]');
      if (!el) return false;
      const curSrc = el.querySelector("audio")?.src || "";
      const curTxt = el.querySelector('[data-testid="source-sentence-${record.idx}"]')?.innerText?.trim() || "";
      return curSrc === ${JSON.stringify(record.audioSrc)} && curTxt === ${JSON.stringify(record.source)};
    })()`);
  }

  async acquireAudio(record, maxRetries = 2) {
    if (!record.audioSrc) throw new Error("MISSING_AUDIO_URL");
    let resp = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      resp = await this.view.webContents.session.fetch(record.audioSrc).catch(() => null);
      if (resp && resp.ok) break;
      if (resp && (resp.status === 401 || resp.status === 403)) {
        throw new Error("EXPIRED_URL");
      }
      if (attempt < maxRetries) {
        const backoff = resp && resp.status === 429 ? 1500 * (attempt + 1) : 600 * (attempt + 1);
        await new Promise((r) => setTimeout(r, backoff));
      }
    }
    if (!resp) throw new Error("NETWORK_ERROR: Audio fetch returned no response");
    if (resp.status === 401 || resp.status === 403) throw new Error("EXPIRED_URL");
    if (!resp.ok) throw new Error(`NETWORK_ERROR: HTTP ${resp.status}`);
    const ab = await resp.arrayBuffer();
    if (!ab || ab.byteLength === 0) throw new Error("EMPTY_AUDIO_RESPONSE");
    return ab;
  }

  async applyDecision(record, { action, skipReason }) {
    const stillValid = await this.verifyIdentity(record);
    if (!stillValid) {
      return { ok: false, error: "STALE_RECORD_IDENTITY" };
    }

    if (action === "yes") {
      const confirmed = await this.evalDom(`(async () => {
        const el = document.querySelector('[data-testid="record-card-${record.idx}"]');
        const btn = Array.from(el?.querySelectorAll("button") || []).find(b => /^yes$/i.test(b.innerText?.trim() || "") && !b.disabled);
        if (!btn) return false;
        btn.click();
        for (let t = 0; t < 25; t++) {
          const curEl = document.querySelector('[data-testid="record-card-${record.idx}"]');
          const badge = curEl?.querySelector('[data-testid="record-progress-${record.idx}"]')?.innerText || "";
          const m = badge.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
          if (curEl?.querySelector('[data-testid="record-processed-${record.idx}"]') || (m && Number(m[2]) > 0 && Number(m[1]) >= Number(m[2]))) return true;
          await new Promise(r => setTimeout(r, 150));
        }
        return false;
      })()`);
      return confirmed ? { ok: true } : { ok: false, error: "YES_CONFIRMATION_TIMEOUT" };
    }

    if (action === "skip") {
      if (!skipReason) return { ok: false, error: "MISSING_SKIP_REASON" };
      const res = await this.evalDom(`(async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const el = document.querySelector('[data-testid="record-card-${record.idx}"]');
        if (!el) return { ok: false, error: "CARD_NOT_FOUND" };
        const noBtn = Array.from(el.querySelectorAll("button")).find(b => /^no$/i.test(b.innerText?.trim() || ""));
        if (noBtn) noBtn.click();

        let skips = [];
        for (let t = 0; t < 25; t++) {
          skips = Array.from(el.querySelectorAll("button")).filter(b => /^skip$/i.test(b.innerText?.trim() || ""));
          if (skips.length > 0) break;
          await wait(150);
        }
        if (!skips.length) return { ok: false, error: "SKIP_BUTTON_NOT_FOUND" };

        for (const s of skips) {
          if (s.getAttribute("aria-pressed") !== "true") {
            s.click();
            await wait(80);
          }
        }

        // Strict check: NEVER silently substitute "other" when requested reason is missing!
        let reasons = [];
        for (let t = 0; t < 25; t++) {
          reasons = Array.from(el.querySelectorAll("button")).filter(
            b => new RegExp("^" + ${JSON.stringify(skipReason)} + "$", "i").test(b.innerText?.trim() || "")
          );
          if (reasons.length >= skips.length) break;
          await wait(150);
        }
        if (reasons.length < skips.length) {
          return { ok: false, error: "SKIP_REASON_UNAVAILABLE:" + ${JSON.stringify(skipReason)} };
        }
        for (const rb of reasons) {
          rb.click();
          await wait(80);
        }

        for (let t = 0; t < 25; t++) {
          const curEl = document.querySelector('[data-testid="record-card-${record.idx}"]');
          const badge = curEl?.querySelector('[data-testid="record-progress-${record.idx}"]')?.innerText || "";
          const m = badge.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
          if (curEl?.querySelector('[data-testid="record-processed-${record.idx}"]') || (m && Number(m[2]) > 0 && Number(m[1]) >= Number(m[2]))) return { ok: true };
          await wait(150);
        }
        return { ok: false, error: "SKIP_CONFIRMATION_TIMEOUT" };
      })()`);
      return res;
    }

    return { ok: false, error: `UNSUPPORTED_ACTION_${action}` };
  }

  async advanceOrSubmitBatch(autoSubmit = true) {
    const movedNext = await this.evalDom(`(() => {
      const nextBtn = Array.from(document.querySelectorAll("button")).find(b => /^next$/i.test(b.innerText?.trim() || "") && !b.disabled);
      if (!nextBtn) return false;
      nextBtn.click();
      return true;
    })()`);
    if (movedNext) return { action: "next", submitted: false };

    const submitCheck = await this.evalDom(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => /^(submit all|retry failed)/i.test(b.innerText?.trim() || "") && !b.disabled);
      if (btn) return { ready: true, label: btn.innerText.trim() };
      const missed = Array.from(document.querySelectorAll('button[aria-label^="Go to record "]')).find(
        b => !b.className.includes("bg-emerald-500") && b.getAttribute("data-actioned") !== "true"
      );
      if (missed) {
        missed.click();
        return { ready: false, jumped: missed.getAttribute("aria-label") };
      }
      return { ready: false };
    })()`);

    if (!submitCheck.ready) {
      return { action: submitCheck.jumped ? "jumped" : "waiting", jumped: submitCheck.jumped, submitted: false };
    }

    if (!autoSubmit) {
      return { action: "submit-paused", submitted: false };
    }

    // Snapshot first record ID before clicking Submit All, then confirm DOM updates/clears/reloads!
    const confirm = await this.evalDom(`(async () => {
      const beforeCards = Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).map(el => el.querySelector('audio')?.src || el.innerText.slice(0, 40)).join("|");
      const btn = Array.from(document.querySelectorAll("button")).find(b => /^(submit all|retry failed)/i.test(b.innerText?.trim() || "") && !b.disabled);
      if (!btn) return { submitted: false, reason: "SUBMIT_BUTTON_DISAPPEARED" };
      btn.click();

      for (let t = 0; t < 30; t++) {
        await new Promise(r => setTimeout(r, 250));
        const bodyText = document.body.innerText || "";
        const afterCards = Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).map(el => el.querySelector('audio')?.src || el.innerText.slice(0, 40)).join("|");
        const confirmedMsg = /submitted|batch complete|success|next batch|No audio records/i.test(bodyText);
        const submitBtnGone = !Array.from(document.querySelectorAll("button")).find(b => /^submit all/i.test(b.innerText?.trim() || "") && !b.disabled);
        if (afterCards !== beforeCards || confirmedMsg || submitBtnGone) {
          return { submitted: true };
        }
      }
      return { submitted: false, reason: "SUBMIT_CONFIRMATION_TIMEOUT" };
    })()`);

    return { action: "submit", submitted: Boolean(confirm.submitted), error: confirm.reason || null };
  }
}

module.exports = { SwechaAdapter, DEFAULT_SWECHA_URL };
