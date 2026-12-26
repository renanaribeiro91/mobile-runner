import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, resolveProjectRun } from '../../../../../src/contexts/projects/domain/run/project-run.mjs';

test('Nova sessão, Visão geral e motor respondem igual: o que o arquivo não declara não roda, sem cair em npm start', () => {
  const document = { schemaVersion: 3, environments: { production: { name: 'production' }, development: { name: 'development', web: { scripts: ['start'] }, ios: { scripts: ['build:ios'] } } } };
  const table = availability(document)[''];
  for (const environment of Object.keys(document.environments)) {
    for (const platform of ['web', 'android', 'ios']) {
      const run = resolveProjectRun(document, { environment, platform });
      assert.equal(table[environment][platform].available, run.declared, `${environment}/${platform}`);
      if (!run.declared) assert.equal(run.profile, undefined);
    }
  }
  assert.equal(table.production.web.available, false);
  assert.equal(table.development.web.available, true);
});
