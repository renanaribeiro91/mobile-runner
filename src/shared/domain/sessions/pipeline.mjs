import { RunnerError } from '../errors/errors.mjs';

const VARIABLE = /\$\{(\w+)\}/g;

/** Replaces each ${NAME} the Runner knows; a name it does not know stays as written. */
export const expandArguments = (argv, variables = {}) =>
  argv.map(arg => arg.replace(VARIABLE, (match, name) => variables[name] ?? match));

/** The arguments a process receives: a ${NAME} still there means the contract validation missed it. */
export function expandForSpawn(argv, variables) {
  const expanded = expandArguments(argv, variables);
  const left = contractVariableNames(expanded)[0];
  if (left) throw new RunnerError('PROJECT_CONTRACT_INVALID', { field: `\${${left}}`, problem: 'não é uma variável conhecida', fix: 'Em args só valem ${PORT} e ${HOST}.' });
  return expanded;
}

/** The ${NAME} variables the arguments use, without repeats. */
export const contractVariableNames = argv => [...new Set(argv.flatMap(arg => [...arg.matchAll(VARIABLE)].map(match => match[1])))];

const PORT_VARIABLES = ['PORT', 'MR_PORT', 'MR_PUBLIC_URL'];

/** A start command that takes no port from the Runner listens on the port the project declares, so that port is never swapped. */
export const hasFixedPort = command => Array.isArray(command) && !contractVariableNames(command).some(name => PORT_VARIABLES.includes(name));

/**
 * Which Android flavor or iOS scheme an environment builds, and whether the person must choose:
 * only when the project has several and none can be decided (by name, by the registration map, or "App").
 */
export function nativeChoice(platform, environment, { flavors = [], schemes = [], chosen, mapped } = {}) {
  if (platform === 'android' && flavors.length) {
    const effective = chosen ?? mapped ?? flavors.find(name => name.toLowerCase() === environment);
    return { kind: 'flavor', options: flavors, chosen: flavors.includes(effective) ? effective : undefined, needed: !flavors.includes(effective) };
  }
  if (platform === 'ios' && schemes.length > 1) {
    const effective = chosen ?? (schemes.includes('App') ? 'App' : undefined);
    return { kind: 'scheme', options: schemes, chosen: schemes.includes(effective) ? effective : undefined, needed: !schemes.includes(effective) };
  }
  return null;
}

/** A command as people read it; arguments with spaces or quotes are quoted. */
export const commandText = argv => argv.map(arg => /[\s"']/.test(arg) ? `"${arg.replace(/["\\]/g, '\\$&')}"` : arg).join(' ');

/** The native preparation when the project declares no steps: its own build script, then Capacitor copy and update (never `cap sync` hooks). */
export function defaultNativeSteps(platform, scripts = {}) {
  return [...(typeof scripts.build === 'string' ? [['npm', 'run', 'build']] : []), ['npx', 'cap', 'copy', platform], ['npx', 'cap', 'update', platform]];
}
