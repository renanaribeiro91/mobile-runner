// What an agent may send where the window's own schema is stricter or different: an agent never accepts a license itself, it repeats the code the person granted.
import { compile } from '../shapes/compile.mjs';
import { uuid, sessionId, sessionIntent, installPath } from '../shapes/shapes.mjs';
import { REMOVABLE_GROUPS } from '../../../../src/shared/domain/values/size/disk-groups.constants.mjs';
import { installableIds } from '../../../../src/shared/domain/devices/installable-tools.mjs';
import { devicePattern } from '../../validation/ipc-schemas.constants.mjs';
import { validators as devices } from '../devices/devices.mjs';

export const agentValidators = {
  'agents.call': compile({ type: 'object', required: ['sessionId', 'action'], additionalProperties: false,
    properties: { sessionId, action: { type: 'string', minLength: 1, maxLength: 80 }, call: { type: 'string', pattern: '^[A-Za-z0-9_.:-]{1,200}$' }, conversation: uuid, configDir: { type: 'string', maxLength: 4096 } } }),
  'agents.profile': compile({ type: 'object', required: ['configDir'], properties: { configDir: { type: 'string', maxLength: 4096 } }, additionalProperties: false }),
  'cache.prune': compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true, minItems: 1 }, confirm: uuid }, additionalProperties: false }),
  'session.remove': compile({ type: 'object', required: ['sessionIds'], properties: { sessionIds: { type: 'array', items: sessionId, minItems: 1, maxItems: 1000, uniqueItems: true }, confirm: uuid }, additionalProperties: false }),
  'device.startOver': compile({ type: 'object', required: ['sessionId'], properties: { sessionId, confirm: uuid }, additionalProperties: false }),
  'catalog.remove': compile({ type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 120 }, confirm: uuid }, additionalProperties: false }),
  'contract.save': compile({ type: 'object', required: ['repositoryId', 'sourceMode', 'contract'], additionalProperties: false,
    properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, contract: { type: 'object' }, confirm: uuid }, oneOf: sessionIntent.oneOf }),
  'process.stopPortOwner': compile({ type: 'object', required: ['port'], properties: { port: { type: 'integer', minimum: 1, maximum: 65535 }, confirm: uuid }, additionalProperties: false }),
  'session.share': compile({ type: 'object', required: ['sessionId', 'enabled'], properties: { sessionId, enabled: { type: 'boolean' }, confirm: uuid }, additionalProperties: false }),
  'update.apply': compile({ type: 'object', properties: { confirm: uuid }, additionalProperties: false }),
  'update.status': compile({ type: 'object', additionalProperties: false }),
  'mirror.phones': devices['mirror.phones'],
  'mirror.control': compile({ type: 'object', required: ['action'], properties: { action: { enum: ['show', 'hide', 'capture', 'record_start', 'record_stop'] }, device: { type: 'string', minLength: 1, maxLength: 128 } }, additionalProperties: false }),
  'device.view': compile({ type: 'object', required: ['platform', 'device', 'action'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: devicePattern }, action: { const: 'screenshot' } }, additionalProperties: false }),
  'inspector.sources': compile({ type: 'object', required: ['sessionId', 'action'], additionalProperties: false, properties: { sessionId, action: { enum: ['scripts', 'source', 'breakpoint_set', 'breakpoint_remove', 'pause', 'resume', 'step_over', 'step_into', 'step_out', 'evaluate'] },
    url: { type: 'string', minLength: 1, maxLength: 500 }, scriptId: { type: 'string', maxLength: 50 }, line: { type: 'integer', minimum: 1, maximum: 10000000 }, condition: { type: 'string', maxLength: 1000 }, breakpointId: { type: 'string', maxLength: 300 }, expression: { type: 'string', minLength: 1, maxLength: 5000 } } }),
  'inspector.dom': compile({ type: 'object', required: ['sessionId', 'selector'], additionalProperties: false, properties: { sessionId, selector: { type: 'string', minLength: 1, maxLength: 500 },
    properties: { type: 'array', maxItems: 40, items: { type: 'string', pattern: '^-{0,2}[a-z][a-z0-9-]{1,60}$' } }, limit: { type: 'integer', minimum: 1, maximum: 50 }, component: { type: 'boolean' } } }),
  'install.run': compile({ type: 'object', additionalProperties: false,
    properties: { intent: sessionIntent, path: installPath, device: { type: 'string', pattern: devicePattern }, androidUser: sessionIntent.properties.androidUser, confirm: uuid },
    oneOf: [{ required: ['intent'], not: { anyOf: [{ required: ['path'] }, { required: ['device'] }, { required: ['confirm'] }] } }, { required: ['path', 'device'], not: { required: ['intent'] } }] }),
  'doctor.install': compile({ type: 'object', required: ['id'], additionalProperties: false, properties: {
    id: { enum: installableIds },
    version: { type: 'string', pattern: '^[0-9]+(\\.[0-9]+\\.[0-9]+)?$', maxLength: 30 }, action: { enum: ['start', 'cancel'] }, wait: { type: 'boolean' }, confirm: uuid } }),
};
