/** Restarting the device, starting the app over and moving it to another network all end in one install and launch, so only one runs at a time: a second request of the same kind joins the one in progress, another kind waits its turn. */
export function exclusive(entry, kind, work) {
  const running = entry.deviceWork;
  if (running?.kind === kind) return running.done;
  const done = (running ? running.done.catch(() => {}) : Promise.resolve()).then(work).finally(() => { if (entry.deviceWork?.done === done) entry.deviceWork = null; });
  entry.deviceWork = { kind, done };
  return done;
}
