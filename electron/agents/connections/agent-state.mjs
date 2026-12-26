// @ts-check
/** One state for every profile: all agree, or the one that needs action wins (`unknown` when a check ran out of time). @param {string[]} states */
export const jointState = states => states.every(state => state === states[0]) ? states[0]
  : states.includes('unknown') ? 'unknown' : states.includes('not-installed') ? 'not-installed' : 'outdated';

function configured(stdout) {
  const field = label => new RegExp(`^\\s*${label}:\\s*(.*)$`, 'm').exec(stdout)?.[1]?.trim();
  const env = Object.fromEntries([...stdout.matchAll(/^\s{4}([A-Z_][A-Z0-9_]*)=(.*)$/gm)].map(match => [match[1], match[2].trim()]));
  return { command: field('Command'), args: (field('Args') ?? '').split(' ').filter(Boolean), env };
}

/**
 * @param {'claude'} _agent @param {string} stdout @param {{ command: string, args: string[], env: Record<string, string> }} target
 */
export function connectionState(_agent, stdout, target) {
  let found;
  try { found = configured(stdout); } catch { return 'outdated'; }
  const same = found.command === target.command && found.args.join(' ') === target.args.join(' ') && found.env.MR_DATA_DIR === target.env.MR_DATA_DIR;
  return same ? 'connected' : 'outdated';
}
