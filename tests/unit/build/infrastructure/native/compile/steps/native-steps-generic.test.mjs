import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { nativeSteps } from '../../../../../../../src/contexts/build/infrastructure/native/compile/steps/native-steps.mjs';

test('o motor nunca executa hooks do app: sem steps declarados roda só build, copy e update', async t => {
  const work = path.join(await fixture(t), 'work');
  await mkdir(work, { recursive: true });
  await writeFile(path.join(work, 'package.json'), JSON.stringify({ scripts: { build: 'ng build', 'capacitor:sync:after': 'node node_modules/qualquer-plugin/hook.js' } }));
  const steps = await nativeSteps({ work, platform: 'android', profile: {} });
  assert.deepEqual(steps.filter(step => !step.gradle).map(step => step.argv), [['npm', 'run', 'build'], ['npx', 'cap', 'copy', 'android'], ['npx', 'cap', 'update', 'android']]);
});
