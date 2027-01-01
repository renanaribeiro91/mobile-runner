// Phones, emulators, Simulators and the live screen.
import { compile } from '../shapes/compile.mjs';
import { sessionId, pixel } from '../shapes/shapes.mjs';
import { devicePattern } from '../../validation/ipc-schemas.constants.mjs';

export const validators = {};
validators['devices.watch'] = compile({ type: 'object', required: ['on'], properties: { on: { type: 'boolean' }, platforms: { type: 'array', maxItems: 2, items: { enum: ['android', 'ios'] } } }, additionalProperties: false });
validators['devices.list'] = compile({ type: 'object', required: ['platform'], properties: { platform: { enum: ['android', 'ios'] } }, additionalProperties: false });
validators['device.view'] = compile({ type: 'object', required: ['platform', 'device', 'action'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: devicePattern }, action: { const: 'screenshot' } }, additionalProperties: false });
const phoneId = { type: 'string', pattern: devicePattern };
// The live picture belongs to a session or, in Espelhamento, to a phone with none.
validators['device.stream'] = compile({ type: 'object', required: ['action'], oneOf: [{ required: ['sessionId'] }, { required: ['deviceId'] }], properties: { sessionId, deviceId: phoneId, action: { enum: ['start', 'stop'] }, retry: { type: 'boolean' } }, additionalProperties: false });
validators['devices.pair'] = compile({ type: 'object', required: ['code'], properties: { code: { type: 'string', pattern: '^[0-9]{6}$' } }, additionalProperties: false });
validators['devices.nearby'] = compile({ type: 'object', properties: {}, additionalProperties: false });
validators['mirror.expect'] = compile({ type: 'object', required: ['on'], properties: { on: { type: 'boolean' } }, additionalProperties: false });
validators['mirror.forget'] = compile({ type: 'object', required: ['deviceId'], properties: { deviceId: phoneId }, additionalProperties: false });
validators['mirror.phones'] = compile({ type: 'object', properties: { look: { type: 'boolean' } }, additionalProperties: false });
validators['device.location'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.viewport'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, reset: { type: 'boolean' }, window: { enum: ['maximize', 'restore'] }, params: { type: 'object' } }, additionalProperties: false });
validators['device.touch'] = compile({ type: 'object', required: ['sessionId', 'phase', 'x', 'y'], properties: { sessionId, phase: { enum: ['down', 'move', 'up', 'cancel'] }, x: pixel, y: pixel }, additionalProperties: false });
validators['device.powerOff'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.closeOutside'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, restart: { type: 'boolean' } }, additionalProperties: false });
validators['device.restartDevice'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.startOver'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.openOutside'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, restart: { type: 'boolean' } }, additionalProperties: false });
const choiceId = { type: 'string', pattern: '^[A-Za-z0-9._;() -]{1,128}$' };
validators['devices.models'] = validators['devices.list'];
validators['devices.create'] = compile({ type: 'object', required: ['platform', 'model', 'system'], properties: { platform: { enum: ['android', 'ios'] }, model: choiceId, system: choiceId }, additionalProperties: false });
validators['devices.delete'] = compile({ type: 'object', required: ['platform', 'device'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: devicePattern } }, additionalProperties: false });
validators['device.approve'] = compile({ type: 'object', required: ['id', 'allow'], properties: { sessionId, id: { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' }, allow: { type: 'boolean' } }, additionalProperties: false });
// The person's choice for the agent: only the window has it, so it is not part of the set the agent shares.
validators['device.agentControl'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, allowed: { type: 'boolean' } }, additionalProperties: false });
