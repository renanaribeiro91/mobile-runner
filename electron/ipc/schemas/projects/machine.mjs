// This computer: disk, tools, variables, settings, ports and updates.
import { compile } from '../shapes/compile.mjs';
import { sessionIntent } from '../shapes/shapes.mjs';
import { REMOVABLE_GROUPS } from '../../../../src/shared/domain/values/size/disk-groups.constants.mjs';
import { installableIds, licensedIds } from '../../../../src/shared/domain/devices/installable-tools.mjs';

export const validators = {};
validators['cache.estimate'] = compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true } }, additionalProperties: false });
validators['files.reveal'] = compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 } }, additionalProperties: false });
validators['cache.prune'] = compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true } }, additionalProperties: false });
validators['doctor.install'] = compile({ type: 'object', required: ['id'], properties: {
  id: { enum: installableIds },
  version: { type: 'string', pattern: '^[0-9]+(\\.[0-9]+\\.[0-9]+)?$', maxLength: 30 },
  action: { enum: ['start', 'cancel'] },
  wait: { type: 'boolean' },
  acceptLicenses: { type: 'boolean' },
  apiLevel: { type: 'integer', minimum: 21, maximum: 99 },
  buildTools: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+(-rc[0-9]+)?$', maxLength: 20 },
}, additionalProperties: false,
  not: { required: ['id'], properties: { id: { enum: licensedIds } },
    not: { anyOf: [{ required: ['acceptLicenses'], properties: { acceptLicenses: { const: true } } }, { required: ['action'], properties: { action: { const: 'cancel' } } }] } } });
validators['doctor.updates'] = compile({ type: 'object', properties: { fresh: { type: 'boolean' } }, additionalProperties: false });
validators['secrets.set'] = compile({ type: 'object', required: ['scope', 'key', 'value'], properties: { scope: { type: 'string', maxLength: 128 }, key: { type: 'string', maxLength: 128 }, value: { type: 'string', minLength: 1, maxLength: 65536 } }, additionalProperties: false });
validators['secrets.status'] = compile({ oneOf: [
  { type: 'object', required: ['scope'], properties: { scope: { type: 'string', maxLength: 128 } }, additionalProperties: false },
  { type: 'object', required: ['repositoryId', 'stage', 'platform', 'variant'], properties: { repositoryId: { type: 'string', maxLength: 128 }, stage: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,30}$' }, platform: { enum: ['web', 'android', 'ios'] }, variant: { type: 'string', maxLength: 128 } }, additionalProperties: false },
] });
validators['settings.set'] = compile({ type: 'object', properties: { registryUrl: { type: ['string', 'null'], maxLength: 2048 }, remoteHostAllowlist: { type: 'array', maxItems: 256, items: { type: 'string', maxLength: 253 } }, logMaxBytes: { type: 'integer', minimum: 1 }, iosSigningTeam: { type: ['string', 'null'], pattern: '^[A-Z0-9]{10}$' }, agentMayAct: { type: 'boolean' } }, additionalProperties: false });
validators['settings.get'] = compile({ type: 'object', properties: { signingTeams: { type: 'boolean' } }, additionalProperties: false });
const envFileTarget = { repositoryId: sessionIntent.properties.repositoryId, stage: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,30}$' }, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref };
validators['secrets.importEnv'] = compile({ type: 'object', required: ['repositoryId', 'stage', 'sourceMode', 'path'], additionalProperties: false,
  properties: { ...envFileTarget, path: { type: 'string', minLength: 1, maxLength: 4096 } } });
validators['secrets.exportEnv'] = compile({ type: 'object', required: ['repositoryId', 'stage', 'sourceMode'], additionalProperties: false, properties: envFileTarget });
validators['secrets.reveal'] = compile({ type: 'object', required: ['scope', 'key'], properties: { scope: { type: 'string', maxLength: 128 }, key: { type: 'string', maxLength: 128 } }, additionalProperties: false });
validators['task.done'] = payload => !!payload && typeof payload === 'object' && typeof payload.id === 'string' && /^[0-9a-f-]{36}$/.test(payload.id) && typeof payload.ok === 'boolean' && (payload.code === undefined || /^[A-Z][A-Z0-9_]{2,79}$/.test(payload.code));
validators['files.pick'] = compile({ type: 'object', properties: { kind: { enum: ['file', 'directory'] }, extensions: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', pattern: '^[a-z0-9]{1,8}$' } } }, additionalProperties: false });
validators['process.stopPortOwner'] = compile({ type: 'object', required: ['port', 'pid'], properties: { port: { type: 'integer', minimum: 1, maximum: 65535 }, pid: { type: 'integer', minimum: 2 } }, additionalProperties: false });
validators['update.prepare'] = compile({ type: 'object', required: ['version'], additionalProperties: false, properties: { version: { type: 'string', pattern: '^\\d{1,5}\\.\\d{1,5}\\.\\d{1,5}$' } } });
