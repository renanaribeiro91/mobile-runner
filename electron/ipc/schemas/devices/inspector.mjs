// The inspector of a running app.
import { compile } from '../shapes/compile.mjs';
import { sessionId } from '../shapes/shapes.mjs';

export const validators = {};
validators['inspector.pick'] = compile({ type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { enum: ['hover', 'select', 'stop'] }, x: { type: 'number', minimum: 0, maximum: 20000 }, y: { type: 'number', minimum: 0, maximum: 20000 }, width: { type: 'number', minimum: 0, maximum: 20000 }, height: { type: 'number', minimum: 0, maximum: 20000 } }, additionalProperties: false });
validators['inspector.pause'] = compile({ type: 'object', required: ['sessionId', 'paused'], properties: { sessionId, paused: { type: 'boolean' } }, additionalProperties: false });
validators['inspector.open'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId }, additionalProperties: false });
validators['inspector.close'] = validators['inspector.open'];
validators['inspector.store'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, since: { type: 'integer', minimum: 0 }, state: { type: 'integer', minimum: 0 }, previous: { type: 'integer', minimum: 0 } }, additionalProperties: false });
validators['inspector.storage'] = compile({ type: 'object', required: ['sessionId', 'kind'], additionalProperties: false, properties: { sessionId, kind: { enum: ['local', 'session', 'cookies', 'indexeddb', 'sqlite'] }, action: { enum: ['databases', 'schema', 'query', 'get', 'set', 'remove'] }, key: { type: 'string', minLength: 1, maxLength: 1000 }, value: { type: 'string', maxLength: 5000000 },
  database: { type: 'string', minLength: 1, maxLength: 200 }, table: { type: 'string', minLength: 1, maxLength: 200 }, sql: { type: 'string', minLength: 1, maxLength: 4000 }, limit: { type: 'integer', minimum: 1, maximum: 500 }, offset: { type: 'integer', minimum: 0 } } });
validators['inspector.performance'] = compile({ type: 'object', required: ['sessionId'], properties: { sessionId, gc: { type: 'boolean' } }, additionalProperties: false });
