let tail = Promise.resolve();

/** One dependency install at a time in this process. Cancelling while waiting leaves the queue at once, and those behind still wait for the ones ahead. */
export function queueInstall(signal, run) {
  const previous = tail;
  const turn = new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    previous.then(() => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else resolve();
    });
  });
  const operation = turn.then(run);
  tail = Promise.allSettled([previous, operation]).then(() => {});
  return operation;
}
