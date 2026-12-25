import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { coreCommands } from '../commands/core.commands.mjs';
import { deviceControlCommands } from '../commands/devices/device-control.commands.mjs';
import { devicesCommands } from '../commands/devices/devices.commands.mjs';
import { diskCommands } from '../commands/disk.commands.mjs';
import { evidenceCommands } from '../commands/evidence.commands.mjs';
import { inspectorCommands } from '../commands/devices/inspector.commands.mjs';
import { installsCommands } from '../commands/installs.commands.mjs';
import { logsCommands } from '../commands/logs.commands.mjs';
import { prerequisitesCommands } from '../commands/prerequisites.commands.mjs';
import { projectsCommands } from '../commands/projects.commands.mjs';
import { sessionsCommands } from '../commands/sessions.commands.mjs';
import { settingsCommands } from '../commands/settings.commands.mjs';
import { updatesCommands } from '../commands/updates.commands.mjs';
import { WRITES } from './writes.constants.mjs';

export const commandTables = [prerequisitesCommands, diskCommands, projectsCommands, settingsCommands, installsCommands, devicesCommands, deviceControlCommands,
  inspectorCommands, evidenceCommands, logsCommands, sessionsCommands, updatesCommands, coreCommands];

/** Answers a command, whoever asks: the window ("person") or an agent. */
export function createRequestHandler(core) {
  const commands = Object.assign(Object.create(null), ...commandTables.map(table => table(core)));
  return async function handleRequest(channel, payload, by = 'person') {
    const command = commands[channel];
    if (!command) throw new RunnerError('COMMAND_INVALID');
    if (WRITES.has(channel)) {
      const error = await core.life.lock;
      if (error) throw error;
    }
    return command(payload, { by });
  };
}
