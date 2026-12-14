import test from 'node:test';
import assert from 'node:assert/strict';
import { angularOverlay } from '../../src/infrastructure/overlays/angular-config.mjs';

test('Angular overlay retains production and refuses duplicate/drifted target', () => {
  const input = { projects: { app: { architect: { build: { builder: 'ngx-build-plus:browser', configurations: { production: { optimization: true } } }, serve: { builder: 'ngx-build-plus:dev-server' } } } } };
  const result = angularOverlay(input, 'app');
  assert.deepEqual(result.projects.app.architect.build.configurations.production, { optimization: true });
  assert.equal(input.projects.app.architect.build.configurations['runner-dev'], undefined);
  assert.throws(() => angularOverlay(result, 'app'), { code: 'OVERLAY_ALREADY_APPLIED' });
});
