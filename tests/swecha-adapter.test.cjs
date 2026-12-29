const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { SwechaAdapter } = require("../electron/adapters/swecha-adapter.cjs");

function mockAdapter({ confirmNo = true, confirmSubmit = true, confirmYes = true, removeMediaWhenProcessed = false, reuseBatch = false } = {}) {
  let processed = false;
  let noClicks = 0;
  let yesClicks = 0;
  let submitClicks = 0;
  let cards = true;
  const body = { innerText: "" };
  const record = { idx: 0, source: "Expected", audioSrc: "https://example.invalid/clip.wav" };
  const yes = { innerText: "Yes", disabled: false, click() { yesClicks++; if (confirmYes) processed = true; } };
  const no = { innerText: "No", disabled: false, click() { noClicks++; if (confirmNo) processed = true; } };
  const submit = { innerText: "Submit all", disabled: false, click() { submitClicks++; submit.disabled = true; if (confirmSubmit) { if (reuseBatch) processed = false; else { body.innerText = "Batch submitted successfully!"; cards = false; } } } };
  const card = { innerText: "Expected", getAttribute: name => name === "data-testid" ? "record-card-0" : null, querySelector(selector) {
    if (selector === "audio") return processed && removeMediaWhenProcessed ? null : { src: record.audioSrc };
    if (selector.includes("source-sentence-")) return processed && removeMediaWhenProcessed ? null : { innerText: record.source };
    if (selector.includes("record-progress-")) return { innerText: processed ? "1 / 1 actioned" : "0 / 1 actioned" };
    if (selector.includes("record-processed-")) return processed ? {} : null;
    return null;
  }, querySelectorAll(selector) { return selector === "button" ? [no, yes] : []; } };
  const document = { body, querySelector(sel) { return cards && sel.includes("record-card-") ? card : null; },
    querySelectorAll(sel) { if (sel === "button") return [submit]; if (sel.includes("record-card-")) return cards ? [card] : []; return []; } };
  const adapter = new SwechaAdapter();
  adapter.evalDom = async (code) => vm.runInNewContext(code, {
    document, location: { pathname: "/tools/audio-proofreading" }, MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: fn => setTimeout(fn, 0), clearTimeout, Promise
  });
  return { adapter, record, noClicks: () => noClicks, yesClicks: () => yesClicks, submitClicks: () => submitClicks };
}
test("Swecha clicks No and requires a confirmed record action", async () => {
  const { adapter, record, noClicks } = mockAdapter();
  const result = await adapter.applyDecision(record, { action: "no", correctedTranscript: "Different" });
  assert.equal(result.ok, true);
  assert.equal(noClicks(), 1);
});
test("Swecha leaves an unconfirmed No action unresolved", async () => {
  const { adapter, record, noClicks } = mockAdapter({ confirmNo: false });
  const result = await adapter.applyDecision(record, { action: "no", correctedTranscript: "Different" });
  assert.equal(result.ok, false);
  assert.equal(noClicks(), 1);
});
test("Swecha rejects stale records before clicking No", async () => {
  const { adapter, record, noClicks } = mockAdapter();
  const result = await adapter.applyDecision({ ...record, source: "Wrong" }, { action: "no" });
  assert.equal(result.ok, false);
  assert.equal(noClicks(), 0);
});
test("Swecha does not treat a disabled Submit button as confirmation", async () => {
  const { adapter, submitClicks } = mockAdapter({ confirmSubmit: false });
  const result = await adapter.advanceOrSubmitBatch(true);
  assert.equal(result.submitted, false);
  assert.equal(submitClicks(), 1);
});
test("Swecha confirms a successful submit and respects disabled auto-submit", async () => {
  const { adapter, submitClicks } = mockAdapter();
  assert.equal((await adapter.advanceOrSubmitBatch(false)).action, "submit-paused");
  assert.equal(submitClicks(), 0);
  assert.equal((await adapter.advanceOrSubmitBatch(true)).submitted, true);
  assert.equal(submitClicks(), 1);
});

test("Swecha recognizes a fresh pending batch even if the portal reuses card identity and omits a toast", async () => {
  const { adapter, record, submitClicks } = mockAdapter({ reuseBatch: true });
  assert.equal((await adapter.getAuthStatus()).pendingCardCount, 1);
  assert.equal((await adapter.applyFastYes(record)).ok, true);
  assert.equal((await adapter.getAuthStatus()).pendingCardCount, 0);
  assert.equal((await adapter.advanceOrSubmitBatch(true)).submitted, true);
  assert.equal((await adapter.getAuthStatus()).pendingCardCount, 1);
  assert.equal(submitClicks(), 1);
});

test("Fast Yes is atomic, confirmed, and never double-clicks processed cards", async () => {
  const { adapter, record, yesClicks } = mockAdapter();
  assert.equal((await adapter.applyFastYes(record)).ok, true);
  assert.equal((await adapter.applyFastYes(record)).alreadyProcessed, true);
  assert.equal(yesClicks(), 1);
});
test("Fast Yes refuses stale cards and requires confirmation", async () => {
  const { adapter, record, yesClicks } = mockAdapter({ confirmYes: false });
  assert.equal((await adapter.applyFastYes({ ...record, source: "wrong" })).error, "STALE_RECORD_IDENTITY");
  assert.equal((await adapter.applyFastYes(record)).ok, false);
  assert.equal(yesClicks(), 1);
});

test("Fast Yes confirms immediately when the portal removes the audio and sentence after accepting Yes", async () => {
  const { adapter, record, yesClicks } = mockAdapter({ removeMediaWhenProcessed: true });
  const result = await adapter.applyFastYes(record);
  assert.equal(result.ok, true);
  assert.equal(yesClicks(), 1);
});
test("Fast Yes returns pending immediately without scheduling a 3.5 second wait", async () => {
  const { adapter, record } = mockAdapter({ confirmYes: false });
  const orig = adapter.evalDom.bind(adapter);
  adapter.evalDom = async code => { assert.equal(code.includes("3500"), false); return orig(code); };
  assert.equal((await adapter.applyFastYes(record)).pending, true);
});
