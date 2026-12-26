import test from 'node:test';
import assert from 'node:assert/strict';
import { access, chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findSdkManager } from '../../../../../../src/contexts/toolchain/infrastructure/android/sdkmanager.mjs';
import { detectNativeCause } from '../../../../../../src/contexts/build/domain/native-cause.mjs';
import { repairNativeCause } from '../../../../../../src/contexts/build/infrastructure/native/compile/repair/native-repair.mjs';
import { runNativeBuild } from '../../../../../../src/contexts/build/infrastructure/native/compile/build/native-build.mjs';
import { buildFailureCause, createRepairPolicy, nativeFailureCode } from '../../../../../../src/contexts/build/domain/native-repair.mjs';
import { NATIVE_CAUSES } from '../../../../../../src/contexts/build/domain/native-repair.constants.mjs';
import { errorMessages } from '../../../../../../src/shared/domain/errors/error-messages.mjs';
import { presentItem } from '../../../../../../src/contexts/prerequisites/application/checks/doctor.mjs';
import { sdkItem } from '../../../../../../src/contexts/prerequisites/application/tools/check-native-tools.mjs';
import { collectArtifact } from '../../../../../../src/contexts/build/infrastructure/artifacts/collect.mjs';
import { handleMessage } from '../../../../../../src/mcp.mjs';
import { agentValidators, validators } from '../../../../../../electron/ipc/validation/ipc-schemas.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

const posix = process.platform !== 'win32';
const sdkWith = async (t, ...managers) => {
  const sdk = await mkdtemp(path.join(tmpdir(), 'mr-sdk-'));
  t.after(() => rm(sdk, { recursive: true, force: true }));
  for (const manager of managers) {
    await mkdir(path.dirname(path.join(sdk, manager)), { recursive: true });
    await writeFile(path.join(sdk, manager), '#!/bin/sh\necho "$@" >> "$ANDROID_HOME/sdkmanager.log"\n'); await chmod(path.join(sdk, manager), 0o755);
  }
  return sdk;
};

test('o sdkmanager de qualquer SDK é achado: latest, a maior versão numerada, o antigo tools/bin; nenhum devolve null', async t => {
  const none = await sdkWith(t);
  assert.equal(await findSdkManager(none, 'linux'), null);
  const latest = await sdkWith(t, 'cmdline-tools/latest/bin/sdkmanager', 'cmdline-tools/16.0/bin/sdkmanager');
  assert.deepEqual(await findSdkManager(latest, 'linux'), { file: path.join(latest, 'cmdline-tools/latest/bin/sdkmanager'), legacy: false });
  const numbered = await sdkWith(t, 'cmdline-tools/9.0/bin/sdkmanager', 'cmdline-tools/16.0/bin/sdkmanager', 'cmdline-tools/11.0/bin/sdkmanager', 'tools/bin/sdkmanager');
  assert.equal((await findSdkManager(numbered, 'linux')).file, path.join(numbered, 'cmdline-tools/16.0/bin/sdkmanager'));
  const old = await sdkWith(t, 'tools/bin/sdkmanager');
  assert.deepEqual(await findSdkManager(old, 'linux'), { file: path.join(old, 'tools/bin/sdkmanager'), legacy: true });
  assert.match((await findSdkManager(await sdkWith(t, 'cmdline-tools/latest/bin/sdkmanager.bat'), 'win32')).file, /sdkmanager\.bat$/);
});

test('o AGP real: plataforma, build-tools, licenças e SDK ausente são reconhecidos', () => {
  const platform = "FAILURE: Build failed with an exception.\n\n* What went wrong:\nA problem occurred configuring project ':app'.\n> Failed to find target with hash string 'android-35' in: /Users/ana/Library/Android/sdk\n\n* Try:";
  assert.deepEqual(detectNativeCause(platform, { gradle: true }), { cause: 'sdk-packages', packages: ['platforms;android-35'] });
  const buildTools = "* What went wrong:\nExecution failed for task ':app:checkDsvDebugAarMetadata'.\n> Failed to find Build Tools revision 35.0.0";
  assert.deepEqual(detectNativeCause(buildTools, { gradle: true }), { cause: 'sdk-packages', packages: ['build-tools;35.0.0'] });
  assert.deepEqual(detectNativeCause(buildTools.replace('Failed', 'failed'), { gradle: true }).packages, ['build-tools;35.0.0']);
  const licences = "* What went wrong:\nA problem occurred configuring project ':app'.\n> Failed to install the following Android SDK packages as some licences have not been accepted.\n     platforms;android-35 Android SDK Platform 35\n     build-tools;35.0.0 Android SDK Build-Tools 35\n  To build this project, accept the SDK license agreements and install the missing components using the Android Studio SDK Manager.";
  assert.deepEqual(detectNativeCause(licences, { gradle: true }), { cause: 'sdk-licenses', components: [], packages: ['platforms;android-35', 'build-tools;35.0.0'] });
  assert.equal(detectNativeCause('> License for package Android SDK Platform 35 not accepted.', { gradle: true }).cause, 'sdk-licenses');
  const location = "* What went wrong:\nA problem occurred configuring root project 'android'.\n> SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable or by setting the sdk.dir path in your project's local.properties file at '/w/android/local.properties'.";
  assert.deepEqual(detectNativeCause(location, { gradle: true }), { cause: 'sdk-location' });
  assert.equal(createRepairPolicy().shouldRepair('sdk-location'), false, 'instalar um SDK pede os termos da pessoa: não é reparo automático');
  assert.equal(nativeFailureCode('sdk-location'), 'NATIVE_SDK_MISSING');
  assert.match(errorMessages.NATIVE_SDK_MISSING, /Instale-o em Ajustes/);
  assert.equal(NATIVE_CAUSES['sdk-packages'].repairable && NATIVE_CAUSES['sdk-licenses'].repairable, true);
});

test('reparo do SDK: usa o sdkmanager que existir (numerado ou antigo) e, sem nenhum, instala só as Command-line Tools antes de pedir os pacotes', async t => {
  if (!posix) return;
  const run = (sdk, detected, extra = {}) => repairNativeCause(detected, { work: sdk, platform: 'android', argv: [], execute: async () => ({ code: 0 }), childEnv: { ANDROID_HOME: sdk, PATH: process.env.PATH }, hostPlatform: process.platform, ...extra });
  const packages = { cause: 'sdk-packages', packages: ['platforms;android-35', 'build-tools;35.0.0'] };
  const numbered = await sdkWith(t, 'cmdline-tools/16.0/bin/sdkmanager');
  const installs = [];
  const applied = await run(numbered, packages, { installTools: async options => { installs.push(options); } });
  assert.equal(installs.length, 0, 'o sdkmanager numerado do Android Studio basta');
  assert.match(applied.action, /^sdkmanager platforms;android-35 build-tools;35.0.0$/);
  assert.equal((await readFile(path.join(numbered, 'sdkmanager.log'), 'utf8')).trim(), 'platforms;android-35 build-tools;35.0.0');

  const empty = await sdkWith(t);
  await mkdir(path.join(empty, 'platform-tools'), { recursive: true });
  const placed = [];
  const installed = await run(empty, { cause: 'sdk-licenses', components: [], packages: ['platforms;android-35'] }, { installTools: async options => {
    placed.push(options.sdk);
    const file = path.join(empty, 'cmdline-tools/latest/bin/sdkmanager');
    await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, '#!/bin/sh\necho "$@" >> "$ANDROID_HOME/sdkmanager.log"\n'); await chmod(file, 0o755);
    return file;
  } });
  assert.deepEqual(placed, [empty]);
  assert.match(installed.action, /^Command-line Tools instalado no Android SDK; sdkmanager --licenses e platforms;android-35$/);
  assert.deepEqual((await readFile(path.join(empty, 'sdkmanager.log'), 'utf8')).trim().split('\n'), ['--licenses', 'platforms;android-35']);

  const offline = await sdkWith(t);
  assert.equal(await run(offline, packages, { installTools: async () => { throw new Error('sem rede'); } }), null, 'sem como instalar, o reparo diz que não pôde: o erro final é o do pacote');
  const legacy = await sdkWith(t, 'tools/bin/sdkmanager');
  assert.match((await run(legacy, packages, { installTools: async () => { throw new Error('sem rede'); } })).action, /^sdkmanager /, 'o antigo serve quando não dá para instalar o novo');
  assert.equal(await run(numbered, { cause: 'sdk-packages', packages: ['../x'] }), null);
});

test('a compilação Android repara sozinha a plataforma que falta num SDK sem latest e roda de novo', async t => {
  if (!posix) return;
  const root = await fixture(t), work = path.join(root, 'work');
  const sdk = await sdkWith(t);
  const manager = path.join(sdk, 'cmdline-tools/16.0/bin/sdkmanager');
  await mkdir(path.dirname(manager), { recursive: true });
  await writeFile(manager, '#!/bin/sh\ntouch "$ANDROID_HOME/platform-installed"\n'); await chmod(manager, 0o755);
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  await writeFile(path.join(work, 'android/gradlew'), `#!/bin/bash
if [ -f "$ANDROID_HOME/platform-installed" ]; then echo BUILD SUCCESSFUL; exit 0; fi
printf "* What went wrong:\\nA problem occurred configuring project ':app'.\\n> Failed to find target with hash string 'android-35' in: $ANDROID_HOME\\n" >&2; exit 1
`);
  const result = await runNativeBuild({ sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999991', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '--version']] }, nodePath: process.execPath, npmCliPath: process.execPath, env: { ANDROID_HOME: sdk }, installJava: async () => null });
  assert.deepEqual(result.repairs.map(item => item.code), ['NATIVE_REPAIR_SDK_PACKAGES']);
  assert.match(result.repairs[0].action, /sdkmanager platforms;android-35/);
});

test('falha que o Runner não sabe reparar traz a causa que o Gradle deu, curta, e o xcodebuild a sua linha de erro', async t => {
  const gradle = "FAILURE: Build failed with an exception.\n\n* What went wrong:\nExecution failed for task ':app:processDsvDebugMainManifest'.\n> Manifest merger failed : Attribute application@label value=(@string/app_name) is also present\n\n* Try:\n> Run with --stacktrace option\n\nBUILD FAILED in 1s";
  assert.equal(buildFailureCause(gradle, { gradle: true }), 'Manifest merger failed : Attribute application@label value=(@string/app_name) is also present');
  assert.equal(buildFailureCause("* What went wrong:\nExecution failed for task ':app:x'.\n\n* Try:", { gradle: true }), "Execution failed for task ':app:x'.");
  assert.equal(buildFailureCause(`* What went wrong:\n> ${'a'.repeat(400)}\n\n* Try:`, { gradle: true }).length, 200);
  assert.equal(buildFailureCause("/w/src/Main.kt:3:5: error: cannot find symbol\nBUILD FAILED", { gradle: true }), 'cannot find symbol');
  assert.equal(buildFailureCause("/w/ios/App/AppDelegate.swift:12:5: error: cannot find 'Foo' in scope\n** BUILD FAILED **", { xcode: true }), "cannot find 'Foo' in scope");
  assert.equal(buildFailureCause('qualquer coisa', {}), undefined);
  if (!posix) return;
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  await writeFile(path.join(work, 'package.json'), '{}');
  await writeFile(path.join(work, 'android/gradlew'), "#!/bin/bash\nprintf \"* What went wrong:\\nExecution failed for task ':app:x'.\\n> Duplicate class com.acme.Foo found\\n\\n* Try:\\n\" >&2; exit 1\n");
  await assert.rejects(runNativeBuild({ installJava: async () => null, sessionRoot: root, sessionId: '99999999-9999-4999-8999-999999999992', work, platform: 'android', stage: 'dsv', profile: { steps: [['node', '--version']] }, nodePath: process.execPath, npmCliPath: process.execPath }),
    error => error.code === 'NATIVE_BUILD_FAILED' && error.details.cause === 'Duplicate class com.acme.Foo found');
});

test('Ajustes: SDK com adb e sem Command-line Tools é um aviso com Atualizar, nunca falta nem bloqueio', () => {
  assert.deepEqual(sdkItem([{ home: true, adb: true, manager: true }]).status, 'ok');
  const warn = sdkItem([{ home: true, adb: true, manager: false }]);
  assert.deepEqual([warn.status, warn.code, warn.message], ['warn', 'SDK_TOOLS_OUTDATED', 'Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.']);
  const shown = presentItem(warn);
  assert.equal(shown.prerequisite.installId, 'android-cmdline-tools');
  assert.match(shown.action, /Atualizar/);
  assert.doesNotMatch(shown.action, /instala o Android SDK/);
  assert.equal(sdkItem([{ home: true, adb: false, manager: false }]).message, 'O Android SDK está incompleto.');
  assert.equal(sdkItem([{ home: false, adb: false, manager: false }]).message, 'O Android SDK não foi encontrado.');
  assert.equal(sdkItem([{ home: true, adb: false, manager: true }, { home: true, adb: true, manager: false }]).status, 'warn');
  assert.equal(presentItem(sdkItem([{ home: false, adb: false, manager: false }])).prerequisite.installId, 'android-sdk');
});

test('o id do app vem do APK que o Gradle gerou: com flavor e sufixo, e pelo output-metadata.json quando o aapt2 não lê', async t => {
  const root = await fixture(t), work = path.join(root, 'work');
  const dir = path.join(work, 'android/app/build/outputs/apk/dsv/debug');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'app-dsv-debug.apk'), 'apk');
  await writeFile(path.join(dir, 'output-metadata.json'), JSON.stringify({ version: 3, applicationId: 'br.acme.loja.dsv', variantName: 'dsvDebug', elements: [{ type: 'SINGLE', outputFile: 'app-dsv-debug.apk' }] }));
  const receipt = await collectArtifact({ root, sessionId: 'flavor-suffix', work, platform: 'android', since: 0, prefer: '.apk', provenance: {} });
  assert.equal(receipt.appId, 'br.acme.loja.dsv');
  await writeFile(path.join(dir, 'output-metadata.json'), JSON.stringify({ applicationId: 'br.acme.outro', elements: [{ outputFile: 'app-hml-debug.apk' }, { outputFile: 'app-prd-debug.apk' }] }));
  assert.equal((await collectArtifact({ root, sessionId: 'flavor-other', work, platform: 'android', since: 0, prefer: '.apk', provenance: {} })).appId, null, 'metadados de outro arquivo não valem: não se adivinha');
});

test('MCP: o aviso das ferramentas de linha de comando não bloqueia e Atualizar roda sem pedir os termos do Android SDK', async () => {
  const seen = [];
  const call = async (channel, payload) => {
    seen.push([channel, payload]);
    if (channel === 'doctor.run') return { prerequisites: [{ id: 'sdk', status: 'warn', code: 'SDK_TOOLS_OUTDATED', message: 'Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.', prerequisite: { installId: 'android-cmdline-tools' } }] };
    return { id: 'android-cmdline-tools', status: 'installed' };
  };
  const use = async (name, args) => JSON.parse((await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, call, '1')).result.content[0].text.replace(/^[^{]*(?={)/, '') || '{}');
  const check = await use('prerequisites_check', {});
  assert.equal(check.ready, true);
  assert.equal(check.pending[0].install, 'android-cmdline-tools');
  const reply = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'prerequisite_install', arguments: { id: 'android-cmdline-tools' } } }, call, '1');
  assert.equal(reply.result.isError, undefined);
  assert.deepEqual(seen.at(-1), ['doctor.install', { id: 'android-cmdline-tools', wait: true }]);
  assert.equal(agentValidators['doctor.install']({ id: 'android-cmdline-tools', wait: true }), true);
  assert.equal(validators['doctor.install']({ id: 'android-cmdline-tools' }), true, 'sem acceptLicenses: não há termos a aceitar nesta atualização');
  assert.equal(validators['doctor.install']({ id: 'android-sdk' }), false, 'o SDK inteiro continua pedindo o aceite');
});

test('terminal da pessoa: ANDROID_HOME, JAVA_HOME e PATH do perfil completam o app aberto pelo Dock, sem trocar o que o app já tem', async () => {
  const { readLoginEnv, withLoginEnv } = await import('../../../../../../src/contexts/toolchain/infrastructure/environment/login/login-env.mjs');
  const printed = `ruído do perfil\n@@runner-env@@\0ANDROID_HOME=/Users/ana/sdk\0ANDROID_SDK_ROOT=\0JAVA_HOME=/jdk/21\0PATH=/opt/homebrew/bin:/usr/bin\0`;
  let seen;
  const read = await readLoginEnv({ platform: 'darwin', env: { SHELL: '/bin/zsh' }, exec: async (file, args) => { seen = [file, ...args]; return { stdout: printed }; } });
  assert.deepEqual(read, { ANDROID_HOME: '/Users/ana/sdk', JAVA_HOME: '/jdk/21', PATH: '/opt/homebrew/bin:/usr/bin' });
  assert.deepEqual(seen.slice(0, 4), ['/bin/zsh', '-i', '-l', '-c']);
  const completed = await withLoginEnv({ PATH: '/usr/bin:/bin', JAVA_HOME: '/do-app', HOME: '/h' }, { load: async () => read });
  assert.equal(completed.JAVA_HOME, '/do-app', 'o que o app já tem vence');
  assert.equal(completed.ANDROID_HOME, '/Users/ana/sdk');
  assert.equal(completed.PATH, '/usr/bin:/bin:/opt/homebrew/bin');
  assert.deepEqual(await readLoginEnv({ platform: 'win32' }), {}, 'no Windows o ambiente do sistema já é completo');
  assert.deepEqual(await readLoginEnv({ platform: 'linux', exec: async () => { throw new Error('perfil travou'); } }), {}, 'perfil que trava não derruba o build');
});

test('arquivos locais da pasta (SDK, Firebase, chaves) chegam ao workspace; o versionado fica, links e o que está fora não entram', async t => {
  const { carryLocalFiles } = await import('../../../../../../src/contexts/build/infrastructure/native/branch/local-files.mjs');
  const root = await fixture(t), from = path.join(root, 'pasta'), to = path.join(root, 'workspace');
  for (const file of ['android/local.properties', 'android/app/google-services.json', 'android/app/src/dsv/google-services.json', 'android/app/release.jks', 'ios/App/GoogleService-Info.plist', 'android/app/build.gradle', 'android/app/src/dsv/outro.json']) {
    await mkdir(path.dirname(path.join(from, file)), { recursive: true });
    await writeFile(path.join(from, file), `da pasta: ${file}`);
  }
  await mkdir(path.join(to, 'android/app'), { recursive: true });
  await writeFile(path.join(to, 'android/app/google-services.json'), 'versionado');
  await writeFile(path.join(root, 'fora.json'), 'x');
  await symlink(path.join(root, 'fora.json'), path.join(from, 'android/keystore.properties'));
  const placed = await carryLocalFiles({ from, to });
  assert.deepEqual(placed.sort(), ['android/app/release.jks', 'android/app/src/dsv/google-services.json', 'android/local.properties', 'ios/App/GoogleService-Info.plist']);
  assert.equal(await readFile(path.join(to, 'android/app/google-services.json'), 'utf8'), 'versionado');
  assert.equal(await access(path.join(to, 'android/app/build.gradle')).then(() => true, () => false), false);
  assert.deepEqual(await carryLocalFiles({ from: path.join(root, 'nao-existe'), to }), []);
  assert.deepEqual(await carryLocalFiles({ from, to: path.join(root, 'so-ios'), platform: 'ios' }), ['ios/App/GoogleService-Info.plist'], 'sessão iOS não leva arquivos do Android');
  assert.deepEqual((await carryLocalFiles({ from, to: path.join(root, 'so-android'), platform: 'android' })).sort(), ['android/app/google-services.json', 'android/app/release.jks', 'android/app/src/dsv/google-services.json', 'android/local.properties'], 'sessão Android não leva arquivos do iOS');
});

test('sdk.dir do local.properties: o SDK que existe é o que a pessoa usa; o de outro computador é trocado pelo da máquina', async t => {
  const { adoptSdkDir, sdkDirIn } = await import('../../../../../../src/contexts/build/infrastructure/native/branch/local-files.mjs');
  const root = await fixture(t), work = path.join(root, 'work'), studio = path.join(root, 'studio'), mine = path.join(root, 'meu');
  await mkdir(path.join(work, 'android'), { recursive: true }); await mkdir(studio);
  assert.equal(await adoptSdkDir({ work, fallback: mine }), null, 'sem local.properties o SDK do ambiente vale');
  await writeFile(path.join(work, 'android/local.properties'), `sdk.dir=${studio}\n`);
  assert.equal(await adoptSdkDir({ work, fallback: mine }), studio);
  await writeFile(path.join(work, 'android/local.properties'), '## gerado\nsdk.dir=/Users/outra-pessoa/Library/Android/sdk\nndk.dir=/x\n');
  assert.equal(await adoptSdkDir({ work, fallback: mine }), mine);
  assert.equal(sdkDirIn(await readFile(path.join(work, 'android/local.properties'), 'utf8')), mine);
  assert.match(await readFile(path.join(work, 'android/local.properties'), 'utf8'), /ndk\.dir=\/x/);
  assert.equal(sdkDirIn('sdk.dir=C\\:\\\\Users\\\\ana\\\\Sdk'), 'C:\\Users\\ana\\Sdk');
});

test('terminal da pessoa: a leitura fica guardada enquanto os arquivos do perfil não mudam; editar o perfil lê de novo', async t => {
  const { readLoginEnvCached } = await import('../../../../../../src/contexts/toolchain/infrastructure/environment/login/login-env.mjs');
  const home = await fixture(t), file = path.join(home, 'login-env.json');
  await writeFile(path.join(home, '.zshrc'), 'export JAVA_HOME=/jdk/21\n');
  let reads = 0;
  const read = async () => { reads += 1; return { JAVA_HOME: '/jdk/21' }; };
  const options = { platform: 'darwin', env: { HOME: home, SHELL: '/bin/zsh' }, file, read };
  assert.deepEqual(await readLoginEnvCached(options), { JAVA_HOME: '/jdk/21' });
  assert.deepEqual(await readLoginEnvCached(options), { JAVA_HOME: '/jdk/21' });
  assert.equal(reads, 1, 'a segunda abertura não espera o perfil do terminal');
  await writeFile(path.join(home, '.zshrc'), 'export JAVA_HOME=/jdk/17 # editado\n');
  await readLoginEnvCached(options);
  assert.equal(reads, 2, 'perfil editado: pergunta de novo');
  let finish; const slow = new Promise(resolve => { finish = resolve; });
  assert.deepEqual(await readLoginEnvCached({ ...options, now: () => Date.now() + 25 * 3600000, read: async () => { reads++; await slow; return {}; } }), { JAVA_HOME: '/jdk/21' });
  assert.equal(reads, 3, 'depois de um dia: responde na hora e pergunta de novo por trás');
  finish();
  await writeFile(path.join(home, '.zshrc'), 'export JAVA_HOME=/jdk/11 # editado de novo\n');
  assert.deepEqual(await readLoginEnvCached({ ...options, read: async () => ({}) }), { JAVA_HOME: '/jdk/21' }, 'terminal que não respondeu a tempo: vale a última leitura boa');
});

test('terminal da pessoa: proxy, certificado, Java e propriedades do Gradle entram; só o que o Runner não escolheu, e credencial nunca vai para o disco', async t => {
  const { readLoginEnv, readLoginEnvCached, withLoginEnv } = await import('../../../../../../src/contexts/toolchain/infrastructure/environment/login/login-env.mjs');
  const printed = `@@runner-env@@\0https_proxy=http://proxy.empresa:8080\0NO_PROXY=localhost\0NODE_EXTRA_CA_CERTS=/certs/ca.pem\0JAVA_TOOL_OPTIONS=-Xmx2g\0ORG_GRADLE_PROJECT_cache=/c\0OVERRIDE_JAVA_VERSION=17\0HOME=/h\0OUTRA=1\0`;
  const read = await readLoginEnv({ platform: 'darwin', env: { SHELL: '/bin/zsh' }, exec: async (file, args) => { assert.match(args.at(-1), /env -0/); return { stdout: printed }; } });
  assert.deepEqual(Object.keys(read).sort(), ['JAVA_TOOL_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'NO_PROXY', 'ORG_GRADLE_PROJECT_cache', 'OVERRIDE_JAVA_VERSION', 'https_proxy']);
  const completed = await withLoginEnv({ PATH: '/usr/bin', HTTPS_PROXY: 'http://do-app:1', NO_PROXY: 'do-app' }, { load: async () => read });
  assert.equal(completed.HTTPS_PROXY, 'http://do-app:1');
  assert.equal(completed.https_proxy, undefined, 'a mesma configuração em outra caixa não duplica a do Runner');
  assert.equal(completed.NO_PROXY, 'do-app');
  assert.equal(completed.NODE_EXTRA_CA_CERTS, '/certs/ca.pem');

  const home = await fixture(t), file = path.join(home, 'login-env.json');
  await writeFile(path.join(home, '.zshrc'), 'export X=1\n');
  const options = { platform: 'darwin', env: { HOME: home, SHELL: '/bin/zsh' }, file };
  const secret = { https_proxy: 'http://ana:segredo@proxy:8080', JAVA_HOME: '/jdk' };
  assert.deepEqual(await readLoginEnvCached({ ...options, read: async () => secret }), secret, 'em memória o valor vale');
  assert.equal(await readFile(file, 'utf8').catch(() => null), null, 'com usuário:senha@ nada é gravado');
  for (const vars of [{ ORG_GRADLE_PROJECT_repoToken: 'abc' }, { JAVA_TOOL_OPTIONS: '-Dhttp.proxyPassword=x' }]) {
    await readLoginEnvCached({ ...options, read: async () => vars });
    assert.equal(await readFile(file, 'utf8').catch(() => null), null);
  }
  await readLoginEnvCached({ ...options, read: async () => ({ JAVA_HOME: '/jdk' }) });
  assert.match(await readFile(file, 'utf8'), /JAVA_HOME/);
  await writeFile(path.join(home, '.zshrc'), 'export X=2 # editado\n');
  const agent = path.join(home, 'agente.sock'); await writeFile(agent, '');
  let asked = 0;
  const withAgent = { ...options, read: async () => { asked += 1; return { JAVA_HOME: '/jdk', SSH_AUTH_SOCK: agent }; } };
  await readLoginEnvCached(withAgent); await readLoginEnvCached(withAgent);
  assert.equal(asked, 1, 'o endereço do agente SSH não é segredo: a leitura fica guardada');
  await unlink(agent); await readLoginEnvCached(withAgent);
  assert.equal(asked, 2, 'agente SSH que não existe mais: pergunta de novo');
  await readLoginEnvCached({ ...options, now: () => Date.now() + 25 * 3600000, read: async () => secret });
  assert.equal(await readFile(file, 'utf8').catch(() => null), null, 'uma leitura com credencial apaga a cópia antiga');
});

test('arquivos locais: a chave que o keystore.properties aponta por caminho relativo vai junto; grande demais é avisado; o versionado vence', async t => {
  const { carryLocalFiles } = await import('../../../../../../src/contexts/build/infrastructure/native/branch/local-files.mjs');
  const root = await fixture(t), from = path.join(root, 'pasta'), to = path.join(root, 'sessao');
  await mkdir(path.join(from, 'android/app/keys'), { recursive: true }); await mkdir(path.join(from, 'android/chaves'), { recursive: true }); await mkdir(path.join(to, 'android/app/keys'), { recursive: true });
  await writeFile(path.join(from, 'android/keystore.properties'), 'storeFile=keys/release.p12\nkeyAlias=a\n');
  await writeFile(path.join(from, 'android/app/keys/release.p12'), 'chave');
  await writeFile(path.join(from, 'android/key.properties'), 'storeFile=chaves/grande.p12\n');
  await writeFile(path.join(from, 'android/chaves/grande.p12'), Buffer.alloc(1024 * 1024 + 1));
  await writeFile(path.join(from, 'android/app/other.properties'), 'x=1');
  await writeFile(path.join(to, 'android/app/keys/release.p12'), 'versionada');
  const skipped = [];
  const placed = await carryLocalFiles({ from, to, platform: 'android', onSkip: (relative, bytes) => skipped.push([relative, bytes]) });
  assert.deepEqual(placed.sort(), ['android/key.properties', 'android/keystore.properties']);
  assert.equal(await readFile(path.join(to, 'android/app/keys/release.p12'), 'utf8'), 'versionada');
  assert.deepEqual(skipped, [['android/chaves/grande.p12', 1024 * 1024 + 1]]);
  const fresh = path.join(root, 'outra');
  await carryLocalFiles({ from, to: fresh, platform: 'android' });
  assert.equal(await readFile(path.join(fresh, 'android/app/keys/release.p12'), 'utf8'), 'chave');
});
