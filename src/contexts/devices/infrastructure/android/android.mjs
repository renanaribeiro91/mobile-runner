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

/** The reason Android gives for the app's last crash, from `logcat -b crash`: the deepest "Caused by", without the package of the exception class. */
export function androidCrashCause(/** @type {string} */ logcat, /** @type {string} */ appId) {
  const lines = logcat.split(/\r?\n/).map(line => line.replace(/^.*?\bAndroidRuntime:\s?/, ''));
  const start = lines.findLastIndex((line, i) => line.startsWith('FATAL EXCEPTION') && lines[i + 1]?.startsWith(`Process: ${appId}, `));
  if (start < 0) return undefined;
  const block = [];
  for (const line of lines.slice(start + 2)) { if (line.startsWith('FATAL EXCEPTION')) break; block.push(line); }
  const reason = block.filter(line => line.startsWith('Caused by: ')).at(-1)?.slice('Caused by: '.length) ?? block[0];
  return reason?.trim().replace(/^(?:[a-z_$][\w$]*\.)+(?=[A-Z])/, '').slice(0, 200) || undefined;
}
