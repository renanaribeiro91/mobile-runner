// What an agent asks of the device: these channels reach the core only through the agent socket, not through the window.
import { compile } from '../shapes/compile.mjs';
import { uuid, sessionId, sessionIntent, pixel, elementRef, screenPoint } from '../shapes/shapes.mjs';
import { logFilters } from '../sessions/sessions.mjs';
import { ENVIRONMENT_KINDS } from '../../../../src/contexts/devices/domain/control/environment/device-ops.constants.mjs';
import { devicePattern } from '../../validation/ipc-schemas.constants.mjs';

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
  'code.find': compile({ type: 'object', required: ['terms'], additionalProperties: false, properties: { sessionId, repositoryId: sessionIntent.properties.repositoryId, follow: { type: 'boolean' }, server: { type: 'string', minLength: 1, maxLength: 1024 }, terms: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 200 } } } }),
  'logs.summary': compile({ type: 'object', required: ['sessionId'], properties: { sessionId, ...logFilters }, additionalProperties: false }),
  'devices.boot': compile({ type: 'object', required: ['platform', 'device'], properties: { platform: { enum: ['android', 'ios'] }, device: { type: 'string', pattern: devicePattern } }, additionalProperties: false }),
  'device.capabilities': compile({ type: 'object', required: ['sessionId'], properties: { sessionId, open: { type: 'boolean' }, retry: { type: 'boolean' }, window: { type: 'boolean' } }, additionalProperties: false }),
  'device.observe': compile({ type: 'object', required: ['sessionId'], additionalProperties: false, properties: { sessionId,
    scope: { enum: ['viewport', 'all'] }, root: elementRef, query: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', maxLength: 200 }, role: { type: 'string', maxLength: 40 } } },
    source: { type: 'array', maxItems: 3, uniqueItems: true, items: { enum: ['native', 'web', 'ocr'] } }, format: { enum: ['text', 'json'] },
    maxNodes: { type: 'integer', minimum: 1, maximum: 1000 }, screenshot: { type: 'boolean' } } }),
  'device.act': compile({ type: 'object', required: ['sessionId', 'action'], additionalProperties: false, properties: { sessionId, ...actionFields, path: { type: 'array', minItems: 2, maxItems: 64, items: { type: 'object', required: ['x', 'y', 't'], additionalProperties: false, properties: { x: pixel, y: pixel, t: { type: 'integer', minimum: 0, maximum: 5000 } } } },
    confirm: { type: 'string', maxLength: 100 }, check: { type: 'boolean' } } }),
  'screens.known': compile({ type: 'object', required: ['repositoryId'], additionalProperties: false, properties: { repositoryId: sessionIntent.properties.repositoryId } }),
  'screens.change': compile({ type: 'object', required: ['repositoryId', 'op'], additionalProperties: false, properties: { repositoryId: sessionIntent.properties.repositoryId, op: { enum: ['notice_add', 'notice_on', 'notice_off', 'notice_remove', 'path_remove'] }, id: uuid, name: placeName, see: noticeText, tap: noticeText },
    oneOf: [{ required: ['see', 'tap'], properties: { op: { const: 'notice_add' } } }, { required: ['id'], properties: { op: { enum: ['notice_on', 'notice_off', 'notice_remove'] } } }, { required: ['name'], properties: { op: { const: 'path_remove' } } }] }),
  'device.flow': compile({ type: 'object', required: ['sessionId'], additionalProperties: false, oneOf: [{ required: ['steps'] }, { required: ['goTo'] }], dependencies: { saveAs: ['steps'] }, properties: { sessionId, saveAs: placeName, goTo: placeName, check: placeName, steps: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, properties: { ...actionFields, wait: waitFor }, oneOf: [{ required: ['action'] }, { required: ['wait'] }] } } } }),
  'device.operate': compile({ type: 'object', required: ['sessionId', 'kind', 'op'], additionalProperties: false, properties: { sessionId, kind: { enum: ['app', ...ENVIRONMENT_KINDS] },
    op: { type: 'string', pattern: '^[a-z_]{2,20}$' }, params: { type: 'object' }, confirm: { type: 'string', maxLength: 100 } } }),
  'device.wait': compile({ type: 'object', required: ['sessionId', 'for'], additionalProperties: false, properties: { sessionId,
    for: waitFor,
    timeoutMs: { type: 'integer', minimum: 1, maximum: 60000 }, intervalMs: { type: 'integer', minimum: 100, maximum: 5000 } } }),
};
