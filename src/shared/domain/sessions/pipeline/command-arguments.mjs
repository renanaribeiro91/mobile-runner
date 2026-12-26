import { RunnerError } from '../../errors/errors.mjs';
import { VARIABLE, PORT_VARIABLES } from './command-arguments.constants.mjs';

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

/** A start command that takes no port from the Runner listens on the port the project declares, so that port is never swapped. */
export const hasFixedPort = command => Array.isArray(command) && !contractVariableNames(command).some(name => PORT_VARIABLES.includes(name));

/** A command as people read it; arguments with spaces or quotes are quoted. */
export const commandText = argv => argv.map(arg => /[\s"']/.test(arg) ? `"${arg.replace(/["\\]/g, '\\$&')}"` : arg).join(' ');
