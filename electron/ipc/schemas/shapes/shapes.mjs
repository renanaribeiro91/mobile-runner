// Shapes more than one context accepts.
export const uuid = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
export const sessionId = uuid;
export const operationId = uuid;
export const sessionIntent = {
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
export const installPath = { type: 'string', minLength: 1, maxLength: 1024 };
export const pixel = { type: 'integer', minimum: 0, maximum: 20000 };
export const elementRef = { type: 'string', pattern: '^e[0-9]{1,9}$' };
export const screenPoint = { type: 'object', required: ['x', 'y'], properties: { x: pixel, y: pixel }, additionalProperties: false };

