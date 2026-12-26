// Projects, their contract and their branches.
import { compile } from '../shapes/compile.mjs';
import { sessionIntent } from '../shapes/shapes.mjs';

export const validators = {};
validators['catalog.add'] = compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 }, app: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['projects.draft'] = compile({ type: 'object', required: ['path'], properties: { path: { type: 'string', minLength: 1, maxLength: 4096 }, app: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['projects.inspect'] = compile({ type: 'object', required: ['path'], properties: {
  path: { type: 'string', minLength: 1, maxLength: 4096 }, ref: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[A-Za-z0-9][A-Za-z0-9._/-]*$' },
}, additionalProperties: false });
validators['catalog.remove'] = compile({ type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 120 } }, additionalProperties: false });
validators['contract.read'] = compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, platformsOnly: { type: 'boolean' } } });
validators['contract.save'] = compile({ type: 'object', required: ['repositoryId', 'sourceMode', 'contract'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, sourceMode: sessionIntent.properties.sourceMode, ref: sessionIntent.properties.ref, contract: { type: 'object' } },
  oneOf: sessionIntent.oneOf });
validators['git.branches'] = compile({ type: 'object', required: ['repositoryId'], additionalProperties: false,
  properties: { repositoryId: sessionIntent.properties.repositoryId, find: { type: 'string', pattern: '^[a-fA-F0-9]{7,64}$' }, resolve: sessionIntent.properties.ref } });
