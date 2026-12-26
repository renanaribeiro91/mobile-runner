import { channels } from '../channels/ipc-channels.mjs';
import { compile } from '../schemas/shapes/compile.mjs';
import { agentValidators } from '../schemas/agents/agent-channels.mjs';
import { controlValidators } from '../schemas/agents/control.mjs';
import { validators as projects } from '../schemas/projects/projects.mjs';
import { validators as machine } from '../schemas/projects/machine.mjs';
import { validators as agents } from '../schemas/agents/agents.mjs';
import { validators as sessions } from '../schemas/sessions/sessions.mjs';
import { validators as devices } from '../schemas/devices/devices.mjs';
import { validators as inspector } from '../schemas/devices/inspector.mjs';

export { agentValidators, controlValidators };
// Unimplemented channels remain closed until their use cases define a payload.
const closed = compile({ type: 'object', additionalProperties: false });
export const validators = Object.assign(Object.fromEntries(channels.map(channel => [channel, closed])),
  projects, machine, agents, sessions, devices, inspector, controlValidators);
