// The connection with Claude and what it needs allowed.
import { compile } from '../shapes/compile.mjs';

export const validators = {};
const agent = { type: 'object', required: ['agent'], properties: { agent: { enum: ['claude'] } }, additionalProperties: false };
validators['agents.connect'] = compile(agent);
validators['agents.disconnect'] = compile(agent);
validators['agents.grant'] = compile({ type: 'object', required: ['id'], properties: { id: { enum: ['developer-tools', 'screen-recording'] } }, additionalProperties: false });
validators['agents.watch'] = compile({ type: 'object', required: ['on'], properties: { on: { type: 'boolean' }, platforms: { type: 'array', maxItems: 2, items: { enum: ['android', 'ios'] } } }, additionalProperties: false });
