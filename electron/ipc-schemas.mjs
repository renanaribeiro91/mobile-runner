import Ajv from 'ajv';
import { channels } from './ipc-channels.mjs';
import { ENVIRONMENT_KINDS } from '../src/contexts/devices/domain/device-ops.mjs';
import { REMOVABLE_GROUPS } from '../src/shared/domain/disk-groups.mjs';

// Unimplemented channels remain closed until their use cases define a payload.
const ajv = new Ajv();
export const validators = Object.fromEntries(channels.map(channel => [channel, ajv.compile({ type: 'object', additionalProperties: false })]));
validators['catalog.add'] = ajv.compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 }, app: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['projects.draft'] = ajv.compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 }, app: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['projects.inspect'] = ajv.compile({ type: 'object', required: ['path'], properties: {
  path: { type: 'string', minLength: 1, maxLength: 4096 }, ref: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[A-Za-z0-9][A-Za-z0-9._/-]*$' },
}, additionalProperties: false });
validators['cache.estimate'] = ajv.compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true } }, additionalProperties: false });
validators['files.reveal'] = ajv.compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 } }, additionalProperties: false });
validators['cache.prune'] = ajv.compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true } }, additionalProperties: false });
validators['catalog.remove'] = ajv.compile({ type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['doctor.install'] = ajv.compile({ type: 'object', required: ['id'], properties: {
  id: { enum: ['node', 'jdk', 'android-sdk', 'android-cmdline-tools', 'android-emulator', 'cocoapods', 'ios-simulator-runtime', 'git'] },
  version: { type: 'string', pattern: '^[0-9]+(\\.[0-9]+\\.[0-9]+)?$', maxLength: 30 },
  action: { enum: ['start', 'cancel'] },
  wait: { type: 'boolean' },
  acceptLicenses: { type: 'boolean' },
  apiLevel: { type: 'integer', minimum: 21, maximum: 99 },
  buildTools: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+(-rc[0-9]+)?$', maxLength: 20 },
}, additionalProperties: false,
  not: { required: ['id'], properties: { id: { enum: ['android-sdk', 'android-emulator'] } },
    not: { anyOf: [{ required: ['acceptLicenses'], properties: { acceptLicenses: { const: true } } }, { required: ['action'], properties: { action: { const: 'cancel' } } }] } } });
validators['secrets.set'] = ajv.compile({ type: 'object', required: ['scope', 'key', 'value'], properties: { scope: { type: 'string', maxLength: 128 }, key: { type: 'string', maxLength: 128 }, value: { type: 'string', minLength: 1, maxLength: 65536 } }, additionalProperties: false });
validators['secrets.status'] = ajv.compile({ oneOf: [
  { type: 'object', required: ['scope'], properties: { scope: { type: 'string', maxLength: 128 } }, additionalProperties: false },
  { type: 'object', required: ['repositoryId', 'stage', 'platform', 'variant'], properties: { repositoryId: { type: 'string', maxLength: 128 }, stage: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,30}$' }, platform: { enum: ['web', 'android', 'ios'] }, variant: { type: 'string', maxLength: 128 } }, additionalProperties: false },
] });
validators['settings.set'] = ajv.compile({ type: 'object', properties: { registryUrl: { type: ['string', 'null'], maxLength: 2048 }, remoteHostAllowlist: { type: 'array', maxItems: 256, items: { type: 'string', maxLength: 253 } }, logMaxBytes: { type: 'integer', minimum: 1 }, iosSigningTeam: { type: ['string', 'null'], pattern: '^[A-Z0-9]{10}$' }, agentMayAct: { type: 'boolean' } }, additionalProperties: false });
validators['settings.get'] = ajv.compile({ type: 'object', properties: { signingTeams: { type: 'boolean' } }, additionalProperties: false });

const sessionId = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
const sessionIntent = {
  type: 'object', required: ['repositoryId', 'stage', 'platform', 'variant'],
  properties: {
    repositoryId: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]*$' },
    stage: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,30}$' },
    platform: { enum: ['web', 'android', 'ios'] },
    variant: { type: 'string', maxLength: 128 },
    sourceMode: { enum: ['local', 'ref'] },
    ref: { type: 'string', minLength: 1, maxLength: 180, pattern: '^[a-zA-Z0-9][a-zA-Z0-9._/-]*$' },
    branchSide: { enum: ['local', 'remote'] },
    device: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' },
    androidUser: { type: 'string', pattern: '^(work|personal|[0-9]{1,5})$' },
    fresh: { type: 'boolean' },
    links: { type: 'array', minItems: 1, maxItems: 16, uniqueItems: true, items: { type: 'object', required: ['repositoryId', 'sourceMode'], additionalProperties: false,
      properties: { repositoryId: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]*$' }, sourceMode: { enum: ['local', 'ref'] }, ref: { type: 'string', minLength: 1, maxLength: 180, pattern: '^[a-zA-Z0-9][a-zA-Z0-9._/-]*$' } },
      oneOf: [{ not: { required: ['ref'] }, properties: { sourceMode: { const: 'local' } } }, { required: ['ref'], properties: { sourceMode: { const: 'ref' } } }] } },
  },
  oneOf: [
    { not: { required: ['ref'] }, properties: { sourceMode: { const: 'local' } } },
    { required: ['sourceMode', 'ref'], properties: { sourceMode: { const: 'ref' } } },
  ],
  additionalProperties: false,
};
const agent = { type: 'object', required: ['agent'], properties: { agent: { enum: ['claude'] } }, additionalProperties: false };
validators['agents.connect'] = ajv.compile(agent);
validators['agents.disconnect'] = ajv.compile(agent);
validators['agents.grant'] = ajv.compile({ type: 'object', required: ['id'], properties: { id: { enum: ['developer-tools', 'screen-recording'] } }, additionalProperties: false });
validators['agents.watch'] = ajv.compile({ type: 'object', required: ['on'], properties: { on: { type: 'boolean' }, platforms: { type: 'array', maxItems: 2, items: { enum: ['android', 'ios'] } } }, additionalProperties: false });
validators['session.plan'] = ajv.compile(sessionIntent);
validators['session.start'] = ajv.compile({ type: 'object', required: ['intent', 'planDigest'],
  properties: { intent: sessionIntent, planDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
  additionalProperties: false });
const devicePattern = '^[A-Za-z0-9._:-]{1,128}$';
const installPath = { type: 'string', minLength: 1, maxLength: 1024 };
validators['install.check'] = ajv.compile({ type: 'object', required: ['path', 'device'], properties: { path: installPath, device: { type: 'string', pattern: devicePattern } }, additionalProperties: false });
validators['install.run'] = ajv.compile({ type: 'object', additionalProperties: false,
  properties: { intent: sessionIntent, path: installPath, device: { type: 'string', pattern: devicePattern }, androidUser: sessionIntent.properties.androidUser },
  oneOf: [{ required: ['intent'], not: { anyOf: [{ required: ['path'] }, { required: ['device'] }] } }, { required: ['path', 'device'], not: { required: ['intent'] } }] });
validators['install.match'] = validators['install.run'];
validators['session.match'] = validators['session.plan'];
const operationId = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
validators['install.list'] = ajv.compile({ type: 'object', additionalProperties: false, properties: { operationId } });
validators['install.remove'] = ajv.compile({ type: 'object', required: ['operationIds'], additionalProperties: false, properties: { operationIds: { type: 'array', items: operationId, minItems: 1, maxItems: 100, uniqueItems: true } } });
validators['install.cancel'] = ajv.compile({ type: 'object', required: ['operationId'], additionalProperties: false, properties: { operationId } });
validators['devices.watch'] = ajv.compile({ type: 'object', required: ['on'], properties: { on: { type: 'boolean' }, platforms: { type: 'array', maxItems: 2, items: { enum: ['android', 'ios'] } } }, additionalProperties: false });
validators['session.linkable'] = ajv.compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref } });
validators['session.options'] = validators['session.linkable'];
validators['contract.read'] = ajv.compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, platformsOnly: { type: 'boolean' } } });
const envFileTarget = { repositoryId: sessionIntent.properties.repositoryId, stage: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,30}$' }, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref };
validators['secrets.importEnv'] = ajv.compile({ type: 'object', required: ['repositoryId', 'stage', 'sourceMode', 'path'], additionalProperties: false,
  properties: { ...envFileTarget, path: { type: 'string', minLength: 1, maxLength: 4096 } } });
validators['secrets.exportEnv'] = ajv.compile({ type: 'object', required: ['repositoryId', 'stage', 'sourceMode'], additionalProperties: false, properties: envFileTarget });
validators['secrets.reveal'] = ajv.compile({ type: 'object', required: ['scope', 'key'], properties: { scope: { type: 'string', maxLength: 128 }, key: { type: 'string', maxLength: 128 } }, additionalProperties: false });
validators['contract.save'] = ajv.compile({ type: 'object', required: ['repositoryId', 'sourceMode', 'contract'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, contract: { type: 'object' } },
  oneOf: sessionIntent.oneOf });
validators['git.branches'] = ajv.compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, find: { type: 'string', pattern: '^[a-fA-F0-9]{7,64}$' }, resolve: sessionIntent.properties.ref } });
validators['session.list'] = ajv.compile({ type: 'object', additionalProperties: false });
validators['devices.list'] = ajv.compile({ type: 'object', required: ['platform'], properties: { platform: { enum: ['android', 'ios'] } }, additionalProperties: false });
validators['artifact.reveal'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['artifact.screenshot'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.rerun'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.view'] = ajv.compile({ type: 'object', required: ['platform', 'device', 'action'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' }, action: { const: 'screenshot' } }, additionalProperties: false });
const phoneId = { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' };
// The live picture belongs to a session or, in Espelhamento, to a phone with none.
validators['device.stream'] = ajv.compile({ type: 'object', required: ['action'], oneOf: [{ required: ['sessionId'] }, { required: ['deviceId'] }], properties: { sessionId, deviceId: phoneId, action: { enum: ['start', 'stop'] }, retry: { type: 'boolean' } }, additionalProperties: false });
validators['task.done'] = payload => !!payload && typeof payload === 'object' && typeof payload.id === 'string' && /^[0-9a-f-]{36}$/.test(payload.id) && typeof payload.ok === 'boolean' && (payload.code === undefined || /^[A-Z][A-Z0-9_]{2,79}$/.test(payload.code));
validators['devices.pair'] = ajv.compile({ type: 'object', required: ['code'], properties: { code: { type: 'string', pattern: '^[0-9]{6}$' } }, additionalProperties: false });
validators['devices.nearby'] = ajv.compile({ type: 'object', properties: {}, additionalProperties: false });
validators['mirror.phones'] = ajv.compile({ type: 'object', properties: {}, additionalProperties: false });
const pixel = { type: 'integer', minimum: 0, maximum: 20000 };
validators['inspector.pick'] = ajv.compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['hover', 'select', 'stop'] }, x: { type: 'number', minimum: 0, maximum: 20000 }, y: { type: 'number', minimum: 0, maximum: 20000 } }, additionalProperties: false });
validators['device.location'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['inspector.pause'] = ajv.compile({ type: 'object', required: ['sessionId', 'paused'], properties: { sessionId, paused: { type: 'boolean' } }, additionalProperties: false });
validators['session.page'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.navigate'] = ajv.compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['back', 'forward', 'reload', 'go'] }, url: { type: 'string', minLength: 1, maxLength: 2048 } }, additionalProperties: false });
validators['device.viewport'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, reset: { type: 'boolean' }, window: { enum: ['maximize', 'restore'] }, params: { type: 'object' } }, additionalProperties: false });
validators['inspector.open'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['inspector.close'] = validators['inspector.open'];
validators['inspector.store'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, since: { type: 'integer', minimum: 0 }, state: { type: 'integer', minimum: 0 }, previous: { type: 'integer', minimum: 0 } }, additionalProperties: false });
validators['inspector.storage'] = ajv.compile({ type: 'object', required: ['sessionId', 'kind'], additionalProperties: false, properties: { sessionId, kind: { enum: ['local', 'session', 'cookies', 'indexeddb', 'sqlite'] }, action: { enum: ['databases', 'schema', 'query', 'get', 'set', 'remove'] }, key: { type: 'string', minLength: 1, maxLength: 1000 }, value: { type: 'string', maxLength: 5000000 },
  database: { type: 'string', minLength: 1, maxLength: 200 }, table: { type: 'string', minLength: 1, maxLength: 200 }, sql: { type: 'string', minLength: 1, maxLength: 4000 }, limit: { type: 'integer', minimum: 1, maximum: 500 }, offset: { type: 'integer', minimum: 0 } } });
validators['inspector.performance'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, gc: { type: 'boolean' } }, additionalProperties: false });
validators['device.touch'] = ajv.compile({ type: 'object', required: ['sessionId', 'phase', 'x', 'y'], properties: { sessionId, phase: { enum: ['down', 'move', 'up', 'cancel'] }, x: pixel, y: pixel }, additionalProperties: false });
validators['device.powerOff'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.closeOutside'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, restart: { type: 'boolean' } }, additionalProperties: false });
validators['device.restartDevice'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.startOver'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['device.openOutside'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, restart: { type: 'boolean' } }, additionalProperties: false });
const choiceId = { type: 'string', pattern: '^[A-Za-z0-9._;() -]{1,128}$' };
validators['devices.models'] = validators['devices.list'];
validators['devices.create'] = ajv.compile({ type: 'object', required: ['platform', 'model', 'system'], properties: { platform: { enum: ['android', 'ios'] }, model: choiceId, system: choiceId }, additionalProperties: false });
validators['devices.delete'] = ajv.compile({ type: 'object', required: ['platform', 'device'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' } }, additionalProperties: false });
// Recordings arrive as bytes, which JSON Schema cannot describe: chunks are checked by hand, capped at 16 MiB each.
// Files the person saves from a session (recording, capture, logs) go through the same two calls; `name` is what the file is called before the date.
validators['recording.save'] = ajv.compile({ type: 'object', required: ['id', 'extension'], properties: { sessionId, id: sessionId, extension: { enum: ['mp4', 'webm', 'png', 'md'] }, name: { type: 'string', maxLength: 160 } }, additionalProperties: false });
validators['recording.append'] = payload => !!payload && typeof payload === 'object' && Object.keys(payload).filter(key => key !== 'name' && key !== 'sessionId').sort().join() === 'bytes,extension,id' &&
  validators['recording.save']({ sessionId: payload.sessionId, id: payload.id, extension: payload.extension, ...(payload.name === undefined ? {} : { name: payload.name }) }) &&
  payload.bytes instanceof Uint8Array && payload.bytes.byteLength > 0 && payload.bytes.byteLength <= 2 ** 24;
validators['recording.check'] = ajv.compile({ type: 'object', properties: { sessionId, steps: { type: 'boolean' } }, additionalProperties: false });
validators['session.capture'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.record'] = ajv.compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['start', 'stop'] }, steps: { type: 'boolean' } }, additionalProperties: false });
validators['session.evidence'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, title: { type: 'string', maxLength: 120 }, notes: { type: 'string', maxLength: 4000 } }, additionalProperties: false });
validators['session.share'] = ajv.compile({ type: 'object', required: ['sessionId', 'enabled'], properties: { sessionId, enabled: { type: 'boolean' } }, additionalProperties: false });
validators['files.pick'] = ajv.compile({ type: 'object', properties: { kind: { enum: ['file', 'directory'] }, extensions: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', pattern: '^[a-z0-9]{1,8}$' } } }, additionalProperties: false });
validators['process.stopPortOwner'] = ajv.compile({ type: 'object', required: ['port', 'pid'], properties: { port: { type: 'integer', minimum: 1, maximum: 65535 }, pid: { type: 'integer', minimum: 2 } }, additionalProperties: false });
validators['session.stop'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, alsoStop: { type: 'array', maxItems: 16, uniqueItems: true, items: sessionId } }, additionalProperties: false });
validators['session.relink'] = ajv.compile({ type: 'object', required: ['sessionId', 'repositoryId'], properties: { sessionId, repositoryId: sessionIntent.properties.repositoryId, source: { enum: ['local', 'published'] }, reason: { enum: ['stopped-by-you'] } }, additionalProperties: false });
validators['session.verify'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.remove'] = ajv.compile({ type: 'object', required: ['sessionIds'], properties: { sessionIds: { type: 'array', items: sessionId, minItems: 1, maxItems: 1000, uniqueItems: true } }, additionalProperties: false });
const logFilters = {
  channel: { enum: ['runner', 'build', 'console', 'http', 'analytics', 'android', 'ios', 'activity'] },
  channels: { type: 'array', maxItems: 8, uniqueItems: true, items: { enum: ['runner', 'build', 'console', 'http', 'analytics', 'android', 'ios', 'activity'] } },
  severity: { enum: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] },
  minSeverity: { enum: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] },
  search: { type: 'string', maxLength: 200 },
  since: { type: 'string', minLength: 3, maxLength: 40 },
  until: { type: 'string', minLength: 3, maxLength: 40 },
  method: { enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'OTHER'] },
  host: { type: 'string', minLength: 1, maxLength: 253 },
  statusMin: { type: 'integer', minimum: 100, maximum: 599 },
  statusMax: { type: 'integer', minimum: 100, maximum: 599 },
  failed: { type: 'boolean' },
};
validators['logs.query'] = ajv.compile({
  type: 'object', required: ['sessionId'],
  properties: { sessionId, ...logFilters, limit: { type: 'integer', minimum: 1, maximum: 1000 } },
  additionalProperties: false,
});
const requestId = { type: 'string', pattern: '^[0-9a-z]{9}-[0-9a-z]{1,4}$' };
validators['session.request'] = ajv.compile({ type: 'object', required: ['sessionId', 'id'], properties: { sessionId, id: requestId }, additionalProperties: false });
validators['session.requestSave'] = ajv.compile({ type: 'object', required: ['sessionId', 'id', 'part'], properties: { sessionId, id: requestId, part: { enum: ['request', 'response'] } }, additionalProperties: false });

validators['device.approve'] = ajv.compile({ type: 'object', required: ['id', 'allow'], properties: { sessionId, id: { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' }, allow: { type: 'boolean' } }, additionalProperties: false });

validators['update.prepare'] = ajv.compile({ type: 'object', required: ['version'], additionalProperties: false, properties: { version: { type: 'string', pattern: '^\\d{1,5}\\.\\d{1,5}\\.\\d{1,5}$' } } });

// What an agent asks of the device: these channels reach the core only through the agent socket, not through the window.
const elementRef = { type: 'string', pattern: '^e[0-9]{1,9}$' };
const screenPoint = { type: 'object', required: ['x', 'y'], properties: { x: pixel, y: pixel }, additionalProperties: false };
const uuid = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
/** What an agent may send where the window's own schema is stricter or different: an agent never accepts a license itself, it repeats the code the person granted. */
export const agentValidators = {
  'agents.profile': ajv.compile({ type: 'object', required: ['configDir'], properties: { configDir: { type: 'string', maxLength: 4096 } }, additionalProperties: false }),
  'cache.prune': ajv.compile({ type: 'object', required: ['groups'], properties: { groups: { type: 'array', items: { enum: REMOVABLE_GROUPS }, uniqueItems: true, minItems: 1 }, confirm: uuid }, additionalProperties: false }),
  'session.remove': ajv.compile({ type: 'object', required: ['sessionIds'], properties: { sessionIds: { type: 'array', items: sessionId, minItems: 1, maxItems: 1000, uniqueItems: true }, confirm: uuid }, additionalProperties: false }),
  'device.startOver': ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, confirm: uuid }, additionalProperties: false }),
  'catalog.remove': ajv.compile({ type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 120 }, confirm: uuid }, additionalProperties: false }),
  'contract.save': ajv.compile({ type: 'object', required: ['repositoryId', 'sourceMode', 'contract'], additionalProperties: false,
    properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, contract: { type: 'object' }, confirm: uuid }, oneOf: sessionIntent.oneOf }),
  'process.stopPortOwner': ajv.compile({ type: 'object', required: ['port'], properties: { port: { type: 'integer', minimum: 1, maximum: 65535 }, confirm: uuid }, additionalProperties: false }),
  'session.share': ajv.compile({ type: 'object', required: ['sessionId', 'enabled'], properties: { sessionId, enabled: { type: 'boolean' }, confirm: uuid }, additionalProperties: false }),
  'update.apply': ajv.compile({ type: 'object', properties: { confirm: uuid }, additionalProperties: false }),
  'update.status': ajv.compile({ type: 'object', additionalProperties: false }),
  'mirror.phones': validators['mirror.phones'],
  'mirror.control': ajv.compile({ type: 'object', required: ['action'], properties: { action: { enum: ['show', 'hide', 'capture', 'record_start', 'record_stop'] }, device: { type: 'string', minLength: 1, maxLength: 128 } }, additionalProperties: false }),
  'device.view': ajv.compile({ type: 'object', required: ['platform', 'device', 'action'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' }, action: { const: 'screenshot' } }, additionalProperties: false }),
  'inspector.sources': ajv.compile({ type: 'object', required: ['sessionId', 'action'], additionalProperties: false, properties: { sessionId, action: { enum: ['scripts', 'source', 'breakpoint_set', 'breakpoint_remove', 'pause', 'resume', 'step_over', 'step_into', 'step_out', 'evaluate'] },
    url: { type: 'string', minLength: 1, maxLength: 500 }, scriptId: { type: 'string', maxLength: 50 }, line: { type: 'integer', minimum: 1, maximum: 10000000 }, condition: { type: 'string', maxLength: 1000 }, breakpointId: { type: 'string', maxLength: 300 }, expression: { type: 'string', minLength: 1, maxLength: 5000 } } }),
  'inspector.dom': ajv.compile({ type: 'object', required: ['sessionId', 'selector'], additionalProperties: false, properties: { sessionId, selector: { type: 'string', minLength: 1, maxLength: 500 },
    properties: { type: 'array', maxItems: 40, items: { type: 'string', pattern: '^-{0,2}[a-z][a-z0-9-]{1,60}$' } }, limit: { type: 'integer', minimum: 1, maximum: 50 }, component: { type: 'boolean' } } }),
  'install.run': ajv.compile({ type: 'object', additionalProperties: false,
    properties: { intent: sessionIntent, path: installPath, device: { type: 'string', pattern: devicePattern }, androidUser: sessionIntent.properties.androidUser, confirm: uuid },
    oneOf: [{ required: ['intent'], not: { anyOf: [{ required: ['path'] }, { required: ['device'] }, { required: ['confirm'] }] } }, { required: ['path', 'device'], not: { required: ['intent'] } }] }),
  'doctor.install': ajv.compile({ type: 'object', required: ['id'], additionalProperties: false, properties: {
    id: { enum: ['node', 'jdk', 'android-sdk', 'android-cmdline-tools', 'android-emulator', 'cocoapods', 'ios-simulator-runtime', 'git'] },
    version: { type: 'string', pattern: '^[0-9]+(\\.[0-9]+\\.[0-9]+)?$', maxLength: 30 }, action: { enum: ['start', 'cancel'] }, wait: { type: 'boolean' }, confirm: uuid } }),
};
const words = { type: 'string', minLength: 1, maxLength: 200 };
const placeName = { type: 'string', minLength: 2, maxLength: 60, pattern: '\\S' };
const noticeText = { type: 'string', minLength: 2, maxLength: 120, pattern: '\\S' };
/** What one action on the screen takes, alone (`device.act`) or as a step (`device.flow`). */
const actionFields = {
    action: { enum: ['tap', 'long_press', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press', 'navigate'] }, ref: elementRef, at: screenPoint, obs: { type: 'integer', minimum: 0 },
    text: { type: 'string', minLength: 1, maxLength: 2000 }, direction: { enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number', minimum: 0, maximum: 1 },
    to: { anyOf: [elementRef, screenPoint] }, key: { enum: ['home', 'back', 'apps', 'enter', 'delete', 'tab', 'escape', 'forward', 'reload'] }, url: { type: 'string', minLength: 1, maxLength: 2048 },
    durationMs: { type: 'integer', minimum: 50, maximum: 5000 }, until: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', minLength: 1, maxLength: 200 }, gone: { type: 'boolean' } } },
    maxScrolls: { type: 'integer', minimum: 1, maximum: 30 }, target: { type: 'string', minLength: 1, maxLength: 200 }, near: words, inside: words, expect: words, timeoutMs: { type: 'integer', minimum: 1, maximum: 60000 },
};
const alternative = { text: { type: 'string', maxLength: 200 }, role: { type: 'string', maxLength: 40 }, name: { type: 'string', maxLength: 200 } };
const waitFor = { type: 'object', additionalProperties: false, minProperties: 1, properties: { ...alternative, ref: elementRef, gone: { type: 'boolean' }, idle: { type: 'boolean' }, url: { type: 'string', maxLength: 2048 },
  any: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', additionalProperties: false, minProperties: 1, properties: alternative } } } };
export const controlValidators = {
  'code.find': ajv.compile({ type: 'object', required: ['terms'], additionalProperties: false, properties: { sessionId, repositoryId: sessionIntent.properties.repositoryId, follow: { type: 'boolean' }, server: { type: 'string', minLength: 1, maxLength: 1024 }, terms: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 200 } } } }),
  'logs.summary': ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, ...logFilters }, additionalProperties: false }),
  'devices.boot': ajv.compile({ type: 'object', required: ['platform', 'device'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' } }, additionalProperties: false }),
  'device.capabilities': ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, open: { type: 'boolean' }, retry: { type: 'boolean' }, window: { type: 'boolean' } }, additionalProperties: false }),
  'device.observe': ajv.compile({ type: 'object', required: ['sessionId'], additionalProperties: false, properties: { sessionId,
    scope: { enum: ['viewport', 'all'] }, root: elementRef, query: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', maxLength: 200 }, role: { type: 'string', maxLength: 40 } } },
    source: { type: 'array', maxItems: 3, uniqueItems: true, items: { enum: ['native', 'web', 'ocr'] } }, format: { enum: ['text', 'json'] },
    maxNodes: { type: 'integer', minimum: 1, maximum: 1000 }, screenshot: { type: 'boolean' } } }),
  'device.act': ajv.compile({ type: 'object', required: ['sessionId', 'action'], additionalProperties: false, properties: { sessionId, ...actionFields, path: { type: 'array', minItems: 2, maxItems: 64, items: { type: 'object', required: ['x', 'y', 't'], additionalProperties: false, properties: { x: pixel, y: pixel, t: { type: 'integer', minimum: 0, maximum: 5000 } } } },
    confirm: { type: 'string', maxLength: 100 }, check: { type: 'boolean' } } }),
  'screens.known': ajv.compile({ type: 'object', required: ['repositoryId'], additionalProperties: false, properties: { repositoryId: sessionIntent.properties.repositoryId } }),
  'screens.change': ajv.compile({ type: 'object', required: ['repositoryId', 'op'], additionalProperties: false, properties: { repositoryId: sessionIntent.properties.repositoryId, op: { enum: ['notice_add', 'notice_on', 'notice_off', 'notice_remove', 'path_remove'] }, id: uuid, name: placeName, see: noticeText, tap: noticeText },
    oneOf: [{ required: ['see', 'tap'], properties: { op: { const: 'notice_add' } } }, { required: ['id'], properties: { op: { enum: ['notice_on', 'notice_off', 'notice_remove'] } } }, { required: ['name'], properties: { op: { const: 'path_remove' } } }] }),
  'device.flow': ajv.compile({ type: 'object', required: ['sessionId'], additionalProperties: false, oneOf: [{ required: ['steps'] }, { required: ['goTo'] }], dependencies: { saveAs: ['steps'] }, properties: { sessionId, saveAs: placeName, goTo: placeName, steps: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, properties: { ...actionFields, wait: waitFor }, oneOf: [{ required: ['action'] }, { required: ['wait'] }] } } } }),
  'device.operate': ajv.compile({ type: 'object', required: ['sessionId', 'kind', 'op'], additionalProperties: false, properties: { sessionId, kind: { enum: ['app', ...ENVIRONMENT_KINDS] },
    op: { type: 'string', pattern: '^[a-z_]{2,20}$' }, params: { type: 'object' }, confirm: { type: 'string', maxLength: 100 } } }),
  'device.wait': ajv.compile({ type: 'object', required: ['sessionId', 'for'], additionalProperties: false, properties: { sessionId,
    for: waitFor,
    timeoutMs: { type: 'integer', minimum: 1, maximum: 60000 }, intervalMs: { type: 'integer', minimum: 100, maximum: 5000 } } }),
};
Object.assign(validators, controlValidators);
// The person's choice for the agent: only the window has it, so it is not part of the set the agent shares.
validators['device.agentControl'] = ajv.compile({ type: 'object', required: ['sessionId'], properties: { sessionId, allowed: { type: 'boolean' } }, additionalProperties: false });
