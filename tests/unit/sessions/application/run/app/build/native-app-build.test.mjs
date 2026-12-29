import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
  const installed = ['35.0.0'], phases = [], read = [];
  let compiled = 0;
  const { buildApp } = createNativeAppBuild({
    root, buildCache: createBuildCache(root), persist: async () => {}, phase: async (_entry, code, message) => { phases.push([code, message]); },
    nativeBuilder: async () => { compiled += 1; await Promise.all(read); if (!installed.includes('36.0.0')) installed.push('36.0.0'); return {}; },
    artifactCollector: async () => ({ file, kind: 'apk', ...await artifactDigest(file, 'apk') }),
  });
  const session = async () => {
    const inputs = nativeInputsDigest({ work, platform: 'android', live: true, version: 'v', steps: null, env: {}, toolchain: async () => [...installed] });
    read.push(inputs);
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
  assert.equal(phases.some(([, message]) => message.includes('de novo')), false);
});

test('duas sessões iniciadas juntas compilam uma vez só, mesmo quando a primeira baixa peças do SDK', async t => {
  const { session, phases, compiled } = await firstCompile(t);
  await Promise.all([session(), session()]);
  assert.equal(compiled(), 1);
  assert.equal(phases.at(-1)[0], 'PHASE_BUILD_REUSED');
  assert.equal(phases.some(([, message]) => message.includes('de novo')), false);
});

/** Um projeto com a pasta nativa fora do Git: só a pasta da pessoa a tem, e cada sessão começa de uma cópia nova do código. */
async function nativeOutsideGit(t, platform) {
  const root = await fixture(t), folder = path.join(root, 'pasta'), file = path.join(root, 'app-debug.apk');
  const native = platform === 'ios' ? 'ios/App/App/Info.plist' : 'android/app/src/main/AndroidManifest.xml';
  const write = async (base, name, text) => { await mkdir(path.dirname(path.join(base, name)), { recursive: true }); await writeFile(path.join(base, name), text); };
  await write(folder, native, 'primeira');
  await writeFile(file, 'apk');
  const phases = [], notes = [];
  let compiled = 0, sessions = 0;
  const { trackInputs, buildApp } = createNativeAppBuild({
    root, buildCache: createBuildCache(root), persist: async () => {}, phase: async (_entry, code, message) => { phases.push([code, message]); }, runnerNote: async (_entry, severity, code) => { notes.push([severity, code]); },
    nativeBuilder: async () => { compiled += 1; return {}; }, artifactCollector: async () => ({ file, kind: 'apk', ...await artifactDigest(file, 'apk') }),
  });
  const session = async (theme = 'tema') => {
    const work = path.join(root, `work-${++sessions}`), { signal } = new AbortController(), entry = { root, id: 's', state: { planDigest: 'v' }, versionedFiles: ['package.json', 'build/temas/loja/ios/Info.plist', 'build/temas/loja/android/colors.xml', 'src/app/app.component.ts'] };
    await write(work, 'package.json', '{}');
    await write(work, `build/temas/loja/${platform === 'ios' ? 'ios/Info.plist' : 'android/colors.xml'}`, theme);
    await write(work, 'src/app/app.component.ts', `versão ${sessions}`);
    const intent = { platform, stage: 'dsv', repositoryId: 'loja.app', device: 'emulator-5554' }, context = { workspace: work, node: {}, env: {}, repository: { checkoutPath: folder } };
    trackInputs({ entry, intent, signal, context });
    await buildApp({ entry, intent, context, signal, buildSignal: signal, buildAbort: new AbortController() }, { address: 'emulador|14200', token: 'token', url: 'http://127.0.0.1:14200' });
    return work;
  };
  return { session, phases, notes, compiled: () => compiled, native, edit: text => write(folder, native, text) };
}

for (const platform of ['android', 'ios']) {
  test(`${platform}: a pasta nativa fora do Git entra na comparação, e o app antigo não volta depois que ela muda`, async t => {
    const { session, phases, notes, compiled, native, edit } = await nativeOutsideGit(t, platform);
    const work = await session();
    assert.equal(await readFile(path.join(work, native), 'utf8'), 'primeira');
    assert.ok(notes.some(([, code]) => code === 'NATIVE_PROJECT_LOCAL'));
    await session();
    assert.equal(compiled(), 1, 'nada mudou no nativo: o app é o mesmo');
    assert.equal(phases.at(-1)[0], 'PHASE_BUILD_REUSED');
    await edit('segunda');
    await session();
    assert.equal(compiled(), 2, 'a pasta nativa mudou: o app é outro');
    const builds = phases.filter(([code]) => code === 'PHASE_BUILD').map(([, message]) => message);
    assert.match(builds[0], /A primeira vez demora mais/);
    assert.match(builds[1], /de novo: algo que entra nele mudou/);
  });

  test(`${platform}: um arquivo nativo que os passos do projeto copiam de outra pasta também conta`, async t => {
    const { session, compiled } = await nativeOutsideGit(t, platform);
    await session('claro');
    await session('claro');
    assert.equal(compiled(), 1);
    await session('escuro');
    assert.equal(compiled(), 2);
  });
}
