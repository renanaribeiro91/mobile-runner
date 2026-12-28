// Sessions, installs, recordings and logs.
import { compile } from '../shapes/compile.mjs';
import { sessionId, operationId, sessionIntent, installPath } from '../shapes/shapes.mjs';
import { devicePattern } from '../../validation/ipc-schemas.constants.mjs';

export const validators = {};
validators['session.usage'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.plan'] = compile(sessionIntent);
validators['session.start'] = compile({ type: 'object', required: ['intent', 'planDigest'],
  properties: { intent: sessionIntent, planDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
  additionalProperties: false });
validators['install.check'] = compile({ type: 'object', required: ['path', 'device'], properties: { path: installPath, device: { type: 'string', pattern: devicePattern } }, additionalProperties: false });
validators['install.run'] = compile({ type: 'object', additionalProperties: false,
  properties: { intent: sessionIntent, path: installPath, device: { type: 'string', pattern: devicePattern }, androidUser: sessionIntent.properties.androidUser },
  oneOf: [{ required: ['intent'], not: { anyOf: [{ required: ['path'] }, { required: ['device'] }] } }, { required: ['path', 'device'], not: { required: ['intent'] } }] });
validators['install.match'] = validators['install.run'];
validators['session.match'] = validators['session.plan'];
validators['install.list'] = compile({ type: 'object', additionalProperties: false, properties: { operationId } });
validators['install.remove'] = compile({ type: 'object', required: ['operationIds'], additionalProperties: false, properties: { operationIds: { type: 'array', items: operationId, minItems: 1, maxItems: 100, uniqueItems: true } } });
validators['install.cancel'] = compile({ type: 'object', required: ['operationId'], additionalProperties: false, properties: { operationId } });
validators['session.linkable'] = compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref } });
validators['session.options'] = validators['session.linkable'];
validators['session.list'] = compile({ type: 'object', additionalProperties: false });
validators['artifact.reveal'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['artifact.screenshot'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.rerun'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.page'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.navigate'] = compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['back', 'forward', 'reload', 'go'] }, url: { type: 'string', minLength: 1, maxLength: 2048 } }, additionalProperties: false });
// Recordings arrive as bytes, which JSON Schema cannot describe: chunks are checked by hand, capped at 16 MiB each.
// Files the person saves from a session (recording, capture, logs) go through the same two calls; `name` is what the file is called before the date.
validators['recording.save'] = compile({ type: 'object', required: ['id', 'extension'], properties: { sessionId, id: sessionId, extension: { enum: ['mp4', 'webm', 'png', 'md'] }, name: { type: 'string', maxLength: 160 } }, additionalProperties: false });
validators['recording.append'] = payload => !!payload && typeof payload === 'object' && Object.keys(payload).filter(key => key !== 'name' && key !== 'sessionId').sort().join() === 'bytes,extension,id' &&
  validators['recording.save']({ sessionId: payload.sessionId, id: payload.id, extension: payload.extension, ...(payload.name === undefined ? {} : { name: payload.name }) }) &&
  payload.bytes instanceof Uint8Array && payload.bytes.byteLength > 0 && payload.bytes.byteLength <= 2 ** 24;
validators['recording.check'] = compile({ type: 'object', properties: { sessionId, steps: { type: 'boolean' } }, additionalProperties: false });
validators['session.capture'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.record'] = compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['start', 'stop'] }, steps: { type: 'boolean' } }, additionalProperties: false });
validators['session.evidence'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, title: { type: 'string', maxLength: 120 }, notes: { type: 'string', maxLength: 4000 }, notVerified: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 60 } } }, additionalProperties: false });
validators['session.share'] = compile({ type: 'object', required: ['sessionId', 'enabled'], properties: { sessionId, enabled: { type: 'boolean' } }, additionalProperties: false });
validators['session.stop'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, alsoStop: { type: 'array', maxItems: 16, uniqueItems: true, items: sessionId } }, additionalProperties: false });
validators['session.relink'] = compile({ type: 'object', required: ['sessionId', 'repositoryId'], properties: { sessionId, repositoryId: sessionIntent.properties.repositoryId, source: { enum: ['local', 'published'] }, reason: { enum: ['stopped-by-you'] } }, additionalProperties: false });
validators['session.verify'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['session.remove'] = compile({ type: 'object', required: ['sessionIds'], properties: { sessionIds: { type: 'array', items: sessionId, minItems: 1, maxItems: 1000, uniqueItems: true } }, additionalProperties: false });
export const logFilters = {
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
validators['logs.query'] = compile({
  type: 'object', required: ['sessionId'],
  properties: { sessionId, ...logFilters, limit: { type: 'integer', minimum: 1, maximum: 1000 } },
  additionalProperties: false,
});
const requestId = { type: 'string', pattern: '^[0-9a-z]{9}-[0-9a-z]{1,4}$' };
validators['session.request'] = compile({ type: 'object', required: ['sessionId', 'id'], properties: { sessionId, id: requestId }, additionalProperties: false });
validators['session.requestSave'] = compile({ type: 'object', required: ['sessionId', 'id', 'part'], properties: { sessionId, id: requestId, part: { enum: ['request', 'response'] } }, additionalProperties: false });
