import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { createProjectRepo } from '../../../../ui/support/projects/project-fixture.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { listRepositories } from '../../../../../src/contexts/projects/application/registration/catalog.mjs';

test('android/ e ios/ que existem na pasta aparecem nas plataformas, mesmo num cadastro feito sem eles', async t => {
  const root = await fixture(t);
  const checkout = path.join(root, 'app');
  await createProjectRepo(checkout);
  const { id } = await addRepository(checkout, root);
  const [before] = await listRepositories(root);
  assert.deepEqual(Object.keys(before.manifest.platforms).filter(name => before.manifest.platforms[name]), ['web']);
  await mkdir(path.join(checkout, 'android'), { recursive: true });
  await writeFile(path.join(checkout, 'android/build.gradle'), '// gerado\n');
  await mkdir(path.join(checkout, 'ios/App/App.xcworkspace'), { recursive: true });
  const [after] = await listRepositories(root);
  assert.equal(after.id, id);
  assert.deepEqual(after.manifest.platforms.android, { projectDir: 'android' });
  assert.deepEqual(after.manifest.platforms.ios, { workspace: 'ios/App/App.xcworkspace' });
});
