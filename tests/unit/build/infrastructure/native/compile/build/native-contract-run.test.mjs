import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { parseProjectContract } from '../../../../../../../src/contexts/projects/application/contract/reading/project-contract.mjs';
import { resolveProjectRun } from '../../../../../../../src/contexts/projects/domain/run/project-run.mjs';
import { runnerVariables } from '../../../../../../../src/contexts/sessions/domain/run/runner-variables.mjs';
import { runNativeBuild } from '../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs';
import { nativeSteps } from '../../../../../../../src/contexts/build/infrastructure/native/compile/steps/native-steps.mjs';

test('scripts nativos declarados recebem variáveis e antecedem a compilação Android', async t => {
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'prepare.mjs'), `import { writeFileSync } from 'node:fs';
writeFileSync('prepared.json', JSON.stringify({ stage: process.env.MR_ENVIRONMENT, secret: process.env.API_KEY }));`);
  await writeFile(path.join(work, 'android/gradlew'), '#!/bin/bash\ntest -f prepared.json || exit 2\nprintf "%s" "$*" > compiled.txt\n');
  const document = parseProjectContract(JSON.stringify({ schemaVersion: 3, environments: { test: { android: { scripts: ['prepare'] } } } }));
  const selection = { platform: 'android', stage: 'test' };
  // The contract names a package.json script; the launcher swap keeps this test independent of an npm install.
  assert.deepEqual(resolveProjectRun(document, { environment: 'test', platform: 'android' }).profile, { steps: [['npm', 'run', 'prepare']] });
  const profile = { steps: [['node', 'prepare.mjs']] };
  assert.deepEqual((await nativeSteps({ work, ...selection, profile })).map(step => step.argv?.[0]), ['node', 'bash']);
  await runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: 'native-contract', work, ...selection, profile,
    nodePath: process.execPath, npmCliPath: process.execPath,
    env: { ...runnerVariables(selection, 'native-contract', 'a'.repeat(40)), API_KEY: 'fixture-value' } });
  assert.deepEqual(JSON.parse(await readFile(path.join(work, 'prepared.json'), 'utf8')),
    { stage: 'test', secret: 'fixture-value' });
  assert.match(await readFile(path.join(work, 'compiled.txt'), 'utf8'), /assembleDebug/);
});

