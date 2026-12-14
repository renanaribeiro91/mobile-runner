import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStageConfiguration, overlayEnvironment, assertNoEmbeddedCredentials } from '../../src/infrastructure/config/stage.mjs';
import { hostCompiler } from '../../src/infrastructure/overlays/compiler.mjs';
const selection = { host: 'example', backendStage: 'dsv', variant: 'standard', platform: 'web', remoteSource: 'published' };
const rule = (field, securityScope = 'PUBLIC_BROWSER_CONFIG') => ({ host: 'example', field, sourceName: field, type: 'string', securityScope, stageScope: 'dsv', whenRequired: 'AT_BOOTSTRAP' });
const config = values => ({ schemaVersion: 1, host: 'example', stage: 'dsv', variant: 'standard', values });
test('stage config enforces identity, field types, sensitive destinations, explicit absence and route boundaries', () => {
  const definitions = [rule('firebase.apiKey'), rule('privateKey', 'LEGACY_CLIENT_EXPOSED')];
  const accepted = validateStageConfiguration(config({ 'firebase.apiKey': 'public-test', privateKey: '' }), selection, definitions);
  assert.deepEqual(accepted.blockers, []); assert(Object.isFrozen(accepted.values));
  assert.throws(() => validateStageConfiguration({ ...config({}), stage: 'prd' }, selection, definitions), { code: 'CONFIG_SELECTION_MISMATCH' });
  assert.throws(() => validateStageConfiguration(config({ privateKey: 'PRIVATE_SENTINEL' }), selection, definitions), { code: 'SENSITIVE_PUBLIC_SINK' });
  assert.throws(() => validateStageConfiguration(config({ unknown: 'x' }), selection, definitions), { code: 'CONFIG_KEY_UNKNOWN' });
  assert.throws(() => validateStageConfiguration(config({ 'firebase.apiKey': false }), selection, definitions), { code: 'CONFIG_TYPE_INVALID' });
  assert.throws(() => validateStageConfiguration({ ...config({}), routes: ['//external/path'] }, selection, definitions), { code: 'ROUTE_INVALID' });
  assert(validateStageConfiguration(config({}), selection, definitions).blockers.every(b => b.code === 'CONFIG_MISSING'));
});
test('environment AST updates only the exact property, preserves sibling fields and blocks inherited credentials', async () => {
  const ts = await hostCompiler();
  const original = "export const environment = { production: true, nested: { url: 'old', other: 5 }, privateKey: 'PRIVATE_SENTINEL' };";
  const result = overlayEnvironment(ts, original, { production: false, 'nested.url': 'http://127.0.0.1/', privateKey: '' });
  assert(result.source.includes('other: 5')); assert(result.source.includes('production: false'));
  assertNoEmbeddedCredentials(ts, result.source);
  assert.throws(() => assertNoEmbeddedCredentials(ts, original), { code: 'SENSITIVE_PUBLIC_SINK' });
  assert.throws(() => overlayEnvironment(ts, original, { missing: true }), { code: 'CONTRACT_DRIFT' });
});
