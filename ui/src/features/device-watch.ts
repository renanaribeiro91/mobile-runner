const callbacks = new Set<() => void>();
let stopListening: (() => void) | undefined;

/** Tells the screen when a device is plugged in or out; the core watches only while some screen asks. @returns the way to stop asking */
export function watchDevices(callback: () => void) {
  callbacks.add(callback);
  if (callbacks.size === 1) {
    stopListening = window.runner.on(message => { if (message.event === 'devices.changed') for (const item of callbacks) item(); });
    void window.runner.invoke('devices.watch', { on: true }).catch(() => {});
  }
  return () => {
    callbacks.delete(callback);
    if (callbacks.size) return;
    stopListening?.(); stopListening = undefined;
    void window.runner.invoke('devices.watch', { on: false }).catch(() => {});
  };
}
