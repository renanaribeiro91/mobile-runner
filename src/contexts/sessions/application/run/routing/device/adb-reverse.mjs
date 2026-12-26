/** The `adb reverse` ports a session holds, kept applied for as long as it holds them. */
export function createAdbReverse({ devices, reverseKeepMs }) {
  /** A route over `adb reverse` dies with the connection (cable, emulator restart, wireless debugging): each one the session holds is applied again, which is the only way the app reaches this Mac after a reconnect. */
  async function reverse(entry, deviceId, port) {
    const undo = await devices.reversePort(deviceId, port);
    (entry.reversed ??= new Map()).set(port, deviceId);
    entry.reverseKeeper ??= setInterval(() => void keepReversed(entry).catch(() => {}), reverseKeepMs).unref();
    return async () => {
      entry.reversed?.delete(port);
      if (!entry.reversed?.size) { clearInterval(entry.reverseKeeper); entry.reverseKeeper = null; }
      await undo();
    };
  }

  /** A connection that blinked for less than the app's monitor sees drops the routes and tells nobody: the ones missing are put back. */
  async function keepReversed(entry) {
    for (const deviceId of new Set(entry.reversed.values())) {
      const open = await devices.reversedPorts?.(deviceId);
      if (!open) continue;
      for (const [port, id] of entry.reversed) if (id === deviceId && !open.includes(port)) await devices.reversePort(deviceId, port);
    }
  }

  async function reapply(entry) {
    for (const [port, deviceId] of entry.reversed ?? []) await devices.reversePort(deviceId, port).catch(() => {});
  }

  return { reverse, reapply };
}
