import { channels } from './ipc-channels.mjs';
import { compile } from './schemas/compile.mjs';
import { agentValidators } from './schemas/agent-channels.mjs';
import { controlValidators } from './schemas/control.mjs';
import { validators as projects } from './schemas/projects.mjs';
import { validators as machine } from './schemas/machine.mjs';
import { validators as agents } from './schemas/agents.mjs';
import { validators as sessions } from './schemas/sessions.mjs';
import { validators as devices } from './schemas/devices.mjs';
import { validators as inspector } from './schemas/inspector.mjs';

export { agentValidators, controlValidators };
// Unimplemented channels remain closed until their use cases define a payload.
const closed = compile({ type: 'object', additionalProperties: false });
export const validators = Object.assign(Object.fromEntries(channels.map(channel => [channel, closed])),
  projects, machine, agents, sessions, devices, inspector, controlValidators);
