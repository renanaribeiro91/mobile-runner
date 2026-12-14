import test from 'node:test';
import assert from 'node:assert/strict';
import { relevantRequirements } from '../../src/infrastructure/config/values.mjs';

test('requirements select the chosen project, stage and platform', () => {
  const base = { stageScope: 'dev|test', whenRequired: 'AT_BOOTSTRAP', phase: 'BOOTSTRAP' };
  const catalog = [
    { ...base, host: 'example' },
    { ...base, host: 'other' },
    { ...base, host: 'example', phase: 'ANDROID_NATIVE_BUILD' },
    { ...base, host: 'example', stageScope: 'prod' },
  ];
  assert.deepEqual(relevantRequirements(catalog, { host: 'example', backendStage: 'dev', platform: 'ios', remoteSource: 'local' }), [catalog[0]]);
});
