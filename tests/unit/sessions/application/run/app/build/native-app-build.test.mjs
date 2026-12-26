import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { artifactDigest } from '../../../../../../../src/contexts/build/infrastructure/artifacts/artifact-identity.mjs';
import { createBuildCache } from '../../../../../../../src/contexts/build/infrastructure/artifacts/build-cache.mjs';
import { nativeInputsDigest } from '../../../../../../../src/contexts/build/infrastructure/artifacts/native-inputs.mjs';
import { createNativeAppBuild } from '../../../../../../../src/contexts/sessions/application/run/app/build/native-app-build.mjs';

/** Um projeto Android cuja primeira compilação instala uma peça do SDK. */
async function firstCompile(t) {
  const root = await fixture(t), work = path.join(root, 'work'), file = path.join(root, 'app-debug.apk');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'android/build.gradle'), 'android {}');
  await writeFile(file, 'apk');
  const installed = ['35.0.0'], phases = [];
  let compiled = 0;
  const { buildApp } = createNativeAppBuild({
    root, buildCache: createBuildCache(root), persist: async () => {}, phase: async (_entry, code, message) => { phases.push([code, message]); },
    nativeBuilder: async () => { compiled += 1; if (!installed.includes('36.0.0')) installed.push('36.0.0'); return {}; },
    artifactCollector: async () => ({ file, kind: 'apk', ...await artifactDigest(file, 'apk') }),
  });
  const session = async () => {
    const inputs = nativeInputsDigest({ work, platform: 'android', live: true, version: 'v', steps: null, env: {}, toolchain: async () => [...installed] });
    const { signal } = new AbortController();
    return buildApp({ entry: { root, id: 's', state: {}, nativeInputsFor: () => inputs }, intent: { platform: 'android', stage: 'dsv', repositoryId: 'loja.app', device: 'emulator-5554' },
      context: { workspace: work, node: {}, env: {} }, signal, buildSignal: signal, buildAbort: new AbortController() }, { address: 'emulador|14200', token: 'token', url: 'http://127.0.0.1:14200' });
  };
  return { session, phases, compiled: () => compiled };
}

test('a primeira compilação que baixa peças do SDK já serve para a sessão seguinte, sem compilar de novo', async t => {
  const { session, phases, compiled } = await firstCompile(t);
  await session();
  await session();
  assert.equal(compiled(), 1);
  assert.equal(phases.at(-1)[0], 'PHASE_BUILD_REUSED');
  assert.equal(phases.some(([, message]) => message.includes('O código nativo mudou')), false);
});

test('duas sessões iniciadas juntas compilam uma vez só, mesmo quando a primeira baixa peças do SDK', async t => {
  const { session, phases, compiled } = await firstCompile(t);
  await Promise.all([session(), session()]);
  assert.equal(compiled(), 1);
  assert.equal(phases.at(-1)[0], 'PHASE_BUILD_REUSED');
  assert.equal(phases.some(([, message]) => message.includes('O código nativo mudou')), false);
});
