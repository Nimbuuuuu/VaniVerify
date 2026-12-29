/** Swecha batch lifecycle. Fast Verify is deliberately model-free and does not inspect audio. */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function reachedBatchLimit(limit, completed) {
  return Number.isInteger(limit) && limit > 0 && completed >= limit;
}

/** After confirmed submission, processed cards from the old batch do NOT mean the next batch is ready. */
async function waitForBatchRecords(adapter, { shouldStop, waitWhilePaused, log, delay = sleep, diagnostic = false, afterSubmit = false, now = Date.now }) {
  let lastLoad = -Infinity;
  let lastRefresh = now();
  let refreshed = false;
  let waitingLogged = false;
  let polls = 0;
  while (!shouldStop()) {
    await waitWhilePaused();
    if (shouldStop()) return false;
    const auth = await adapter.getAuthStatus();
    if (!auth.authenticated) throw new Error("Please click Show Browser and sign in to Swecha first.");
    const pending = auth.pendingCardCount ?? auth.cardCount;
    if (!afterSubmit && (auth.cardCount > 0 || auth.submitReady)) return true;
    // Pending records are authoritative. Portal spinners, load controls and
    // reused card IDs can outlive the transition to a fully usable new batch.
    if (afterSubmit && auth.cardCount > 0 && pending > 0) {
      log(`Next batch ready (${pending} pending records).`, "Processing Batch");
      return true;
    }
    if (diagnostic) return false;
    if (auth.hasLoadBtn && !auth.isBusy && now() - lastLoad >= 1000) {
      lastLoad = now();
      lastRefresh = lastLoad;
      if (await adapter.clickLoadBatch()) log("Loading next batch...", "Loading Batch");
    } else if (afterSubmit && !auth.hasLoadBtn && typeof adapter.refreshAfterSubmit === "function" && now() - lastRefresh >= (auth.isBusy ? 30000 : refreshed ? 8000 : 1500)) {
      // Only refresh after confirmed submission, never discard decisions in an unfinished batch.
      lastRefresh = now();
      refreshed = true;
      log("Refreshing completed batch to request the next batch...", "Loading Batch");
      await adapter.refreshAfterSubmit();
    } else if (!waitingLogged) {
      log("Waiting for the next available batch...", "Waiting for Batch");
      waitingLogged = true;
    }
    await delay(polls++ < 30 ? 100 : 500);
  }
  return false;
}

async function runFastSwecha({ adapter, settings, shouldStop, waitWhilePaused, log, onAction, onFailure, onBatch, delay = sleep, now = Date.now }) {
  let completed = 0;
  let afterSubmit = false;
  const retries = new Map();
  const confirmed = new Set();
  const pendingClicks = new Map();
  await adapter.ensureLoaded();
  while (!shouldStop()) {
    if (!(await waitForBatchRecords(adapter, { shouldStop, waitWhilePaused, log, delay, afterSubmit, now }))) break;
    afterSubmit = false;
    const records = await adapter.discoverRecords();
    // Reconcile asynchronous UI updates, including cards whose audio/source has disappeared when actioned.
    for (const [key, item] of pendingClicks) {
      const current = records.find(r => r.idx === item.record.idx && (!r.source || r.source === item.record.source));
      if (current?.processed) {
        pendingClicks.delete(key);
        confirmed.add(current.id);
        confirmed.add(key);
        onAction(item.record, Math.max(0, now() - item.started));
      }
    }
    for (const record of records) {
      await waitWhilePaused();
      if (shouldStop()) return;
      if (record.processed || confirmed.has(record.id)) continue;
      // A pending click is not a failure and must not be repeated while React/API updates are settling.
      const pending = [...pendingClicks.entries()].find(([, p]) => p.record.idx === record.idx && p.record.source === record.source);
      if (pending) {
        if (now() - pending[1].started < 2000) continue;
        pendingClicks.delete(pending[0]);
        const attempts = (retries.get(record.id) || 0) + 1;
        retries.set(record.id, attempts);
        onFailure(record, "YES_CONFIRMATION_TIMEOUT");
        if (attempts > settings.maxRetries) {
          log("Yes could not be confirmed after retries. Batch left unsubmitted.", "Stopped");
          return;
        }
      }
      const started = now();
      const result = await adapter.applyFastYes(record);
      if (result.pending) {
        pendingClicks.set(record.id, { record, started });
        continue;
      }
      if (!result.ok) {
        const attempts = (retries.get(record.id) || 0) + 1;
        retries.set(record.id, attempts);
        onFailure(record, result.error);
        if (attempts > settings.maxRetries) {
          log("Yes could not be confirmed after retries. Batch left unsubmitted.", "Stopped");
          return;
        }
        continue;
      }
      confirmed.add(record.id);
      if (!result.alreadyProcessed) onAction(record, Math.max(0, now() - started));
    }
    await waitWhilePaused();
    if (shouldStop()) return;
    if (records.some(r => !r.processed && !confirmed.has(r.id))) {
      const status = pendingClicks.size ? await adapter.getAuthStatus() : null;
      if (!status?.submitReady) { if (pendingClicks.size) await delay(40); continue; }
    }
    const step = await adapter.advanceOrSubmitBatch(settings.autoSubmitBatches);
    if (step.action === "submit") {
      if (!step.submitted) { log("Batch submission was not confirmed. Check the website.", "Stopped"); return; }
      // The portal accepted Submit All; pending clicks are settled at batch level.
      for (const item of pendingClicks.values()) onAction(item.record, Math.max(0, now() - item.started));
      completed++;
      onBatch(completed);
      if (reachedBatchLimit(settings.batchLimit, completed)) {
        log("Configured batch limit reached.", "Completed");
        return;
      }
      confirmed.clear();
      retries.clear();
      pendingClicks.clear();
      afterSubmit = true;
      continue;
    }
    if (step.action === "submit-paused") {
      log("Auto-submit disabled. Submit the batch on the website, then restart.", "Completed");
      return;
    }
    if (step.action === "waiting") await delay(200);
    if (step.action === "jumped") await delay(50);
  }
}

function routeAccuracyDecision(result, sourceId, autoMarkNo = true) {
  if (result.action === "no" || result.action === "unresolved") {
    if (!autoMarkNo) return { action: "unresolved", skipReason: null };
    if (sourceId === "swecha") return { action: "skip", skipReason: "other" };
    return { action: result.action === "no" ? "no" : "unresolved", skipReason: null };
  }
  return { action: result.action, skipReason: result.skipReason || null };
}

module.exports = { runFastSwecha, waitForBatchRecords, reachedBatchLimit, routeAccuracyDecision };
