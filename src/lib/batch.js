'use strict';

const { withFloodWait, sleep } = require('./flood');
const { shortError } = require('./format');

let cancelRequested = false;

function requestCancel() {
  cancelRequested = true;
}

function resetCancel() {
  cancelRequested = false;
}

function isCancelled() {
  return cancelRequested;
}

/**
 * Sequentially run an action over items with anti-flood pacing, per-item error
 * isolation and optional progress callbacks.
 *
 * Returns { total, ok, failed, errors, aborted, abortedReason }.
 */
async function runBatch({
  items,
  actionDelayMs = 1200,
  maxFloodRetries = 3,
  maxFloodWaitSeconds = 300,
  onItem,
  onFlood,
  onProgress,
  progressEvery = 10,
}) {
  resetCancel();
  const summary = {
    total: items.length,
    ok: 0,
    failed: 0,
    errors: [],
    aborted: false,
    abortedReason: null,
  };

  for (let i = 0; i < items.length; i += 1) {
    if (cancelRequested) {
      summary.aborted = true;
      summary.abortedReason = 'لغو توسط کاربر (.stop)';
      break;
    }
    try {
      await withFloodWait(() => onItem(items[i], i), {
        maxRetries: maxFloodRetries,
        maxWaitSeconds: maxFloodWaitSeconds,
        onFlood,
      });
      summary.ok += 1;
    } catch (err) {
      summary.failed += 1;
      if (summary.errors.length < 5) summary.errors.push(shortError(err));
      if (err && err.fatal) {
        summary.aborted = true;
        summary.abortedReason = shortError(err);
        break;
      }
    }

    if (typeof onProgress === 'function' && (i + 1) % progressEvery === 0) {
      try {
        await onProgress(i + 1, summary);
      } catch {
        // progress updates must never break the batch
      }
    }

    if (actionDelayMs > 0 && i < items.length - 1) {
      await sleep(actionDelayMs);
    }
  }

  return summary;
}

module.exports = { runBatch, requestCancel, resetCancel, isCancelled };
