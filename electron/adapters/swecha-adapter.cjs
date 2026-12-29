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

    }
  }

  async getAuthStatus() {
    const st = await this.evalDom(`(() => {
      const hasPw = Boolean(document.querySelector('input[type="password"]'));
      const cards = Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).filter(el => /^record-card-\\d+$/.test(el.getAttribute("data-testid") || "") && (!el.getClientRects || el.getClientRects().length > 0));
      const body = document.body.innerText || "";
      const needsLogin = location.pathname.includes("/login") || hasPw;
      const noRecords = /No audio records needing ASR proofreading/i.test(body);
      const hasLoadBtn = Boolean(
        Array.from(document.querySelectorAll("button")).find(
          (b) => /^((?:load|fetch|get)(?:\\s+(?:the|a))?\\s+(?:next\\s+|new\\s+|another\\s+)?batch|try fetching again|next batch)$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0)
        )
      );
      const pendingCardCount = cards.filter(el => {
        const idx = (el.getAttribute("data-testid") || "").replace("record-card-", "");
        const badge = el.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || "";
        const m = badge.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        return !el.querySelector('[data-testid="record-processed-' + idx + '"]') && !(m && +m[2] > 0 && +m[1] >= +m[2]);
      }).length;
      const submitReady = Array.from(document.querySelectorAll("button")).some(b => /^(submit all|retry failed)/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
      const batchKey = cards.map(el => [el.getAttribute("data-testid"), (el.querySelector("audio")?.src || "").split("?")[0], el.querySelector('[data-testid^="source-sentence-"]')?.innerText || ""].join("|")).join("||");
      const isBusy = Boolean(document.querySelector('[aria-busy="true"], [role="progressbar"]')) || /(?:loading|fetching|submitting) (?:the |next |a )?batch/i.test(body);
      return { needsLogin, cardCount: cards.length, pendingCardCount, batchKey, submitReady, noRecords, hasLoadBtn, isBusy };
    })()`);
    return {
      authenticated: !st.needsLogin,
      ...st,
    };
  }

  async clickLoadBatch() {
    return this.evalDom(
      `(() => { const b = Array.from(document.querySelectorAll("button")).find(b => /^((?:load|fetch|get)(?:\\s+(?:the|a))?\\s+(?:next\\s+|new\\s+|another\\s+)?batch|try fetching again|next batch)$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0)); if (!b) return false; b.click(); return true; })()`
    );
  }

  async refreshAfterSubmit() {
    if (!this.view || this.view.webContents.isDestroyed()) return false;
    await this.view.webContents.loadURL(this.targetUrl);
    return true;
  }

  async discoverRecords() {
    return this.evalDom(`(() => {
      return Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).filter(el => !el.getClientRects || el.getClientRects().length > 0).map(el => {
        const m = (el.getAttribute("data-testid") || "").match(/^record-card-(\\d+)$/);
        const idx = m ? Number(m[1]) : -1;
        const badgeText = el.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || "";
        const prog = badgeText.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        const actioned = prog ? (Number(prog[2]) > 0 && Number(prog[1]) >= Number(prog[2])) : false;
        const processed = Boolean(el.querySelector('[data-testid="record-processed-' + idx + '"]')) || actioned;
        const source = el.querySelector('[data-testid="source-sentence-' + idx + '"]')?.innerText?.trim() || "";
        const audioSrc = el.querySelector("audio")?.src || "";
        const id = idx + "|" + audioSrc.split("?")[0] + "|" + source;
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
      return curSrc.split("?")[0] === ${JSON.stringify((record.audioSrc || "").split("?")[0])} && curTxt === ${JSON.stringify(record.source)};
    })()`);
  }

  async acquireAudio(record, maxRetries = 2, signal) {
    if (!record.audioSrc) throw new Error("MISSING_AUDIO_URL");
    let resp = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw new Error("CANCELLED");
      const timeout = AbortSignal.timeout(15000);
      resp = await this.view.webContents.session.fetch(record.audioSrc, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout }).catch(() => null);
      if (signal?.aborted) throw new Error("CANCELLED");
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

  async applyFastYes(record) {
    if (!Number.isInteger(record.idx) || record.idx < 0) return { ok: false, error: "INVALID_RECORD" };
    return this.evalDom(`(async () => {
      const idx = ${record.idx};
      const getEl = () => document.querySelector('[data-testid="record-card-' + idx + '"]');
      const matches = el => el && (el.querySelector("audio")?.src || "").split("?")[0] === ${JSON.stringify((record.audioSrc || "").split("?")[0])} &&
        (el.querySelector('[data-testid="source-sentence-' + idx + '"]')?.innerText?.trim() || "") === ${JSON.stringify(record.source || "")};
      const done = () => {
        const el = getEl();
        if (!el) return false;
        const currentSource = el.querySelector('[data-testid="source-sentence-' + idx + '"]')?.innerText?.trim() || "";
        if (currentSource && currentSource !== ${JSON.stringify(record.source || "")}) return false;
        const badge = el.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || "";
        const m = badge.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        return Boolean(el.querySelector('[data-testid="record-processed-' + idx + '"]')) || Boolean(m && +m[2] > 0 && +m[1] >= +m[2]);
      };
      const el = getEl();
      if (done()) return { ok: true, alreadyProcessed: true };
      if (!matches(el)) return { ok: false, error: "STALE_RECORD_IDENTITY" };
      const btn = Array.from(el.querySelectorAll("button")).find(b => /^yes$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
      if (!btn) return { ok: false, error: "YES_BUTTON_NOT_FOUND" };
      btn.click();
      if (done()) return { ok: true };
      return { ok: false, pending: true };
    })()`);
  }

  async applyDecision(record, { action, skipReason, correctedTranscript }) {
    const stillValid = await this.verifyIdentity(record);
    if (!stillValid) {
      return { ok: false, error: "STALE_RECORD_IDENTITY" };
    }

    const waitConfirmedExpr = `(idx, timeoutMs = 3500) => new Promise((resolve) => {
      const check = () => {
        const curEl = document.querySelector('[data-testid="record-card-' + idx + '"]');
        if (!curEl) return false;
        const badge = curEl.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || "";
        const m = badge.match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        return Boolean(curEl.querySelector('[data-testid="record-processed-' + idx + '"]')) ||
          (m && Number(m[2]) > 0 && Number(m[1]) >= Number(m[2]));
      };
      if (check()) return resolve(true);
      const obs = new MutationObserver(() => {
        if (check()) { clearTimeout(timer); obs.disconnect(); resolve(true); }
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      const timer = setTimeout(() => { obs.disconnect(); resolve(check()); }, timeoutMs);
    })`;

    if (action === "yes") {
      const confirmed = await this.evalDom(`(async () => {
        const waitConfirmed = ${waitConfirmedExpr};
        const el = document.querySelector('[data-testid="record-card-${record.idx}"]');
        const btn = Array.from(el?.querySelectorAll("button") || []).find(b => /^yes$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
        if (!btn) return false;
        btn.click();
        return waitConfirmed(${record.idx}, 3500);
      })()`);
      return confirmed ? { ok: true } : { ok: false, error: "YES_CONFIRMATION_TIMEOUT" };
    }

    if (action === "no") {
      const res = await this.evalDom(`(async () => {
        const waitConfirmed = ${waitConfirmedExpr};
        const el = document.querySelector('[data-testid="record-card-${record.idx}"]');
        const noBtn = Array.from(el?.querySelectorAll("button") || []).find(b => /^no$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
        if (!noBtn) return { ok: false, error: "NO_BUTTON_NOT_FOUND" };
        noBtn.click();

        const getEl = () => document.querySelector('[data-testid="record-card-${record.idx}"]');
        const findEditor = () => getEl()?.querySelector("textarea[data-testid*=correction], textarea[aria-label*=correction i], textarea[placeholder*=correction i], textarea[aria-label*=transcript i], textarea[placeholder*=transcript i]");
        const find = () => findEditor() || getEl()?.querySelector('[data-testid="record-processed-${record.idx}"]');
        if (!find()) await new Promise(resolve => { const observer = new MutationObserver(() => { if (find()) { clearTimeout(timer); observer.disconnect(); resolve(); } }); observer.observe(document.body, { subtree: true, childList: true, attributes: true }); const timer = setTimeout(() => { observer.disconnect(); resolve(); }, 1200); });
        const curEl = getEl();
        const input = findEditor();
        const correction = ${JSON.stringify(String(correctedTranscript || "").trim())};
        if (input && correction) {
          const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter) setter.call(input, correction);
          else input.value = correction;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          const saveBtn = Array.from(curEl.querySelectorAll("button")).find(
            (b) => /^(save|submit|confirm|apply|update)$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0)
          );
          if (saveBtn) saveBtn.click();
        }
        const ok = await waitConfirmed(${record.idx}, 3500);
        return ok ? { ok: true } : { ok: false, error: "NO_CONFIRMATION_TIMEOUT" };
      })()`);
      return res;
    }

    if (action === "skip") {
      if (!skipReason) return { ok: false, error: "MISSING_SKIP_REASON" };
      const res = await this.evalDom(`(async () => {
        const waitConfirmed = ${waitConfirmedExpr};
        const waitFor = (pred, timeoutMs = 3000) => new Promise((resolve) => {
          const first = pred();
          if (first) return resolve(first);
          const obs = new MutationObserver(() => {
            const v = pred();
            if (v) { clearTimeout(t); obs.disconnect(); resolve(v); }
          });
          obs.observe(document.body, { childList: true, subtree: true, attributes: true });
          const t = setTimeout(() => { obs.disconnect(); resolve(pred()); }, timeoutMs);
        });

        const getEl = () => document.querySelector('[data-testid="record-card-${record.idx}"]');
        const el = getEl();
        if (!el) return { ok: false, error: "CARD_NOT_FOUND" };
        const noBtn = Array.from(el.querySelectorAll("button")).find(b => /^no$/i.test(b.innerText?.trim() || ""));
        if (noBtn) noBtn.click();

        const skips = await waitFor(() => {
          const list = Array.from((getEl() || el).querySelectorAll("button")).filter(b => /^skip$/i.test(b.innerText?.trim() || ""));
          return list.length > 0 ? list : null;
        });
        if (!skips || !skips.length) return { ok: false, error: "SKIP_BUTTON_NOT_FOUND" };

        for (const s of skips) {
          if (s.getAttribute("aria-pressed") !== "true") s.click();
        }

        const reasonRe = new RegExp("^" + ${JSON.stringify(skipReason)} + "$", "i");
        const reasons = await waitFor(() => {
          const list = Array.from((getEl() || el).querySelectorAll("button")).filter(b => reasonRe.test(b.innerText?.trim() || ""));
          return list.length >= skips.length ? list : null;
        });
        if (!reasons || reasons.length < skips.length) {
          return { ok: false, error: "SKIP_REASON_UNAVAILABLE:" + ${JSON.stringify(skipReason)} };
        }
        for (const rb of reasons) rb.click();

        const ok = await waitConfirmed(${record.idx}, 3500);
        return ok ? { ok: true } : { ok: false, error: "SKIP_CONFIRMATION_TIMEOUT" };
      })()`);
      return res;
    }

    return { ok: false, error: `UNSUPPORTED_ACTION_${action}` };
  }

  async advanceOrSubmitBatch(autoSubmit = true) {
    const navigation = await this.evalDom(`(async () => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const submit = buttons.find(b => /^(submit all|retry failed)/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
      if (submit) return { action: "ready" };
      const next = buttons.find(b => /^next$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
      if (next) {
        const fingerprint = () => Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).map(el => [el.getAttribute("data-testid"), (el.querySelector("audio")?.src || "").split("?")[0], el.querySelector('[data-testid^="source-sentence-"]')?.innerText].join("|")).join("||");
        const before = fingerprint();
        next.click();
        const changed = () => Boolean(fingerprint()) && fingerprint() !== before;
        if (!changed()) await new Promise(resolve => { const obs = new MutationObserver(() => { if (changed()) { clearTimeout(timer); obs.disconnect(); resolve(); } }); obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); const timer = setTimeout(() => { obs.disconnect(); resolve(); }, 2000); });
        return { action: "next" };
      }
      const missed = Array.from(document.querySelectorAll('button[aria-label^="Go to record "]')).find(b => !String(b.className).includes("bg-emerald-500") && b.getAttribute("data-actioned") !== "true");
      if (missed) { missed.click(); return { action: "jumped", jumped: missed.getAttribute("aria-label") }; }
      return { action: "waiting" };
    })()`);
    if (navigation.action !== "ready") return { ...navigation, submitted: false };

    if (!autoSubmit) {
      return { action: "submit-paused", submitted: false };
    }

    // Snapshot first record ID before clicking Submit All, then confirm DOM updates/clears/reloads!
    const confirm = await this.evalDom(`(() => {
      const cardsFingerprint = () => Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).map(el => [el.getAttribute?.("data-testid") || "", (el.querySelector('audio')?.src || "").split("?")[0], el.querySelector('[data-testid^="source-sentence-"]')?.innerText || ""].join("|")).join("||");
      const pendingCount = () => Array.from(document.querySelectorAll('[data-testid^="record-card-"]')).filter(el => {
        const m = (el.getAttribute?.("data-testid") || "").match(/^record-card-(\\d+)$/);
        if (!m || (el.getClientRects && !el.getClientRects().length)) return false;
        const progress = (el.querySelector('[data-testid="record-progress-' + m[1] + '"]')?.innerText || "").match(/(\\d+)\\s*\\/\\s*(\\d+)\\s*actioned/i);
        return !el.querySelector('[data-testid="record-processed-' + m[1] + '"]') && !(progress && +progress[2] > 0 && +progress[1] >= +progress[2]);
      }).length;
      const beforeCards = cardsFingerprint();
      const beforePending = pendingCount();
      const btn = Array.from(document.querySelectorAll("button")).find(b => /^(submit all|retry failed)/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
      if (!btn) return { submitted: false, reason: "SUBMIT_BUTTON_DISAPPEARED" };
      const beforeText = document.body.innerText || "";
      btn.click();

      const check = () => {
        const bodyText = document.body.innerText || "";
        const afterCards = cardsFingerprint();
        const confirmedMsg = /batch (?:submitted|complete)|submitted successfully|No audio records needing ASR proofreading/i;
        const hasLoad = Array.from(document.querySelectorAll("button")).some(b => /^(?:load|fetch|get)(?:\\s+(?:the|a))?\\s+(?:next\\s+|new\\s+|another\\s+)?batch$|^try fetching again$|^next batch$/i.test(b.innerText?.trim() || "") && !b.disabled && b.getAttribute?.("aria-disabled") !== "true" && (!b.getClientRects || b.getClientRects().length > 0));
        return (afterCards !== beforeCards && Boolean(afterCards)) || (Boolean(beforeCards) && beforePending === 0 && pendingCount() > 0) || (confirmedMsg.test(bodyText) && (!confirmedMsg.test(beforeText) || (Boolean(beforeCards) && !afterCards))) || (!afterCards && hasLoad);
      };
      if (check()) return { submitted: true, previousBatchKey: beforeCards };
      return new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          if (check()) { clearTimeout(t); obs.disconnect(); resolve({ submitted: true, previousBatchKey: beforeCards }); }
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
        const t = setTimeout(() => { obs.disconnect(); resolve({ submitted: check(), previousBatchKey: beforeCards, reason: check() ? null : "SUBMIT_CONFIRMATION_TIMEOUT" }); }, 6000);
      });
    })()`);

    return { action: "submit", submitted: Boolean(confirm.submitted), previousBatchKey: confirm.previousBatchKey, error: confirm.reason || null };
  }
}

module.exports = { SwechaAdapter, DEFAULT_SWECHA_URL };
