import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { channels } from '../../../../../electron/ipc/channels/ipc-channels.mjs';
import { agentValidators, controlValidators, validators } from '../../../../../electron/ipc/validation/ipc-schemas.mjs';
import { CLI_HELP } from '../../../../../src/entrypoints/cli/arguments/help.constants.mjs';
import { callTimeout, tools } from '../../../../../src/mcp.mjs';

const SNAPSHOT = new URL('../../../../fixtures/surface/public-surface.json', import.meta.url);
const byKey = entries => Object.fromEntries(entries.sort(([left], [right]) => left < right ? -1 : 1));
const schemasOf = group => byKey(Object.entries(group).map(([channel, validate]) => [channel, validate.schema ?? 'function']));

/** What the window, the agent and the terminal can see: a refactor changes none of it. A deliberate change is recorded with MR_UPDATE_SURFACE=1. */
test('a superfície pública (canais, schemas, prazos, ferramentas MCP e ajuda da CLI) é a registrada', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const surface = JSON.parse(JSON.stringify({
    channels: [...channels].sort(),
    windowSchemas: schemasOf(validators),
    agentSchemas: schemasOf(agentValidators),
    controlSchemas: schemasOf(controlValidators),
    callTimeouts: byKey(channels.map(channel => [channel, callTimeout(channel)])),
    tools: byKey(tools.map(({ name, ...tool }) => [name, tool])),
    cliHelp: CLI_HELP,
  }));
  if (process.env.MR_UPDATE_SURFACE === '1') await writeFile(SNAPSHOT, `${JSON.stringify(surface, null, 1)}\n`);
  assert.deepEqual(surface, JSON.parse(await readFile(SNAPSHOT, 'utf8')));
});

test('todo schema compila, mesmo compilado só no primeiro pedido', () => {
  for (const group of [validators, agentValidators, controlValidators]) for (const [channel, validate] of Object.entries(group)) assert.equal(typeof validate({}), 'boolean', channel);
});
