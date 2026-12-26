import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { runNativeBuild } from '../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs';
import { propertyCredentialValues, sanitizeLogEvent } from '../../../../../../../src/shared/text/secrets/sanitize.mjs';

const LITERALS = ['zq9-usuario-literal', 'zq9-cred-literal'];
const PROPERTIES = [
  'android.useAndroidX=true',
  `idwallUsername=${LITERALS[0]}`,
  `idwallCred="${LITERALS[1]}"`,
  'idwallUrl=https://idwall.example.invalid',
  'idwallPassword=${IDWALL_PASSWORD}',
].join('\n');

async function files(directory) {
  const found = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, item.name);
    if (item.isDirectory()) found.push(...await files(full)); else found.push(full);
  }
  return found;
}

test('credencial versionada no gradle.properties não aparece em log, evento nem despejo da sessão', async t => {
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  await writeFile(path.join(work, 'android/gradle.properties'), PROPERTIES);
  // Gradle falso que repete os valores em formas diferentes e falha, como um erro real de build faria.
  await writeFile(path.join(work, 'android/gradlew'), `#!/bin/bash
echo "FAILURE: Build failed with an exception." >&2
echo "Could not GET 'https://repo.example.invalid/x'. Received status code 401 for user ${LITERALS[0]}" >&2
echo "error: idwallCred=${LITERALS[1]}" >&2
exit 1
`);
  await assert.rejects(runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999999', work, platform: 'android', stage: 'dsv',
    profile: { steps: [['node', '--version']] }, nodePath: process.execPath, npmCliPath: process.execPath }), { code: 'NATIVE_BUILD_FAILED' });
  const produced = (await files(root)).filter(file => !file.startsWith(work + path.sep));
  assert.ok(produced.some(file => path.basename(file).startsWith('native-step-')), 'o despejo da saída crua deve existir');
  for (const file of produced) {
    const text = await readFile(file, 'utf8');
    for (const literal of LITERALS) assert.ok(!text.includes(literal), `${path.relative(root, file)} vazou ${literal}`);
  }
  // O arquivo do projeto continua íntegro: o motor só protege a saída.
  assert.equal(await readFile(path.join(work, 'android/gradle.properties'), 'utf8'), PROPERTIES);
});

test('propertyCredentialValues devolve só valor literal de credencial', () => {
  assert.deepEqual(propertyCredentialValues(PROPERTIES), [LITERALS[1], LITERALS[0]].sort((a, b) => b.length - a.length));
  assert.deepEqual(propertyCredentialValues('repoPassword=${PREFIX}literal\nemptyToken=\nshort=1\nsecretKey=abc'), ['${PREFIX}literal']);
});

test('sanitizeLogEvent redige chave de credencial com prefixo (idwallPassword, idwallCred)', () => {
  const { message } = sanitizeLogEvent({ message: 'idwallPassword=s3gredo idwallCred: "outro valor" idwallUrl=https://ok.invalid' });
  assert.ok(!message.includes('s3gredo') && !message.includes('outro valor'));
  assert.match(message, /idwallUrl=/);
});
