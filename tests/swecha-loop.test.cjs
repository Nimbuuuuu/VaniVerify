const test = require("node:test");
const assert = require("node:assert/strict");
const { runFastSwecha, reachedBatchLimit, routeAccuracyDecision, waitForBatchRecords } = require("../electron/swecha-loop.cjs");
const { sanitizeSettings } = require("../electron/privacy-settings.cjs");
function fixture({ limit = 0, stopAfter = 3, fail = false, autoSubmit = true, submitConfirmed = true } = {}) {
  let batch = 0, loaded = false, stopped = false, clicks = 0, loadClicks = 0, attempts = 0;
  const marked = new Set();
  const events = [];
  const adapter = {
    ensureLoaded: async () => {},
    getAuthStatus: async () => ({ authenticated: true, cardCount: loaded ? 2 : 0, noRecords: !loaded, hasLoadBtn: !loaded }),
    clickLoadBatch: async () => { loadClicks++; loaded = true; return true; },
    discoverRecords: async () => [0, 1].map(idx => ({ id: `${batch}:${idx}`, idx, processed: marked.has(`${batch}:${idx}`), source: "text" })),
    acquireAudio: async () => { throw Error("Fast Verify must never acquire audio"); },
    applyFastYes: async r => { attempts++; if (fail) return { ok: false, error: "TEST" }; clicks++; marked.add(r.id); return { ok: true }; },
    advanceOrSubmitBatch: async submit => {
      if (!submit) return { action: "submit-paused" };
      if (!submitConfirmed) return { action: "submit", submitted: false };
      assert.equal(marked.has(`${batch}:0`) && marked.has(`${batch}:1`), true);
      batch++; loaded = false;
      return { action: "submit", submitted: true };
    }
  };
  const options = {
    adapter, settings: { batchLimit: limit, autoSubmitBatches: autoSubmit, maxRetries: 2 },
    shouldStop: () => stopped, waitWhilePaused: async () => {}, delay: async () => {},
    log: (...args) => events.push(args), onAction: () => {}, onFailure: () => {},
    onBatch: n => { if (n === stopAfter) stopped = true; }
  };
  return { options, events, stats: () => ({ batch, clicks, loadClicks, attempts }) };
}
test("Fast Verify automatically loads and submits successive batches with no audio/model", async () => {
  const f = fixture({ limit: 2 });
  await runFastSwecha(f.options);
  assert.deepEqual(f.stats(), { batch: 2, clicks: 4, loadClicks: 2, attempts: 4 });
  assert.ok(f.events.some(e => e[1] === "Completed"));
});
test("Unlimited mode continues until Stop", async () => {
  const f = fixture({ stopAfter: 3 });
  await runFastSwecha(f.options);
  assert.deepEqual(f.stats(), { batch: 3, clicks: 6, loadClicks: 3, attempts: 6 });
});
test("Fast Verify leaves unconfirmed Yes and unconfirmed submit untouched after bounded retries", async () => {
  const a = fixture({ fail: true }); await runFastSwecha(a.options);
  assert.equal(a.stats().batch, 0); assert.equal(a.stats().attempts, 5);
  const b = fixture({ submitConfirmed: false }); await runFastSwecha(b.options);
  assert.equal(b.stats().batch, 0); assert.equal(b.stats().loadClicks, 1);
});
test("Disabling auto-submit marks records but does not submit", async () => {
  const f = fixture({ autoSubmit: false }); await runFastSwecha(f.options);
  assert.equal(f.stats().batch, 0); assert.equal(f.stats().clicks, 2);
});
test("Waits for a new batch even if the page says no records yet", async () => {
  let checks = 0, loads = 0;
  const adapter = { getAuthStatus: async () => ({ authenticated: true, cardCount: ++checks > 2 ? 1 : 0, noRecords: checks <= 2, hasLoadBtn: checks === 2 }), clickLoadBatch: async () => { loads++; return true; } };
  assert.equal(await waitForBatchRecords(adapter, { shouldStop: () => false, waitWhilePaused: async () => {}, log: () => {}, delay: async () => {} }), true);
  assert.equal(loads, 1);
});
test("Accuracy routes mismatches and uncertain speech to No → Skip → Other, not technical errors", () => {
  for (const action of ["no", "unresolved"]) assert.deepEqual(routeAccuracyDecision({ action }, "swecha"), { action: "skip", skipReason: "other" });
  for (const reason of ["silent", "music", "noisy"]) assert.deepEqual(routeAccuracyDecision({ action: "skip", skipReason: reason }, "swecha"), { action: "skip", skipReason: reason });
  assert.equal(routeAccuracyDecision({ action: "error" }, "swecha").action, "error");
  assert.equal(routeAccuracyDecision({ action: "no" }, "local-files").action, "no");
  assert.equal(routeAccuracyDecision({ action: "no" }, "swecha", false).action, "unresolved");
});
test("Batch settings default to unlimited, auto-submit and Fast Verify", () => {
  const settings = sanitizeSettings({});
  assert.equal(settings.defaultVerificationMode, "fast-verify"); assert.equal(settings.autoSubmitBatches, true);
  assert.equal(settings.batchLimit, 0); assert.equal(sanitizeSettings({ batchLimit: 3.8 }).batchLimit, 3);
  assert.equal(reachedBatchLimit(0, 100000), false); assert.equal(reachedBatchLimit(3, 3), true);
});

test("Clicks all five visible cards before waiting for delayed UI acceptance", async () => {
  let clock = 0, clicks = 0, reported = 0, submitted = 0;
  const adapter = {
    ensureLoaded: async () => {},
    getAuthStatus: async () => ({ authenticated: true, cardCount: 5, pendingCardCount: clock >= 400 ? 0 : 5 }),
    discoverRecords: async () => Array.from({length:5}, (_, idx) => ({ id: String(idx), idx, source: clock >= 400 ? "" : "text", processed: clock >= 400 })),
    applyFastYes: async () => { clicks++; return { pending: true, ok: false }; },
    advanceOrSubmitBatch: async () => { assert.equal(reported, 5); submitted++; return { action: "submit", submitted: true }; }
  };
  await runFastSwecha({ adapter, settings: { batchLimit: 1, autoSubmitBatches: true, maxRetries: 2 }, shouldStop: () => false, waitWhilePaused: async () => {}, now: () => clock, delay: async ms => { assert.equal(clicks,5); clock += ms; }, log: () => {}, onAction: () => reported++, onFailure: () => assert.fail("No timeout expected"), onBatch: () => {} });
  assert.equal(submitted, 1); assert.equal(clicks, 5); assert.equal(reported, 5);
});
test("Both modes wait for new pending cards, not the stale processed cards after a submit", async () => {
  let clock = 0, loads = 0;
  const adapter = {
    getAuthStatus: async () => ({ authenticated: true, cardCount: 5, pendingCardCount: loads && clock >= 5000 ? 5 : 0, hasLoadBtn: !loads && clock >= 3000, isBusy: false }),
    clickLoadBatch: async () => { loads++; return true; }
  };
  assert.equal(await waitForBatchRecords(adapter, { afterSubmit: true, now: () => clock, shouldStop: () => false, waitWhilePaused: async () => {}, log: () => {}, delay: async ms => clock += ms }), true);
  assert.equal(loads, 1); assert.ok(clock >= 5000);
});
test("Completed stale portal refreshes only after confirmed submission when no load button appears", async () => {
  let clock = 0, reloads = 0;
  const adapter = {
    getAuthStatus: async () => ({ authenticated: true, cardCount: 5, pendingCardCount: reloads ? 5 : 0, hasLoadBtn: false, isBusy: false }),
    refreshAfterSubmit: async () => { reloads++; }
  };
  assert.equal(await waitForBatchRecords(adapter, { afterSubmit: true, now: () => clock, shouldStop: () => false, waitWhilePaused: async () => {}, log: () => {}, delay: async ms => clock += ms }), true);
  assert.equal(reloads, 1); assert.ok(clock >= 1500);
});

test("Both modes immediately accept pending cards even when a spinner and load button remain visible", async () => {
  let polls = 0;
  const adapter = {
    getAuthStatus: async () => { polls++; return { authenticated: true, cardCount: 5, pendingCardCount: 5, batchKey: "reused", isBusy: true, hasLoadBtn: true }; },
    clickLoadBatch: async () => assert.fail("Must not reload an available batch"),
    refreshAfterSubmit: async () => assert.fail("Must not refresh an available batch")
  };
  assert.equal(await waitForBatchRecords(adapter, { afterSubmit: true, previousBatchKey: "reused", shouldStop: () => false, waitWhilePaused: async () => {}, log: () => {}, delay: async () => assert.fail("Must not wait when records are ready") }), true);
  assert.equal(polls, 1);
});

test("Fast Verify continues through immediately available batches reusing card IDs", async () => {
  let batches = 0, clicks = 0;
  const marked = new Set();
  const adapter = {
    ensureLoaded: async () => {},
    getAuthStatus: async () => ({ authenticated: true, cardCount: 2, pendingCardCount: 2 - marked.size, batchKey: "same", isBusy: true, hasLoadBtn: true }),
    discoverRecords: async () => [0, 1].map(idx => ({ id: String(idx), idx, processed: marked.has(idx), source: "text" })),
    applyFastYes: async r => { marked.add(r.idx); clicks++; return { ok: true }; },
    advanceOrSubmitBatch: async () => { assert.equal(marked.size, 2); marked.clear(); batches++; return { action: "submit", submitted: true, previousBatchKey: "same" }; },
    clickLoadBatch: async () => assert.fail("Must not load over visible cards"),
    refreshAfterSubmit: async () => assert.fail("Must not refresh visible cards")
  };
  await runFastSwecha({ adapter, settings: { batchLimit: 3, autoSubmitBatches: true, maxRetries: 2 }, shouldStop: () => false, waitWhilePaused: async () => {}, log: () => {}, onAction: () => {}, onFailure: () => assert.fail("Unexpected failure"), onBatch: () => {}, delay: async () => assert.fail("No waiting needed") });
  assert.equal(batches, 3);
  assert.equal(clicks, 6);
});
