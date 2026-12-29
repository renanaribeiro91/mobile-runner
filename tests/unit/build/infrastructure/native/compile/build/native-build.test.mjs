import test from 'node:test';
import assert from 'node:assert/strict';
import { access, chmod, mkdtemp, mkdir, writeFile, utimes, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appSigningSettings, developmentTeamFor } from '../../../../../../../src/contexts/build/infrastructure/native/projects/xcode-project.mjs';
import { gradleTask } from '../../../../../../../src/contexts/build/infrastructure/native/projects/gradle-project.mjs';
import { nativeEnv } from '../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-env.mjs';
import { nativeSteps } from '../../../../../../../src/contexts/build/infrastructure/native/compile/steps/native-steps.mjs';
import { repairNativeCause } from '../../../../../../../src/contexts/build/infrastructure/native/compile/repair/native-repair.mjs';
import { findArtifact } from '../../../../../../../src/contexts/build/infrastructure/artifacts/find-artifact.mjs';
import { safeArtifactName } from '../../../../../../../src/contexts/build/infrastructure/artifacts/collect.mjs';
import { avdImageSdk, compatibleAvd } from '../../../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs';
import { javaBinary } from '../../../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';
import { captureRendered } from '../../../../../../../src/contexts/sessions/application/run/app/watch/app-watch.mjs';

const frame = size => { const png = Buffer.alloc(size); png.writeUInt32BE(1080, 16); png.writeUInt32BE(2400, 20); return png; };

test('captura em branco, erro ou ausência não comprova renderização nativa', async () => {
  assert.equal(await captureRendered(async () => frame(1000), null, { intervalMs: 1, limitMs: 15 }), false);
  let calls = 0;
  assert.equal(await captureRendered(async () => ++calls === 1 ? frame(1000) : null, null, { intervalMs: 1, limitMs: 15 }), false);
  assert.equal(await captureRendered(async () => frame(10), null, { intervalMs: 1, limitMs: 15 }), false);
});

test('o quadro desenhado e estável vale na segunda captura, sem esperar o limite; só um quadro em branco antes não atrapalha', async () => {
  const started = Date.now();
  assert.equal(await captureRendered(async () => frame(120000), null, { intervalMs: 5, limitMs: 5000 }), true);
  assert.ok(Date.now() - started < 1000, 'não espera o limite');
  const sizes = [1000, 120000, 120500];
  assert.equal(await captureRendered(async () => frame(sizes.shift() ?? 120500), null, { intervalMs: 1, limitMs: 100 }), true);
  const moving = [60000, 90000, 130000, 130000];
  assert.equal(await captureRendered(async () => frame(moving.shift() ?? 130000), null, { intervalMs: 1, limitMs: 100 }), true);
  let step = 0;
  assert.equal(await captureRendered(async () => frame(30000 * 1.5 ** step++), null, { intervalMs: 1, limitMs: 20 }), false, 'um quadro que não para de mudar não é pronto');
});

test('AVD selection rejects a system image incompatible with the host CPU', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'mr-avd-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const image = path.join(home, 'test.avd');
  await mkdir(image);
  await writeFile(path.join(home, 'test.ini'), `path=${image}\n`);
  await writeFile(path.join(image, 'config.ini'), 'abi.type=x86_64\n');
  assert.equal(await compatibleAvd('test', 'arm64', home), false);
  assert.equal(await compatibleAvd('test', 'x64', home), true);
  // Android accepts spaces around the equal sign, and some tools write them: the device must not vanish from the list.
  for (const line of ['abi.type=arm64-v8a\n', 'abi.type = arm64-v8a\r\n']) {
    await writeFile(path.join(image, 'config.ini'), `image.sysdir.1${line.includes(' ') ? ' = ' : '='}images/arm\n${line}`);
    assert.equal(await compatibleAvd('test', 'arm64', home), true);
    await mkdir(path.join(home, 'sdk/images/arm'), { recursive: true });
    assert.equal(await avdImageSdk('test', [path.join(home, 'sdk')], home), path.join(home, 'sdk'));
  }
});

test('native Gradle task follows the actual stage flavor and rejects absent flavors', async t => {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-native-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  await mkdir(path.join(work, 'android/app'), { recursive: true });
  await writeFile(path.join(work, 'android/app/build.gradle'), `android {
    productFlavors {
        dsv {
            dimension 'environment'
        }
        prd {
            dimension 'environment'
        }
    }
}`);
  assert.equal(await gradleTask(work, 'dsv'), 'assembleDsvDebug');
  // Environment names are the project's: "prod" builds "prd" only because the manifest maps it.
  await assert.rejects(gradleTask(work, 'prod'), { code: 'STAGE_UNSUPPORTED' });
  assert.equal(await gradleTask(work, 'prod', undefined, { prod: 'prd' }), 'assemblePrdDebug');
  // The environment's own choice wins; it must be a flavor the project has.
  assert.equal(await gradleTask(work, 'hml', 'prd'), 'assemblePrdDebug');
  await assert.rejects(gradleTask(work, 'hml', 'inexistente'), { code: 'STAGE_UNSUPPORTED' });
  await assert.rejects(gradleTask(work, 'hml'), { code: 'STAGE_UNSUPPORTED' });
});

test('native collector ignores an APK left by an earlier build', async t => {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-artifact-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const output = path.join(work, 'android/app/build/outputs/apk/dsv/debug');
  await mkdir(output, { recursive: true });
  const old = path.join(output, 'old.apk');
  await writeFile(old, 'old');
  const cutoff = Date.now();
  await utimes(old, new Date(cutoff - 10000), new Date(cutoff - 10000));
  await assert.rejects(findArtifact(work, 'android', { since: cutoff }), { code: 'ARTIFACT_NOT_FOUND' });
  const fresh = path.join(output, 'fresh.apk');
  await writeFile(fresh, 'new');
  assert.equal((await findArtifact(work, 'android', { since: cutoff })).file, fresh);
});

test('o APK coletado é o da variante compilada, mesmo que outro mais novo esteja na pasta de saída', async t => {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-variant-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const make = async (flavor, ageMs) => {
    const dir = path.join(work, `android/app/build/outputs/apk/${flavor}/debug`);
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `app-${flavor}-debug.apk`);
    await writeFile(file, flavor);
    await writeFile(path.join(dir, 'output-metadata.json'), JSON.stringify({ applicationId: `com.exemplo.${flavor}`, variantName: `${flavor}Debug`, elements: [{ outputFile: path.basename(file) }] }));
    const when = new Date(Date.now() - ageMs);
    await utimes(file, when, when);
    return file;
  };
  const built = await make('alpha', 5000), other = await make('beta', 0);
  assert.equal((await findArtifact(work, 'android')).file, other, 'sem variante, o mais novo');
  assert.equal((await findArtifact(work, 'android', { variant: 'alphaDebug' })).file, built);
  assert.equal((await findArtifact(work, 'android', { variant: 'gamaDebug' })).file, other, 'variante sem metadados: volta ao mais novo, sem adivinhar');
});

test('native failures are classified from tool output and repaired at most once per cause', async t => {
  const { detectNativeCause } = await import('../../../../../../../src/contexts/build/domain/repair/native-cause.mjs');
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  assert.equal(detectNativeCause("error: The sandbox is not in sync with the Podfile.lock. Run 'pod install'", { xcode: true }).cause, 'pods-out-of-sync');
  assert.equal(detectNativeCause('[!] Unable to find a specification for `Foo`', { podInstall: true }).cause, 'pods-specs-outdated');
  assert.equal(detectNativeCause('run xcodebuild -runFirstLaunch', { xcode: true }).cause, 'xcode-first-launch');
  assert.deepEqual(detectNativeCause('You have not accepted the license agreements of the following SDK components:\n[Android SDK Platform 34].', { gradle: true }).components, ['Android SDK Platform 34']);
  assert.deepEqual(detectNativeCause("Failed to find target with hash string 'android-35'", { gradle: true }).packages, ['platforms;android-35']);
  assert.equal(detectNativeCause('Android Gradle plugin requires Java 17 to run. You are currently using Java 11.', { gradle: true }).javaMajor, 17);
  assert.equal(detectNativeCause('Unsupported class file major version 65', { gradle: true }).javaMajor, 21);
  assert.equal(detectNativeCause('Could not read workspace metadata from /x', { gradle: true }).cause, 'gradle-cache-corrupt');
  assert.equal(detectNativeCause('BUILD FAILED: compilation error', { gradle: true }), null);
  const { createRepairPolicy, nativeFailureCode } = await import('../../../../../../../src/contexts/build/domain/repair/native-repair.mjs');
  const policy = createRepairPolicy();
  assert.equal(policy.shouldRepair('gradle-cache-corrupt'), true); assert.equal(policy.shouldRepair('gradle-cache-corrupt'), false);
  assert.equal(policy.shouldRepair('xcode-first-launch'), false); assert.equal(nativeFailureCode(undefined), 'NATIVE_BUILD_FAILED');

  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  // Fake Gradle: corrupt cache until `--stop` runs, then succeeds; a second corruption is not repaired again.
  await writeFile(path.join(work, 'android/gradlew'), `#!/bin/bash
for a in "$@"; do if [ "$a" = "--stop" ]; then touch stopped; exit 0; fi; done
if [ -f stopped ] && [ ! -f "\${FAIL_TWICE:-none}" ]; then echo BUILD SUCCESSFUL; exit 0; fi
echo "Could not read workspace metadata from cache" >&2; exit 1
`);
  const options = { installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999999', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '--version']] }, nodePath: process.execPath, npmCliPath: process.execPath };
  const result = await runNativeBuild(options);
  assert.deepEqual(result.repairs.map(item => item.code), ['NATIVE_REPAIR_GRADLE']);
  await rm(path.join(work, 'stopped'));
  await writeFile(path.join(work, 'always'), '');
  await assert.rejects(runNativeBuild({ ...options, env: { FAIL_TWICE: 'always' } }), error => error.code === 'NATIVE_UNRECOVERED_GRADLE' && error.details.repairs.length === 1);
});

const exists = file => access(file).then(() => true, () => false);

test('curl dos pods desiste de conexão que quase não anda', async t => {
  const { curlStallGuard } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/repair/pod-download.mjs');
  const directory = path.join(await mkdtemp(path.join(tmpdir(), 'curl-guard-')), 'curl-home');
  t.after(() => rm(path.dirname(directory), { recursive: true, force: true }));
  const env = await curlStallGuard(directory);
  assert.equal(env.CURL_HOME, directory);
  assert.match(await readFile(path.join(directory, '.curlrc'), 'utf8'), /speed-time = 30\nspeed-limit = 20000/);
});

test('download de pod que falha: detecta a URL, retoma por Range até completar e guarda no cache do CocoaPods', async t => {
  const { detectNativeCause } = await import('../../../../../../../src/contexts/build/domain/repair/native-cause.mjs');
  const { repairNativeCause } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/repair/native-repair.mjs');
  const { downloadResumable, recoverPodDownload } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/repair/pod-download.mjs');
  const { Readable } = await import('node:stream');
  const output = "[!] Failed to download 'FullStory': [!] /usr/bin/curl -f -L -o /tmp/file.tgz https://cdn.example.test/x.tar.gz --create-dirs --retry 2";
  const detected = detectNativeCause(output, {});
  assert.deepEqual(detected, { cause: 'pods-download', pod: 'FullStory', url: 'https://cdn.example.test/x.tar.gz' });
  const body = Buffer.from('0123456789abcdefghij');
  const calls = [];
  // The first answer dies after 5 bytes (the stall); the resumed ones continue from where the file stopped.
  const open = async (_url, { rangeStart }) => {
    calls.push(rangeStart ?? 0);
    const from = rangeStart ?? 0, upto = calls.length === 1 ? 5 : body.length;
    const stream = Readable.from([body.subarray(from, upto)]);
    return Object.assign(stream, { statusCode: rangeStart ? 206 : 200, headers: rangeStart ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : { 'content-length': String(body.length) } });
  };
  const directory = await mkdtemp(path.join(tmpdir(), 'pod-dl-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'a.bin');
  assert.deepEqual(await downloadResumable('https://cdn.example.test/x.tar.gz', file, { open }), { bytes: 20 });
  assert.equal((await readFile(file)).toString(), body.toString());
  assert.deepEqual(calls, [0, 5]);
  const primed = [];
  const saved = await recoverPodDownload({ pod: 'FullStory', url: detected.url, directory: path.join(directory, 'work'), download: (_url, target) => writeFile(target, body).then(() => ({ bytes: 20 })), prime: async item => { primed.push([item.pod, item.url, (await readFile(item.archive)).length, path.basename(item.archive)]); return true; } });
  assert.equal(saved, true);
  assert.deepEqual(primed, [['FullStory', detected.url, 20, 'x.tar.gz']]);
  assert.equal(await recoverPodDownload({ pod: 'X', url: detected.url, directory: path.join(directory, 'w2'), download: async () => null, prime: async () => true }), false);
  assert.equal((await repairNativeCause({ cause: 'pods-download', pod: 'X' }, {})).action, 'download de X repetido');
  const list = detectNativeCause("[!] CDN: trunk Repo update failed - 1 error(s):\nCDN: trunk URL couldn't be downloaded: https://cdn.cocoapods.org/all_pods_versions_4_7_f.txt Response: Timeout was reached", {});
  assert.deepEqual(list, { cause: 'pods-download' });
  assert.equal((await repairNativeCause(list, {})).action, 'lista de pods pedida de novo ao site do CocoaPods');
});

test('o Ruby que roda o CocoaPods é achado no script de cada instalação: a do Homebrew, a de uma gem e a do Runner, com espaço na pasta', async t => {
  const { cocoaPodsRuby } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/repair/pod-download.mjs');
  const directory = await mkdtemp(path.join(tmpdir(), 'pod ruby-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const pod = path.join(directory, 'pod'), inner = path.join(directory, 'inner'), ruby = path.join(directory, 'ruby');
  await writeFile(ruby, Buffer.from([0xcf, 0xfa, 0xed, 0xfe]));
  await writeFile(inner, '#!/opt/ruby/bin/ruby\n');
  const found = async text => { await writeFile(pod, text); return (await cocoaPodsRuby(pod, {})); };
  assert.deepEqual(await found(`#!/bin/bash\nGEM_HOME="/opt/gems" exec "${inner}" "$@"\n`), { ruby: '/opt/ruby/bin/ruby', env: { GEM_HOME: '/opt/gems' } });
  assert.equal((await found('#!/opt/ruby/bin/ruby\n')).ruby, '/opt/ruby/bin/ruby');
  assert.equal((await found(`#!/bin/sh\nexec '${ruby}' '${inner}' "$@"\n`)).ruby, ruby);
});

test('pod sem binário: detecta pelo log real, recusa nome fora do padrão e refaz só a pasta daquele pod', async t => {
  const { detectNativeCause } = await import('../../../../../../../src/contexts/build/domain/repair/native-cause.mjs');
  const { repairNativeCause } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/repair/native-repair.mjs');
  const real = '/s/workspace/ios/App/Pods/VonageWebRTC/VonageWebRTC.xcframework/ios-arm64/VonageWebRTC.framework/VonageWebRTC: No such file or directory';
  assert.deepEqual(detectNativeCause(`error: ${real}`, { xcode: true }), { cause: 'pods-incomplete', pod: 'VonageWebRTC' });
  assert.deepEqual(detectNativeCause("ld: framework 'Foo-Bar.x' not found", { xcode: true }), { cause: 'pods-incomplete', pod: 'Foo-Bar.x' });
  const rsync = 'rsync(3838): error: /s/workspace/ios/App/Pods/MarketingCloud-SFMCSdk/Frameworks/SFMCSDK.xcframework/ios-arm64_x86_64-simulator/*: (l)stat: No such file or directory';
  assert.deepEqual(detectNativeCause(rsync, { xcode: true }), { cause: 'pods-incomplete', pod: 'MarketingCloud-SFMCSdk' });
  assert.equal(detectNativeCause(real, { gradle: true }), null);
  assert.equal(detectNativeCause('/w/Pods/../x/A.framework/A: No such file or directory', { xcode: true }), null);
  assert.equal(detectNativeCause("ld: framework '../etc' not found", { xcode: true }), null);

  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const work = path.join(await fixture(t), 'work');
  await mkdir(path.join(work, 'ios/App/App.xcworkspace'), { recursive: true });
  await mkdir(path.join(work, 'ios/App/Pods/VonageWebRTC'), { recursive: true });
  await mkdir(path.join(work, 'ios/App/Pods/Outro'), { recursive: true });
  const calls = [];
  const execute = async (command, directory) => { calls.push({ command, directory }); return { code: 0 }; };
  const applied = await repairNativeCause({ cause: 'pods-incomplete', pod: 'VonageWebRTC' }, { work, execute });
  assert.equal(applied.action, 'Pod VonageWebRTC refeito (pod install)');
  assert.deepEqual(calls, [{ command: ['pod', 'install'], directory: path.join(work, 'ios/App') }]);
  assert.equal(await exists(path.join(work, 'ios/App/Pods/VonageWebRTC')), false);
  assert.equal(await exists(path.join(work, 'ios/App/Pods/Outro')), true);
  calls.length = 0;
  assert.equal(await repairNativeCause({ cause: 'pods-incomplete', pod: '../App' }, { work, execute }), null);
  assert.equal(calls.length, 0);
  assert.equal(await exists(path.join(work, 'ios/App/App.xcworkspace')), true);
});

test('scheme do iPhone: o do ambiente, senão App; nenhum atalho por variável de ambiente', async () => {
  const { nativeSteps } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/steps/native-steps.mjs');
  const scheme = async profile => (await nativeSteps({ work: '/nao-usado', platform: 'ios', profile: { steps: [['npm', 'run', 'build']], ...profile } })).find(step => step.xcode).argv[2];
  assert.equal(await scheme({ scheme: 'App DSV' }), 'App DSV');
  assert.equal(await scheme({}), 'App');
});

test('Simulador compila com assinatura local ad hoc: sem ela o app perde as entitlements e o Acesso às Chaves falha (-34018)', async () => {
  const argv = async physicalDevice => (await nativeSteps({ work: '/nao-usado', platform: 'ios', profile: { steps: [['npm', 'run', 'build']] }, physicalDevice })).find(step => step.xcode).argv;
  const simulator = await argv(false);
  assert.ok(simulator.includes('CODE_SIGN_IDENTITY=-'));
  assert.ok(!simulator.some(arg => arg.startsWith('CODE_SIGNING_ALLOWED')));
  assert.ok(!(await argv(true)).includes('CODE_SIGN_IDENTITY=-'));
});

test('variáveis do Runner compatíveis com Appflow', async () => {
  const { runnerVariables } = await import('../../../../../../../src/contexts/sessions/domain/run/runner-variables.mjs');
  const vars = runnerVariables({ stage: 'dsv', platform: 'android', variant: 'brand', ref: 'origin/feature/x' }, 'id-1', 'a'.repeat(40));
  assert.equal(vars.CI_GIT_REF, 'feature/x');
  assert.equal(vars.CI_PLATFORM, 'android');
  assert.equal(vars.MR_ENVIRONMENT, 'dsv');
  assert.equal(vars.CI_BUILD_ID, 'id-1');
});

test('iOS usa o workspace do CocoaPods ou, sem ele, o projeto (Capacitor 8 com SPM)', async t => {
  const { mkdtemp, mkdir, rm } = await import('node:fs/promises');
  const os = await import('node:os'); const path = await import('node:path');
  const { xcodeContainer } = await import('../../../../../../../src/contexts/build/infrastructure/native/projects/xcode-project.mjs');
  const work = await mkdtemp(path.join(os.tmpdir(), 'xcode-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  await mkdir(path.join(work, 'ios/App/App.xcodeproj'), { recursive: true });
  assert.deepEqual(await xcodeContainer(work), { flag: '-project', path: 'ios/App/App.xcodeproj' });
  await mkdir(path.join(work, 'ios/App/App.xcworkspace'));
  assert.deepEqual(await xcodeContainer(work), { flag: '-workspace', path: 'ios/App/App.xcworkspace' });
});

test('Simulator compila x86_64 quando um pod exclui arm64 do Simulator; senão usa o do Mac', async t => {
  const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises');
  const os = await import('node:os'); const path = await import('node:path');
  const { simulatorArch } = await import('../../../../../../../src/contexts/build/infrastructure/native/projects/xcode-project.mjs');
  const pods = await mkdtemp(path.join(os.tmpdir(), 'pods-'));
  t.after(() => rm(pods, { recursive: true, force: true }));
  await mkdir(path.join(pods, 'Target Support Files/Pod'), { recursive: true });
  await writeFile(path.join(pods, 'Target Support Files/Pod/Pod.debug.xcconfig'), 'GCC_PREPROCESSOR_DEFINITIONS = $(inherited)\n');
  assert.equal(await simulatorArch(pods, 'arm64'), 'arm64');
  await writeFile(path.join(pods, 'Target Support Files/Pod/Pod.debug.xcconfig'), 'EXCLUDED_ARCHS[sdk=iphonesimulator*] = arm64\n');
  assert.equal(await simulatorArch(pods, 'arm64'), 'x86_64');
  assert.equal(await simulatorArch(pods, 'x64'), 'x86_64');
  assert.equal(await simulatorArch(path.join(pods, 'ausente'), 'arm64'), 'arm64');
});

test('passo nativo que falha mostra o caminho do workspace da sessão encurtado, também fora da pasta do app', async t => {
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const root = await fixture(t), workspace = path.join(root, 'workspace'), work = path.join(workspace, 'apps/app');
  await mkdir(work, { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  const script = `console.error('Error: Cannot find module ' + ${JSON.stringify(path.join(workspace, 'node_modules/@t/lib/index.js'))}); process.exit(1);`;
  const options = { installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999999', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '-e', script]] }, nodePath: process.execPath, npmCliPath: process.execPath };
  await assert.rejects(runNativeBuild(options));
  const dump = await readFile(path.join(root, 'native-step-1.log'), 'utf8');
  assert.match(dump, /<workspace>\/node_modules\/@t\/lib\/index\.js/);
  assert.doesNotMatch(dump, new RegExp(workspace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('a saída do Gradle entra no log inteira e em ordem, num bloco de erro, e o aviso ⚠ de um script vem em outro bloco, de aviso', async t => {
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const root = await fixture(t), work = path.join(root, 'workspace', 'app');
  await mkdir(work, { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  const output = ['FAILURE: Build failed with an exception.', '', '* What went wrong:', "A problem occurred configuring project ':app'.",
    "> Invalid configuration 'defaultConfig': Invalid value for property 'applicationId'", '', '* Try:', '> Run with --stacktrace option to get the stack trace.', 'BUILD FAILED in 18s'];
  const script = `console.log('⚠️  CHAVE_X não definida — applicationId ficará vazio'); console.error(${JSON.stringify(output.join('\n'))}); process.exit(1);`;
  await assert.rejects(runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999999', work, platform: 'android', stage: 'dsv',
    profile: { steps: [['node', '-e', script]] }, nodePath: process.execPath, npmCliPath: process.execPath }));
  const events = (await readFile(path.join(root, 'events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line)).filter(item => item.channel === 'build');
  const error = events.find(item => item.lines?.includes("> Invalid configuration 'defaultConfig': Invalid value for property 'applicationId'"));
  assert.equal(error?.severity, 'error');
  assert.deepEqual(error.lines, output.filter(line => line !== '' && line !== 'BUILD FAILED in 18s'));
  assert.equal(events.find(item => item.lines?.includes('Falhou em 18s'))?.severity, 'error', 'o veredito vem depois, com o tempo total');
  assert.equal(error.source, 'Compilação do app');
  const warning = events.find(item => item.lines?.includes('  1x ⚠️  CHAVE_X não definida — applicationId ficará vazio'));
  assert.equal(warning?.severity, 'warn');
  assert.notEqual(warning, error);
});

test('nome do artefato aceita espaço do nome do produto e recusa o resto', () => {
  for (const name of ['Minha Loja.app', 'app-dsv-debug.apk', 'App.ipa']) assert.equal(safeArtifactName(name), true, name);
  for (const name of [' App.app', 'App.app ', '../x.app', 'a/b.app', 'x;rm.app', '']) assert.equal(safeArtifactName(name), false, name);
});

test('compilação nativa recusa começar sem 3 GB livres, antes de qualquer passo de compilação', async t => {
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  await writeFile(path.join(work, 'android/gradlew'), '#!/bin/bash\ntouch compilou\n');
  const options = { installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999998', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '--version']] }, nodePath: process.execPath, npmCliPath: '/x', env: {} };
  await assert.rejects(runNativeBuild({ ...options, freeBytes: async () => 2 * 1024 ** 3 }), { code: 'NATIVE_DISK_INSUFFICIENT' });
  await assert.rejects(access(path.join(work, 'compilou')), { code: 'ENOENT' });
});

test('passo que fica sem disco no meio (ENOSPC do npm, "No space left" do xcodebuild ou do gradle) vira NATIVE_DISK_INSUFFICIENT, não falha do projeto', async t => {
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  for (const [index, line] of ['npm error code ENOSPC', 'error: unable to write file: No space left on device', 'There is not enough space on the disk'].entries()) {
    const root = await fixture(t), work = path.join(root, 'work');
    await mkdir(work, { recursive: true });
    await writeFile(path.join(work, 'package.json'), '{}');
    const options = { installJava: async () => null, sessionRoot: root, sessionId: `99999999-9999-4999-8999-99999999999${index}`, work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '-e', `console.error(${JSON.stringify(line)}); process.exit(1)`]] }, nodePath: process.execPath, npmCliPath: '/x', env: {} };
    await assert.rejects(runNativeBuild(options), { code: 'NATIVE_DISK_INSUFFICIENT' }, line);
  }
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(work, { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  await assert.rejects(runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999990', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '-e', 'console.error("falhou por outro motivo"); process.exit(1)']] }, nodePath: process.execPath, npmCliPath: '/x', env: {} }), error => error.code !== 'NATIVE_DISK_INSUFFICIENT');
});

test('productFlavors é lido pelas chaves, com qualquer indentação e com blocos dentro de cada flavor', async t => {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-native-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  await mkdir(path.join(work, 'android/app'), { recursive: true });
  await writeFile(path.join(work, 'android/app/build.gradle'), 'android {\n  productFlavors {\n    dsv {\n      dimension "e"\n      signingConfig { x { } }\n    }\n    create("prd") {\n      dimension "e"\n    }\n  }\n}\n');
  assert.equal(await gradleTask(work, 'dsv'), 'assembleDsvDebug');
  assert.equal(await gradleTask(work, 'prd'), 'assemblePrdDebug');
  await assert.rejects(gradleTask(work, 'x'), { code: 'STAGE_UNSUPPORTED' });
});

test('o ambiente da compilação guarda o PATH do sistema sob o nome que ele tem, sem criar um segundo', t => {
  const saved = { PATH: process.env.PATH };
  delete process.env.PATH; process.env.Path = '/sistema/bin';
  t.after(() => { delete process.env.Path; process.env.PATH = saved.PATH; });
  const env = nativeEnv({ nodePath: '/n/node' });
  assert.match(env.Path, /\/sistema\/bin/);
  assert.equal('PATH' in env, false);
});

test('o sdkmanager do reparo para quando a sessão é parada, sem esperar o fim', async t => {
  const sdk = await mkdtemp(path.join(tmpdir(), 'mr-sdk-'));
  t.after(() => rm(sdk, { recursive: true, force: true }));
  const bin = path.join(sdk, 'cmdline-tools/latest/bin');
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(bin, 'sdkmanager'), '#!/bin/sh\nexec sleep 30\n'); await chmod(path.join(bin, 'sdkmanager'), 0o755);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 200);
  const started = Date.now();
  const applied = await repairNativeCause({ cause: 'sdk-licenses' }, { work: sdk, platform: 'android', argv: [], execute: async () => ({ code: 0 }), childEnv: { ANDROID_HOME: sdk, PATH: process.env.PATH }, signal: controller.signal });
  assert.equal(applied, null);
  assert.ok(Date.now() - started < 10000);
});

test('assinatura recusada vira causa sem reparo no iPhone e no Android, e só no passo da ferramenta certa', async () => {
  const { createRepairPolicy, nativeFailureCode } = await import('../../../../../../../src/contexts/build/domain/repair/native-repair.mjs');
  const { detectNativeCause } = await import('../../../../../../../src/contexts/build/domain/repair/native-cause.mjs');
  assert.deepEqual(detectNativeCause('error: No signing certificate "iOS Development" found\n** BUILD FAILED **', { xcode: true }), { cause: 'signing' });
  assert.deepEqual(detectNativeCause('Keystore was tampered with, or password was incorrect', { gradle: true }), { cause: 'keystore' });
  assert.equal(detectNativeCause('Keystore was tampered with, or password was incorrect', { xcode: true }), null);
  assert.equal(nativeFailureCode('signing'), 'NATIVE_SIGNING_FAILED');
  // A build description signature line is normal xcodebuild output, and the missing team beats it.
  const noTeam = 'Build description signature: 233fd2d76f89147bc4ef28eefb3d67a9\nerror: Signing for "App" requires a development team. Select a development team in the Signing & Capabilities editor.';
  assert.deepEqual(detectNativeCause(noTeam, { xcode: true }), { cause: 'signing-team' });
  assert.equal(nativeFailureCode('signing-team'), 'NATIVE_SIGNING_NO_TEAM');
  assert.deepEqual(detectNativeCause('error: Failed Registering Bundle Identifier: The app identifier "br.com.exemplo.loja" cannot be registered to your development team because it is not available.\nerror: No profiles for \'br.com.exemplo.loja\' were found', { xcode: true }), { cause: 'signing-app-id' });
  assert.equal(nativeFailureCode('signing-app-id'), 'NATIVE_SIGNING_APP_ID');
  assert.equal(detectNativeCause('Build description signature: 233fd2d7', { xcode: true }), null);
  assert.equal(createRepairPolicy().shouldRepair('signing'), false);
});

test('build nativo na máquina da pessoa: arquivos locais da pasta, SDK do local.properties, variáveis do terminal e sem CI no Gradle', async t => {
  const { runNativeBuild } = await import('../../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs');
  const { fixture } = await import('../../../../../../support/core/helpers.mjs');
  const root = await fixture(t), work = path.join(root, 'workspace'), folder = path.join(root, 'pasta'), sdk = path.join(root, 'studio-sdk');
  await Promise.all([mkdir(path.join(work, 'android/app'), { recursive: true }), mkdir(path.join(folder, 'android/app/src/dsv'), { recursive: true }), mkdir(path.join(sdk, 'platform-tools'), { recursive: true })]);
  await writeFile(path.join(work, 'package.json'), '{}');
  await mkdir(path.join(root, 'jdk-do-terminal/bin'), { recursive: true });
  await writeFile(javaBinary(path.join(root, 'jdk-do-terminal')), '');
  await writeFile(path.join(folder, 'android/local.properties'), `sdk.dir=${sdk}\nstorePassword=segredo-do-keystore\n`);
  await writeFile(path.join(folder, 'android/app/src/dsv/google-services.json'), '{}');
  await writeFile(path.join(work, 'android/gradlew'), `#!/bin/bash
echo "CI=\${CI:-vazio} HOME_SDK=$ANDROID_HOME APP=$APP_ID JAVA=$JAVA_HOME"
[ -f android/app/src/dsv/google-services.json ] && echo "google-services presente"
echo "senha segredo-do-keystore"
`);
  await chmod(path.join(work, 'android/gradlew'), 0o755);
  const result = await runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999999', work, localSource: folder, platform: 'android', stage: 'dsv',
    profile: { steps: [['node', '-e', "console.log('CI do script=' + process.env.CI)"]] }, nodePath: process.execPath, npmCliPath: process.execPath,
    loginEnv: async () => ({ ...process.env, APP_ID: 'com.exemplo.loja', JAVA_HOME: path.join(root, 'jdk-do-terminal'), ANDROID_HOME: path.join(root, 'nao-existe'), CI: undefined }) });
  assert.equal(result.steps, 2);
  const log = await readFile(path.join(root, 'events.jsonl'), 'utf8');
  assert.match(log, /CI do script=true/, 'os passos do projeto seguem com CI');
  assert.match(log, new RegExp(`CI=vazio HOME_SDK=${sdk} APP=com.exemplo.loja JAVA=${path.join(root, 'jdk-do-terminal')}`), 'o Gradle roda como no terminal da pessoa');
  assert.match(log, /google-services presente/);
  assert.doesNotMatch(log, /segredo-do-keystore/);
});

const profile = ({ id, team, prefix = team, expires = '2099-01-01T00:00:00Z' }) => `<plist><dict><key>ExpirationDate</key><date>${expires}</date><key>TeamIdentifier</key><array><string>${team}</string></array><key>Entitlements</key><dict><key>application-identifier</key><string>${prefix}.${id}</string><key>get-task-allow</key><true/></dict></dict></plist>`;
const profilesIn = async files => {
  const dir = await mkdtemp(path.join(tmpdir(), 'profiles-'));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, `${name}.mobileprovision`), text);
  return dir;
};
const showSettings = targets => async () => ({ stdout: `aviso\n${JSON.stringify(targets)}` });

test('assinatura lê id e time finais do próprio Xcode: vários alvos, id por variável e script que muda o id', async () => {
  const targets = [
    { target: 'Pods-App', buildSettings: { PRODUCT_TYPE: 'com.apple.product-type.framework', PRODUCT_BUNDLE_IDENTIFIER: 'org.cocoapods.x' } },
    { target: 'Extensao', buildSettings: { PRODUCT_TYPE: 'com.apple.product-type.app-extension', PRODUCT_BUNDLE_IDENTIFIER: 'com.exemplo.loja.ext' } },
    { target: 'App', buildSettings: { PRODUCT_TYPE: 'com.apple.product-type.application', PRODUCT_BUNDLE_IDENTIFIER: 'com.exemplo.loja.prod' } },
  ];
  let seen;
  const run = async (file, args, options) => { seen = { file, args, options }; return showSettings(targets)(); };
  const argv = ['xcodebuild', '-workspace', 'ios/App/App.xcworkspace', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphoneos', 'build'];
  assert.deepEqual(await appSigningSettings('/w', argv, { run }), { appId: 'com.exemplo.loja.prod', team: undefined });
  assert.deepEqual(seen.args, ['-workspace', 'ios/App/App.xcworkspace', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphoneos', '-showBuildSettings', '-json']);
  assert.deepEqual(await appSigningSettings('/w', argv, { run: async () => { throw new Error('sem xcode'); } }), {});
});

test('perfil: id exato, prefixo diferente do time, expirado ignorado, curinga de outro time nunca vale', async () => {
  const dir = await profilesIn({
    curinga: profile({ id: '*', team: 'OUTROTIME1' }),
    velho: profile({ id: 'com.exemplo.loja.prod', team: 'VELHOTIME1', expires: '2020-01-01T00:00:00Z' }),
    outroId: profile({ id: 'com.exemplo.loja.dev', team: 'DEVTEAM001' }),
    certo: profile({ id: 'com.exemplo.loja.prod', team: 'MEUTIME001', prefix: 'PREFIXO999' }),
  });
  assert.equal(await developmentTeamFor({ appId: 'com.exemplo.loja.prod' }, [dir]), 'MEUTIME001');
  assert.equal(await developmentTeamFor({ appId: 'com.exemplo.loja.prod' }, [await profilesIn({ curinga: profile({ id: '*', team: 'OUTROTIME1' }) })]), null, 'sem perfil exato, o Xcode cria; curinga de outro time não assina');
  assert.equal(await developmentTeamFor({ appId: 'com.exemplo.loja.prod', team: 'TIMEDOPROJETO' }, [dir]), null, 'o time que o projeto já define é respeitado');
  assert.equal(await developmentTeamFor({ appId: 'com.exemplo.loja' }, [dir]), null, 'id parcial não casa');
});

test('iPhone físico compila com assinatura automática e registro do aparelho', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ios-steps-'));
  await writeFile(path.join(root, 'package.json'), '{"scripts":{}}');
  const steps = await nativeSteps({ work: root, platform: 'ios', physicalDevice: true });
  const xcode = steps.find(step => step.xcode).argv;
  assert.ok(xcode.includes('-allowProvisioningUpdates') && xcode.includes('-allowProvisioningDeviceRegistration'));
});
