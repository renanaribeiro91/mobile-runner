import { requireCondition, RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { configurationCommands } from '../commands/configuration.commands.mjs';
import { machineCommands } from '../commands/machine.commands.mjs';
import { projectsCommands } from '../commands/projects.commands.mjs';
import { sessionsCommands } from '../commands/sessions.commands.mjs';

const commands = Object.assign(Object.create(null), machineCommands, projectsCommands, configurationCommands, sessionsCommands);

/** Runs one command of the terminal and answers with its result. */
export async function execute(command, options, context = {}) {
  requireCondition(options.install === undefined || command === 'doctor', 'ARGUMENT_INVALID');
  if (!commands[command]) throw new RunnerError('COMMAND_INVALID');
  return commands[command](options, context);
}
