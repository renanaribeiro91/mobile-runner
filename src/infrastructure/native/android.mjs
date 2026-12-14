// @ts-check
/** One `adb devices` / `track-devices` line as serial and state. Linux prints "no permissions (...)" with spaces inside the state: the state is its leading words, not the first token. */
export function parseAdbLine(/** @type {string} */ line) {
  const found = /^(\S+)\s+(no permissions|\S+)/.exec(line.trim());
  return found ? { serial: found[1], state: found[2] } : null;
}

export function parseAdbDevices(output) {
  return output.split(/\r?\n/).slice(1).map(line => line.trim()).filter(line => parseAdbLine(line))
    .map(line => {
      const { serial: id, state } = /** @type {{ serial: string, state: string }} */ (parseAdbLine(line));
      // `adb devices -l` names the model with underscores for spaces.
      const model = /\bmodel:(\S+)/.exec(line)?.[1]?.replace(/_/g, ' ');
      return { id, state, attached: state === 'device', status: state === 'device' ? 'ATTACHED' : 'NOT_ATTACHED', ...(model ? { model } : {}) };
    });
}
