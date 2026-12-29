import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { constants, writeFileSync } from 'node:fs';
import { access, chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { androidAbi, installAndroidEmulator } from '../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-emulator.mjs';
import { installCommandLineTools } from '../../../../../../../src/contexts/toolchain/infrastructure/install/android/command-line-tools.mjs';
import { installAndroidSdk } from '../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { installCocoaPods } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/cocoapods/install-cocoapods.mjs';
import { RUBY_VERSION } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/cocoapods/install-cocoapods.constants.mjs';
import { installGit } from '../../../../../../../src/contexts/toolchain/infrastructure/install/common/git/install-git.mjs';
import { installIosSimulatorRuntime } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/simulator/install-ios-simulator.mjs';
import { installJdk } from '../../../../../../../src/contexts/toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { installStatus } from '../../../../../../../src/contexts/toolchain/infrastructure/install/common/archive/install-archive.mjs';
import { installWebDriverAgent, wdaSourceDir } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/webdriveragent/install-webdriveragent.mjs';
import { WDA_VERSION } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/webdriveragent/install-webdriveragent.constants.mjs';
import { resolveBinary } from '../../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const script = body => `#!/bin/sh\n${body}\n`;
const exists = file => access(file).then(() => true, () => false);

async function pack(root, name, files) {
  const source = path.join(root, `src-${name}`);
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(source, file)), { recursive: true });
    await writeFile(path.join(source, file), body); await chmod(path.join(source, file), 0o755);
  }
  const archive = path.join(root, `${name}.tar`);
  const tops = [...new Set(Object.keys(files).map(file => file.split('/')[0]))];
  await promisify(execFile)(await resolveBinary('tar'), ['-cf', archive, '-C', source, ...tops]);
  return readFile(archive);
}

function serve(t, routes) {
  const requested = [];
  t.mock.method(http, 'get', (url, _options, callback) => {
    const { pathname } = new URL(String(url)), body = routes[pathname];
    requested.push(pathname);
    const request = new EventEmitter(); request.setTimeout = () => request;
    const response = new PassThrough(); response.statusCode = body === undefined ? 404 : 200; response.headers = body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) };
    process.nextTick(() => { callback(response); response.end(body); });
    return request;
  });
  return requested;
}

const javaScript = major => script(`printf 'openjdk version "${major}.0.1" 2026-01-01\\n' >&2`);

async function jdkRoute(root, { major = 21, bad = false } = {}) {
  const release = `jdk-${major}.0.1+1`, top = process.platform === 'darwin' ? `${release}/Contents/Home/bin/java` : `${release}/bin/java`;
  const archive = await pack(root, 'jdk', { [top]: javaScript(major) });
  const asset = { release_name: release, binary: { package: { link: 'http://127.0.0.1/jdk.tar.gz', name: 'jdk.tar.gz', checksum: bad ? '0'.repeat(64) : sha('sha256', archive) } } };
  return { '/api/21/hotspot': JSON.stringify([asset]), '/api/17/hotspot': JSON.stringify([asset]), '/jdk.tar.gz': archive };
}
const jdkOptions = (root, extra = {}) => ({ root, platform: process.platform, arch: process.arch, apiUrl: 'http://127.0.0.1/api', allowLoopbackHttp: true, env: {}, retryDelayMs: 1, ...extra });
const jdkHome = (root, major) => path.join(root, `jdk-${major}`, ...(process.platform === 'darwin' ? ['Contents', 'Home'] : []));

test('JDK: baixa o do fornecedor, confere, instala em dataDir e responde java -version; repetir não baixa de novo', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  const requested = serve(t, await jdkRoute(root));
  const steps = [];
  const result = await installJdk(21, jdkOptions(toolchains, { onProgress: event => steps.push(event.step) }));
  assert.equal(result.home, jdkHome(toolchains, 21));
  assert.ok(await exists(path.join(result.home, 'bin/java')));
  assert.deepEqual([...new Set(steps)], ['download', 'verify', 'extract', 'done']);
  const before = requested.length;
  await installJdk(21, jdkOptions(toolchains));
  assert.equal(requested.length, before, 'um JDK que já responde não baixa nada');
});

test('JDK: arquivo que não confere é descartado e nada fica instalado', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  serve(t, await jdkRoute(root, { bad: true }));
  await assert.rejects(installJdk(21, jdkOptions(toolchains)), { code: 'TOOLCHAIN_CHECKSUM_MISMATCH' });
  assert.equal(await exists(path.join(toolchains, 'jdk-21')), false);
});

test('JDK: versão não suportada e link fora do fornecedor são recusados', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  await assert.rejects(installJdk(8, jdkOptions(toolchains)), { code: 'TOOLCHAIN_UNSUPPORTED' });
  const routes = await jdkRoute(root), asset = JSON.parse(routes['/api/21/hotspot']);
  asset[0].binary.package.link = 'http://evil.example/jdk.tar.gz';
  const requested = serve(t, { ...routes, '/api/21/hotspot': JSON.stringify(asset) });
  await assert.rejects(installJdk(21, jdkOptions(toolchains)), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.deepEqual(requested, ['/api/21/hotspot']);
});

async function sdkRoutes(root, { arch = process.arch } = {}) {
  const host = { darwin: 'macosx', linux: 'linux', win32: 'windows' }[process.platform], hostArch = { x64: 'x64', arm64: 'aarch64' }[arch];
  const manager = script([
    'for arg in "$@"; do case "$arg" in --sdk_root=*) sdk="${arg#--sdk_root=}";; esac; done',
    'echo "$*" >> "$sdk/sdkmanager-calls"',
    'if [ "$1" = "--sdk_root=$sdk" ] && [ "$2" = "--licenses" ]; then for n in 1 2 3 4 5; do echo "Accept? (y/N): "; read a; echo "$a" >> "$sdk/licenses-answers"; done; exit 0; fi',
    'echo "Accept? (y/N): "; read a; echo "$a" > "$sdk/last-answers"',
    'for arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$sdk/$(echo "$arg" | tr ";" "/")"; echo "50%";; esac; done',
  ].join('\n'));
  const archive = await pack(root, 'cmdline', { 'cmdline-tools/bin/sdkmanager': manager });
  const entry = (os, osArch, file) => `<archive><complete><size>1</size><checksum type="sha1">${sha('sha1', archive)}</checksum><url>${file}</url></complete><host-os>${os}</host-os>${osArch ? `<host-arch>${osArch}</host-arch>` : ''}</archive>`;
  const manifest = `<repo><remotePackage path="cmdline-tools;latest"><archives>${entry('other', null, 'other.zip')}${entry(host, hostArch, 'commandlinetools-test_latest.zip')}${entry(host, 'other-arch', 'wrong-arch.zip')}</archives></remotePackage></repo>`;
  return { '/repo/repository2-3.xml': manifest, '/repo/commandlinetools-test_latest.zip': archive };
}
const sdkOptions = (root, extra = {}) => ({ acceptLicenses: true, root: path.join(root, 'toolchains'), sdk: path.join(root, 'sdk'), javaHome: root, platform: process.platform, arch: process.arch, repositoryUrl: 'http://127.0.0.1/repo/', allowLoopbackHttp: true, env: {}, retryDelayMs: 1, ...extra });

test('Android SDK: sem aceite explícito das licenças nada é baixado nem aceito', async t => {
  const root = await fixture(t);
  const requested = serve(t, await sdkRoutes(root));
  await assert.rejects(installAndroidSdk(sdkOptions(root, { acceptLicenses: undefined })), { code: 'ANDROID_LICENSE_NOT_ACCEPTED' });
  await assert.rejects(installAndroidSdk(sdkOptions(root, { acceptLicenses: 'true' })), { code: 'ANDROID_LICENSE_NOT_ACCEPTED' });
  assert.deepEqual(requested, []);
  assert.equal(await exists(path.join(root, 'sdk')), false);
});

test('Android SDK: ferramentas de linha de comando, licenças aceitas por pedido, plataforma e build-tools pedidos', async t => {
  const root = await fixture(t);
  serve(t, await sdkRoutes(root));
  const steps = [];
  const result = await installAndroidSdk(sdkOptions(root, { apiLevel: 35, buildTools: '35.0.0', onProgress: event => steps.push(event) }));
  const sdk = path.join(root, 'sdk');
  assert.deepEqual(result, { id: 'android-sdk', home: sdk, apiLevel: 35, buildTools: '35.0.0' });
  for (const expected of ['cmdline-tools/latest/bin/sdkmanager', 'platform-tools', 'platforms/android-35', 'build-tools/35.0.0']) assert.ok(await exists(path.join(sdk, expected)), expected);
  assert.match(await readFile(path.join(sdk, 'licenses-answers'), 'utf8'), /^(y\n)+$/);
  assert.deepEqual([...new Set(steps.map(event => event.step))], ['download', 'verify', 'extract', 'licenses', 'packages', 'done']);
  assert.ok(steps.some(event => event.step === 'packages' && event.percent === 50));
});

test('Android SDK: cmdline-tools já instaladas não baixam de novo; parâmetros inválidos são recusados antes da rede', async t => {
  const root = await fixture(t);
  const requested = serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root));
  const archives = () => requested.filter(name => name.endsWith('.zip')).length, before = archives();
  await installAndroidSdk(sdkOptions(root, { apiLevel: 34, buildTools: '34.0.0' }));
  assert.equal(archives(), before);
  await assert.rejects(installAndroidSdk(sdkOptions(root, { buildTools: '../36' })), { code: 'CONFIG_INVALID' });
  await assert.rejects(installAndroidSdk(sdkOptions(root, { apiLevel: '36' })), { code: 'CONFIG_INVALID' });
});

test('ferramentas de linha de comando que faltam: só elas entram no SDK da pessoa, sem termos, sem pacotes, e as que ela já tem em pasta numerada bastam para o resto', async t => {
  const root = await fixture(t);
  const requested = serve(t, await sdkRoutes(root));
  const sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'platform-tools'), { recursive: true });
  await writeFile(path.join(sdk, 'platform-tools/adb'), 'adb');
  await installCommandLineTools(sdkOptions(root, { acceptLicenses: undefined, sdk }));
  assert.ok(await exists(path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager')));
  assert.equal(await exists(path.join(sdk, 'sdkmanager-calls')), false, 'nenhum pacote foi pedido nem licença aceita');
  assert.equal(await readFile(path.join(sdk, 'platform-tools/adb'), 'utf8'), 'adb', 'o resto do SDK fica como estava');
  assert.equal(requested.filter(name => name.endsWith('.zip')).length, 1);
});

test('Android SDK: o sdkmanager numerado do Android Studio é usado e as Command-line Tools não são baixadas de novo', async t => {
  const root = await fixture(t);
  const requested = serve(t, await sdkRoutes(root));
  const sdk = path.join(root, 'sdk');
  const manager = path.join(sdk, 'cmdline-tools/16.0/bin/sdkmanager');
  await mkdir(path.dirname(manager), { recursive: true });
  await writeFile(manager, script('for arg in "$@"; do case "$arg" in --sdk_root=*) sdk="${arg#--sdk_root=}";; esac; done\necho "$*" >> "$sdk/numbered-calls"\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$sdk/$(echo "$arg" | tr ";" "/")";; esac; done'));
  await chmod(manager, 0o755);
  await installAndroidSdk(sdkOptions(root));
  assert.equal(requested.filter(name => name.endsWith('.zip')).length, 0);
  assert.match(await readFile(path.join(sdk, 'numbered-calls'), 'utf8'), /platform-tools/);
});

/** The package with a Ruby that is only a shell: `gem` runs `body` and `pod` answers. */
async function cocoaPodsRoute(t, root, body) {
  const at = name => `portable-ruby/${RUBY_VERSION}/bin/${name}`;
  const archive = await pack(root, `ruby-${body.length}`, { [at('ruby')]: script('case "$1" in -r*) exit 0;; esac\nexec /bin/sh "$@"'), [at('gem')]: body, [at('pod')]: 'echo "$1 home=$GEM_HOME opt=$RUBYOPT"' });
  const requested = serve(t, { '/ruby.tar.gz': archive });
  return { requested, options: { root: path.join(root, 'toolchains'), home: path.join(root, 'toolchains/coco pods'), platform: 'darwin', allowLoopbackHttp: true, retryDelayMs: 1, env: {}, url: 'http://127.0.0.1/ruby.tar.gz', sha256: sha('sha256', archive) } };
}

test('CocoaPods: instala com Ruby próprio, sem o do Mac nem os gems de quem chama; repetir não baixa de novo', async t => {
  const root = await fixture(t), steps = [];
  const { requested, options } = await cocoaPodsRoute(t, root, 'echo "$*" > "$(dirname "$0")/asked"');
  const { home } = await installCocoaPods({ ...options, onProgress: event => steps.push(event.step) });
  assert.equal((await readFile(path.join(home, 'ruby/bin/asked'), 'utf8')).trim(), 'install cocoapods -v 1.16.2 --no-document --norc');
  const asked = await promisify(execFile)(path.join(home, 'bin/pod'), ['install'], { env: { PATH: '/usr/bin:/bin', GEM_HOME: '/outro', RUBYOPT: '-rnada' } });
  assert.equal(asked.stdout.trim(), 'install home= opt=');
  assert.deepEqual([...new Set(steps)], ['download', 'verify', 'extract', 'gems', 'done']);
  await installCocoaPods(options);
  assert.equal(requested.length, 1);
  await assert.rejects(installCocoaPods({ ...options, platform: 'linux' }), { code: 'TOOLCHAIN_UNSUPPORTED' });
  await assert.rejects(installCocoaPods({ ...options, version: '1.x; rm' }), { code: 'CONFIG_INVALID' });
});

test('CocoaPods: o RubyGems que continua escrevendo passa do prazo de silêncio', async t => {
  const root = await fixture(t);
  const slow = await cocoaPodsRoute(t, root, 'for i in 1 2 3 4 5 6 7 8; do echo "Fetching gem $i" >&2; sleep 0.3; done');
  await installCocoaPods({ ...slow.options, idleMs: 1500 });
});

test('CocoaPods: o RubyGems que cala é interrompido e não deixa instalação pela metade', async t => {
  const { options } = await cocoaPodsRoute(t, await fixture(t), 'sleep 5');
  await assert.rejects(installCocoaPods({ ...options, idleMs: 800 }), { code: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' });
  assert.equal(await exists(options.home), false);
});

for (const [name, said, code] of [
  ['a rede', "Unable to download data from https://rubygems.org/ - Errno::ECONNREFUSED: Failed to open TCP connection to 127.0.0.1:9 (Connection refused - connect(2) for 127.0.0.1 port 9)", 'TOOLCHAIN_DOWNLOAD_INTERRUPTED'],
  ['o certificado', 'ERROR:  SSL verification error at depth 0: self-signed certificate (18)', 'TOOLCHAIN_DOWNLOAD_CERTIFICATE'],
  ['o disco cheio', 'Errno::ENOSPC: No space left on device', 'TOOLCHAIN_INSTALL_FAILED'],
]) test(`CocoaPods: ${name} que falha vira a frase certa e não deixa instalação pela metade`, async t => {
  const { options } = await cocoaPodsRoute(t, await fixture(t), `echo "${said}" >&2; exit 1`);
  await assert.rejects(installCocoaPods(options), { code });
  assert.equal(await exists(options.home), false);
});

test('CocoaPods: o pacote que não confere não tira o que havia', async t => {
  const { options } = await cocoaPodsRoute(t, await fixture(t), 'exit 0');
  await mkdir(options.home, { recursive: true });
  await assert.rejects(installCocoaPods({ ...options, sha256: '0'.repeat(64) }), { code: 'TOOLCHAIN_CHECKSUM_MISMATCH' });
  assert.equal(await exists(options.home), true);
});

test('Emulador: a imagem usa a ABI do processador', () => {
  assert.equal(androidAbi('arm64'), 'arm64-v8a');
  assert.equal(androidAbi('x64'), 'x86_64');
  assert.throws(() => androidAbi('ia32'), { code: 'TOOLCHAIN_UNSUPPORTED' });
});

const fakeAvdTools = async sdk => {
  await mkdir(path.join(sdk, 'emulator'), { recursive: true });
  await writeFile(path.join(sdk, 'emulator/package.xml'), '<localPackage path="emulator" obsolete="false">');
  await writeFile(path.join(sdk, 'cmdline-tools/latest/bin/avdmanager'), script('echo "$*" >> "$ANDROID_SDK_ROOT/avdmanager-calls"; cat > "$ANDROID_SDK_ROOT/avdmanager-answers"; while [ $# -gt 0 ]; do [ "$1" = --name ] && echo "$2" >> "$ANDROID_SDK_ROOT/avds"; shift; done'), { mode: 0o755 });
  await writeFile(path.join(sdk, 'emulator/emulator'), script('[ "$1" = -list-avds ] && cat "$ANDROID_SDK_ROOT/avds" 2>/dev/null; exit 0'), { mode: 0o755 });
};

test('Emulador: instala emulator e a imagem da ABI, cria o AVD do Runner e confere pela lista; repetir não recria', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root));
  await fakeAvdTools(sdk);
  const steps = [];
  const result = await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', apiLevel: 36, onProgress: event => steps.push(event.step) }));
  assert.deepEqual(result, { id: 'android-emulator', avd: 'mobile-runner-36', apiLevel: 36, abi: 'arm64-v8a' });
  assert.match(await readFile(path.join(sdk, 'sdkmanager-calls'), 'utf8'), new RegExp(`--sdk_root=${sdk} emulator\n--sdk_root=${sdk} system-images;android-36;google_apis;arm64-v8a\n`));
  assert.equal(await readFile(path.join(sdk, 'avdmanager-calls'), 'utf8'), 'create avd --name mobile-runner-36 --package system-images;android-36;google_apis;arm64-v8a\n');
  assert.equal(await readFile(path.join(sdk, 'avdmanager-answers'), 'utf8'), 'no\n');
  assert.match(await readFile(path.join(sdk, 'last-answers'), 'utf8'), /^(y\n)+$/, 'a chamada do emulador recebe as respostas das licenças');
  assert.equal(steps.filter(step => step === 'done').length, 1);
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', apiLevel: 36 }));
  assert.equal((await readFile(path.join(sdk, 'avdmanager-calls'), 'utf8')).split('\n').length, 2, 'o AVD que já existe não é recriado');
});

test('Emulador: AVD de outra pessoa com o mesmo nome não é sobrescrito e sem aceite das licenças nada acontece', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  const requested = serve(t, await sdkRoutes(root));
  await assert.rejects(installAndroidEmulator(sdkOptions(root, { acceptLicenses: false })), { code: 'ANDROID_LICENSE_NOT_ACCEPTED' });
  assert.deepEqual(requested, []);
  await installAndroidSdk(sdkOptions(root));
  await fakeAvdTools(sdk);
  await writeFile(path.join(sdk, 'avds'), 'mobile-runner-36\nPixel_8\n');
  await installAndroidEmulator(sdkOptions(root, { arch: 'x64' }));
  assert.equal(await exists(path.join(sdk, 'avdmanager-calls')), false);
});

test('Emulador: emulator -list-avds que falha não vira lista vazia', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root));
  await fakeAvdTools(sdk);
  await writeFile(path.join(sdk, 'emulator/emulator'), script('exit 3'), { mode: 0o755 });
  await assert.rejects(installAndroidEmulator(sdkOptions(root, { arch: 'x64', accelerationProbe: async () => 'READY' })), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.equal(await exists(path.join(sdk, 'avdmanager-calls')), false);
});

const fakeXcode = async (root, { runtimes, version = 0, download = 'echo "Downloading iOS 18.2 Simulator: 40.5%"; printf "iOS 18.2 (18.2 - 22C150) - com.apple.CoreSimulator.SimRuntime.iOS-18-2\\n" >> "$RUNTIMES"' } = {}) => {
  const xcodebuild = path.join(root, 'xcodebuild'), xcrun = path.join(root, 'xcrun'), list = path.join(root, 'runtimes');
  await writeFile(list, runtimes ?? '');
  await writeFile(xcodebuild, script(`[ "$1" = -version ] && { echo Xcode 16; exit ${version}; }; RUNTIMES='${list}'; echo "$*" > '${path.join(root, 'xcodebuild-args')}'; ${download}`), { mode: 0o755 });
  await writeFile(xcrun, script(`cat '${list}'`), { mode: 0o755 });
  return { xcodebuild, xcrun };
};

test('Runtime do iOS: baixa a plataforma iOS com progresso e confere o runtime pelo simctl', async t => {
  const root = await fixture(t), tools = await fakeXcode(root);
  const events = [];
  const result = await installIosSimulatorRuntime({ ...tools, platform: 'darwin', onProgress: event => events.push(event) });
  assert.deepEqual(result, { id: 'ios-simulator-runtime' });
  assert.equal((await readFile(path.join(root, 'xcodebuild-args'), 'utf8')).trim(), '-downloadPlatform iOS');
  assert.ok(events.some(event => event.step === 'platform' && event.percent === 40));
  assert.equal(events.at(-1).step, 'done');
});

test('Runtime do iOS: runtime já instalado não baixa; sem Xcode e fora do Mac são recusados', async t => {
  const root = await fixture(t), tools = await fakeXcode(root, { runtimes: 'iOS 17.5 (17.5 - 21F79) - com.apple.CoreSimulator.SimRuntime.iOS-17-5\n' });
  await installIosSimulatorRuntime({ ...tools, platform: 'darwin' });
  assert.equal(await exists(path.join(root, 'xcodebuild-args')), false);
  const noXcode = await fakeXcode(await fixture(t), { version: 1 });
  await assert.rejects(installIosSimulatorRuntime({ ...noXcode, platform: 'darwin', probeXcode: async () => ({ ok: false, reason: 'LICENSE' }) }), { code: 'XCODE_LICENSE_REQUIRED' });
  await assert.rejects(installIosSimulatorRuntime({ ...noXcode, platform: 'darwin', probeXcode: async () => ({ ok: false, reason: 'MISSING' }) }), { code: 'XCODE_REQUIRED' });
  assert.equal(await exists(path.join(path.dirname(noXcode.xcodebuild), 'xcodebuild-args')), false);
  await assert.rejects(installIosSimulatorRuntime({ ...tools, platform: 'linux' }), { code: 'TOOLCHAIN_UNSUPPORTED' });
  const failing = await fakeXcode(await fixture(t), { download: 'exit 1' });
  await assert.rejects(installIosSimulatorRuntime({ ...failing, platform: 'darwin' }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
});

test('Git: no Mac abre o instalador da Apple; com as ferramentas já instaladas não abre nada; fora do Mac é recusado', async t => {
  const root = await fixture(t), opened = path.join(root, 'opened');
  const xcodeSelect = path.join(root, 'xcode-select'), git = path.join(root, 'git');
  await writeFile(git, script('echo git version 2.39'), { mode: 0o755 });
  await writeFile(xcodeSelect, script(`if [ "$1" = -p ]; then [ -f '${path.join(root, 'tools')}' ] && echo /Library/Developer/CommandLineTools && exit 0; exit 2; fi; echo "$*" > '${opened}'`), { mode: 0o755 });
  const steps = [];
  const result = await installGit({ xcodeSelect, git, platform: 'darwin', onProgress: event => steps.push(event.step) });
  assert.deepEqual(result, { id: 'git', pending: true });
  assert.equal((await readFile(opened, 'utf8')).trim(), '--install');
  assert.deepEqual(steps, ['system-installer']);
  await writeFile(path.join(root, 'tools'), ''); await rm(opened);
  assert.deepEqual(await installGit({ xcodeSelect, git, platform: 'darwin' }), { id: 'git' });
  assert.equal(await exists(opened), false);
  await assert.rejects(installGit({ xcodeSelect, git, platform: 'win32' }), { code: 'TOOLCHAIN_UNSUPPORTED' });
});

test('Git: segundo pedido com o instalador da Apple já aberto continua em espera; outra falha é erro', async t => {
  const root = await fixture(t), git = path.join(root, 'git'), xcodeSelect = path.join(root, 'xcode-select');
  await writeFile(git, script('echo git version 2.39'), { mode: 0o755 });
  await writeFile(xcodeSelect, script('[ "$1" = -p ] && exit 2; echo "xcode-select: note: Command line tools are already installed. Use \\"Software Update\\" in System Settings" >&2; exit 1'), { mode: 0o755 });
  assert.deepEqual(await installGit({ xcodeSelect, git, platform: 'darwin' }), { id: 'git', pending: true });
  await writeFile(xcodeSelect, script('[ "$1" = -p ] && exit 2; echo "boom" >&2; exit 1'), { mode: 0o755 });
  await assert.rejects(installGit({ xcodeSelect, git, platform: 'darwin' }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.equal(installStatus({ id: 'git', pending: true }), 'waiting');
  assert.equal(installStatus({ id: 'git' }), 'installed');
  assert.equal(installStatus(undefined), 'installed');
});

// The fake sdkmanager writes `bytes` into .sdk, then waits for the test to see the progress and release it.
const downloadingSdkmanager = (bytes, { lines = '', after = '' } = {}) => script([
  'for arg in "$@"; do case "$arg" in --sdk_root=*) sdk="${arg#--sdk_root=}";; esac; done',
  'echo "Accept? (y/N): "; read a',
  'case "$*" in *--licenses*) exit 0;; esac',
  lines,
  `mkdir -p "$sdk/.sdk"; head -c ${bytes} /dev/zero > "$sdk/.sdk/part"`,
  'n=0; while [ ! -f "$sdk/go" ] && [ $n -lt 400 ]; do sleep 0.05; n=$((n+1)); done; sleep 0.3',
  after,
  'rm -f "$sdk/.sdk/part" "$sdk/go"',
  'mkdir -p "$sdk/emulator" "$sdk/system-images/android-36/google_apis/arm64-v8a"',
  'case "$*" in *" emulator") echo \'<localPackage path="emulator" obsolete="false">\' > "$sdk/emulator/package.xml";; esac',
].filter(Boolean).join('\n'));
const release = sdk => writeFileSync(path.join(sdk, 'go'), '');

test('sdkmanager: o arquivo baixado, os bytes recebidos e a extração chegam como progresso (saída real, separada por \\r)', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root));
  await writeFile(path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager'), downloadingSdkmanager(3000, { lines: [
    'printf "WARNING: The SDK Manager CLI tool (sdkmanager) is deprecated.\\n"',
    'printf "\\rhttps://dl.google.com/android/repository/sys-img/google_apis/arm64-v8a-36_r01.zip...\\n"'].join('\n'),
    after: 'printf "\\rUnzipping system-images/android-36...\\n"; sleep 0.2' }), { mode: 0o755 });
  await fakeAvdTools(sdk);
  const events = [];
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', pollMs: 20, onProgress: event => { events.push(event); if (event.receivedBytes >= 3000) release(sdk); } }));
  const emulator = events.filter(imageStep);
  assert.ok(emulator.some(event => event.detail === 'arm64-v8a-36_r01.zip'), 'diz o que está baixando');
  assert.ok(emulator.some(event => event.receivedBytes === 3000 && event.detail === 'arm64-v8a-36_r01.zip'), 'conta os bytes recebidos');
  assert.ok(emulator.some(event => event.detail === 'system-images/android-36'), 'diz o que está extraindo');
  assert.equal(events.filter(event => event.step === 'licenses' && event.receivedBytes !== undefined).length, 0);
});

const sizedPackage = (name, sizes, { channel = 'channel-0', hosts } = {}) => `<remotePackage path="${name}"><channelRef ref="${channel}"/><archives>${hosts
  ? hosts.map(([os, arch], index) => `<archive><complete><size>${sizes[index]}</size><checksum type="sha1">${'a'.repeat(40)}</checksum><url>${name.replace(/\W/g, '-')}-${os}.zip</url></complete><host-os>${os}</host-os>${arch ? `<host-arch>${arch}</host-arch>` : ''}</archive>`).join('')
  : `<archive><complete><size>${sizes[0]}</size><checksum type="sha1">${'a'.repeat(40)}</checksum><url>${name.replace(/\W/g, '-')}.zip</url></complete></archive>`}</archives></remotePackage>`;
const hostName = { darwin: 'macosx', linux: 'linux', win32: 'windows' }[process.platform];

async function totalsFixture(t, { withSysImg = true, bytes = 2500 } = {}) {
  const root = await fixture(t), sdk = path.join(root, 'sdk'), routes = await sdkRoutes(root);
  const main = routes['/repo/repository2-3.xml'].replace('</repo>', [
    sizedPackage('emulator', [999], { channel: 'channel-2', hosts: [[hostName, 'x64'], [hostName, 'aarch64']] }),
    sizedPackage('emulator', [2000, 2000], { hosts: [[hostName, 'x64'], [hostName, 'aarch64']] }),
    sizedPackage('platform-tools', [16000000], { hosts: [[hostName]] }),
    sizedPackage('platforms;android-36', [65000000]), sizedPackage('build-tools;36.0.0', [64000000], { hosts: [[hostName]] }), '</repo>'].join(''));
  const image = `<repo>${sizedPackage('system-images;android-36;google_apis;arm64-v8a', [3000])}</repo>`;
  serve(t, { ...routes, '/repo/repository2-3.xml': main, ...(withSysImg ? { '/repo/sys-img/google_apis/sys-img2-3.xml': image } : {}) });
  await installAndroidSdk(sdkOptions(root));
  await fakeAvdTools(sdk);
  await rm(path.join(sdk, 'emulator/package.xml'));
  await writeFile(path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager'), downloadingSdkmanager(bytes), { mode: 0o755 });
  return { root, sdk };
}

// O pacote do emulador e a imagem do sistema são baixados em duas chamadas (a aceleração é conferida entre elas): cada uma tem o próprio total.
const releaseWhenDone = (sdk, bytes) => event => { if (event.step === 'packages' ? event.receivedBytes >= 2500 : (event.percent === 100 || event.receivedBytes >= bytes)) release(sdk); };
const imageStep = event => event.step === 'emulator' || event.step === 'system-image';

test('Progresso: o total de cada etapa vem do tamanho dos arquivos do repositório (emulador estável, depois a imagem) e vira porcentagem', async t => {
  const { root, sdk } = await totalsFixture(t);
  const events = [];
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', pollMs: 20, onProgress: event => { events.push(event); releaseWhenDone(sdk, 2500)(event); } }));
  const sized = events.filter(event => imageStep(event) && event.totalBytes);
  assert.deepEqual([...new Set(sized.map(event => event.totalBytes))], [2000, 3000], 'o emulador do canal estável para este processador, depois a imagem');
  assert.deepEqual(sized.at(-1), { step: 'system-image', percent: 83, receivedBytes: 2500, totalBytes: 3000 });
});

test('Progresso: passando do total o avanço é limitado a 100% e não se repete', async t => {
  const { root, sdk } = await totalsFixture(t, { bytes: 7000 });
  const events = [];
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', pollMs: 20, onProgress: event => { events.push(event); releaseWhenDone(sdk, 7000)(event); } }));
  assert.equal(events.filter(event => imageStep(event) && event.percent === 100).length, 2, 'uma vez em cada etapa');
});

test('Progresso: sem o repositório da imagem a etapa da imagem segue só com os bytes, sem total', async t => {
  const { root, sdk } = await totalsFixture(t, { withSysImg: false });
  const events = [];
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', pollMs: 20, onProgress: event => { events.push(event); releaseWhenDone(sdk, 2500)(event); } }));
  const emulator = events.filter(imageStep);
  assert.ok(emulator.some(event => event.receivedBytes === 2500 && event.totalBytes === undefined && event.percent === undefined));
});

test('Progresso: o total da etapa de pacotes soma só o que o sdkmanager vai baixar (o já instalado fica de fora)', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk'), routes = await sdkRoutes(root);
  serve(t, { ...routes, '/repo/repository2-3.xml': routes['/repo/repository2-3.xml'].replace('</repo>', [sizedPackage('platform-tools', [16000000], { hosts: [[hostName]] }), sizedPackage('platforms;android-36', [65000000]), sizedPackage('build-tools;36.0.0', [64000000], { hosts: [[hostName]] }), '</repo>'].join('')) });
  const totals = async () => { const events = []; await installAndroidSdk(sdkOptions(root, { onProgress: event => events.push(event) })); return [...new Set(events.filter(event => event.step === 'packages' && event.totalBytes).map(event => event.totalBytes))]; };
  assert.deepEqual(await totals(), [145000000]);
  await mkdir(path.join(sdk, 'platforms/android-36'), { recursive: true });
  await writeFile(path.join(sdk, 'platforms/android-36/package.xml'), '<package/>');
  assert.deepEqual(await totals(), [80000000]);
});

const wdaOptions = (root, extra = {}) => ({ root, platform: 'darwin', allowLoopbackHttp: true, env: {}, retryDelayMs: 1, url: 'http://127.0.0.1/wda.tgz', ...extra });

test('WebDriverAgent: baixa o pacote fixado, confere o SHA-512, instala o projeto em dataDir e não baixa de novo', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  const archive = await pack(root, 'wda', { 'package/WebDriverAgent.xcodeproj/project.pbxproj': '// project', 'package/package.json': '{"version":"17.2.1"}' });
  const requested = serve(t, { '/wda.tgz': archive });
  const result = await installWebDriverAgent(wdaOptions(toolchains, { sha512: sha('sha512', archive) }));
  assert.equal(result.source, wdaSourceDir(toolchains));
  assert.equal(result.version, WDA_VERSION);
  assert.ok(await exists(path.join(result.source, 'WebDriverAgent.xcodeproj/project.pbxproj')));
  await installWebDriverAgent(wdaOptions(toolchains, { sha512: sha('sha512', archive) }));
  assert.equal(requested.length, 1, 'o projeto que já está lá não baixa nada');
});

test('WebDriverAgent: pacote que não confere com o SHA-512 fixado é descartado e nada fica instalado', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  const archive = await pack(root, 'wda', { 'package/WebDriverAgent.xcodeproj/project.pbxproj': '// project' });
  serve(t, { '/wda.tgz': archive });
  await assert.rejects(installWebDriverAgent(wdaOptions(toolchains)), { code: 'TOOLCHAIN_CHECKSUM_MISMATCH' });
  assert.equal(await exists(wdaSourceDir(toolchains)), false);
});

test('o instalador usa o SDK que a detecção usa quando ele existe e é gravável; variável apontando para pasta inexistente é ignorada', async t => {
  const { installTargetSdk } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs');
  const { androidSdkPath } = await import('../../../../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs');
  const own = await fixture(t);
  assert.equal(await installTargetSdk({ ANDROID_HOME: own }), own);
  assert.equal(androidSdkPath({ ANDROID_HOME: path.join(own, 'nao-existe'), ANDROID_SDK_ROOT: own }), own);
  assert.notEqual(androidSdkPath({ ANDROID_HOME: path.join(own, 'nao-existe') }), path.join(own, 'nao-existe'));
});

test('sdkmanager que falha por tempo esgotado: conexão, nunca bloqueio; com proxy de usuário e senha ignorado, a mensagem diz isso', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('echo "java.net.SocketTimeoutException: Connect timed out" >&2; exit 1'));
  await chmod(manager, 0o755);
  const previous = process.env.HTTPS_PROXY;
  t.after(() => { if (previous === undefined) delete process.env.HTTPS_PROXY; else process.env.HTTPS_PROXY = previous; });
  delete process.env.HTTPS_PROXY;
  await assert.rejects(installAndroidSdk(sdkOptions(root)), { code: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' });
  process.env.HTTPS_PROXY = 'http://usuario:senha@proxy.example.invalid:8080';
  await assert.rejects(installAndroidSdk(sdkOptions(root)), { code: 'TOOLCHAIN_PROXY_CREDENTIALS' });
});

test('Runtime do iOS: Xcode anterior ao 15 não baixa e diz que é antigo', async t => {
  const root = await fixture(t), tools = await fakeXcode(root);
  await writeFile(tools.xcodebuild, script('[ "$1" = -version ] && { echo Xcode 14.3; exit 0; }; echo "$*" > \'' + path.join(root, 'xcodebuild-args') + '\''), { mode: 0o755 });
  await assert.rejects(installIosSimulatorRuntime({ ...tools, platform: 'darwin' }), { code: 'XCODE_TOO_OLD' });
  assert.equal(await exists(path.join(root, 'xcodebuild-args')), false, 'o download nem começou');
});

test('SDK que a pessoa já usa (fora da pasta do Runner) recebe o cmdline-tools; o que passa dela continua recusado', async t => {
  const { mkdtemp, realpath, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const root = await fixture(t), mine = await realpath(await mkdtemp(path.join(tmpdir(), 'runner-user-sdk-')));
  t.after(() => rm(mine, { recursive: true, force: true }));
  serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root, { sdk: mine }));
  assert.ok(await exists(path.join(mine, 'cmdline-tools/latest/bin/sdkmanager')));
});

test('o ambiente que lista os aparelhos virtuais leva as variáveis do Windows e a pasta dos AVDs', async () => {
  const { emulatorEnv } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-emulator.mjs');
  const env = emulatorEnv('/sdk', 'win32', { PATH: 'p', SystemRoot: 'C:\\Windows', ANDROID_AVD_HOME: 'D:\\avd' });
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.ANDROID_AVD_HOME, 'D:\\avd');
  assert.equal(env.ANDROID_SDK_ROOT, '/sdk');
  assert.equal(emulatorEnv('/sdk', 'linux', { PATH: 'p' }).ANDROID_AVD_HOME, undefined);
});

test('cancelar a instalação no Windows derruba a árvore de processos, mas nunca o pid de um processo que já terminou', async () => {
  const { killTreeOnAbort } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/common/installer/watched-installer.mjs');
  const { EventEmitter } = await import('node:events');
  const killed = [];
  const kill = async pid => { killed.push(pid); };
  const running = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null });
  const aborted = new AbortController();
  killTreeOnAbort(running, aborted.signal, { platform: 'win32', kill });
  aborted.abort();
  const finished = Object.assign(new EventEmitter(), { pid: 7, exitCode: null, signalCode: null });
  const later = new AbortController();
  killTreeOnAbort(finished, later.signal, { platform: 'win32', kill });
  finished.exitCode = 0; finished.emit('exit', 0);
  later.abort();
  const other = new AbortController();
  killTreeOnAbort({ pid: 9 }, other.signal, { platform: 'linux', kill });
  other.abort();
  assert.deepEqual(killed, [4242]);
});

test('arquitetura do computador: sysctl que falha não vira x64 em silêncio', async () => {
  const { hostAvdArchitecture } = await import('../../../../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs');
  const mac = ask => hostAvdArchitecture({ platform: 'darwin', arch: 'x64', ask });
  assert.equal(await mac(async () => '1\n'), 'arm64', 'Node sob Rosetta, chip Apple');
  assert.equal(await mac(async () => '0\n'), 'x64');
  assert.equal(await mac(async args => { if (args[1] === 'hw.optional.arm64') throw new Error('sem chave'); return 'Apple M2 Pro\n'; }), 'arm64');
  assert.equal(await mac(async args => { if (args[1] === 'hw.optional.arm64') throw new Error('sem chave'); return 'Intel(R) Core(TM) i7\n'; }), 'x64');
  assert.equal(await hostAvdArchitecture({ platform: 'darwin', arch: 'arm64', ask: async () => { throw new Error('nada responde'); } }), 'arm64', 'sem resposta nenhuma vale a arquitetura do próprio Node');
  assert.equal(await hostAvdArchitecture({ platform: 'linux', arch: 'arm64' }), 'arm64');
});

test('licenças: cada pergunta é respondida quando aparece, sem limite fixo de respostas', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('for arg in "$@"; do case "$arg" in --sdk_root=*) sdk="${arg#--sdk_root=}";; esac; done\nif [ "$2" = "--licenses" ]; then for n in $(seq 40); do echo "Accept? (y/N): "; read a; echo "$a" >> "$sdk/licenses-answers"; done; exit 0; fi\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$sdk/$(echo "$arg" | tr ";" "/")";; esac; done'), { mode: 0o755 });
  await installAndroidSdk(sdkOptions(root));
  assert.equal((await readFile(path.join(sdk, 'licenses-answers'), 'utf8')).split('\n').filter(Boolean).length, 40);
});

test('sem sinal de vida por mais que o limite de inatividade a instalação é interrompida; enquanto há saída, não há limite total', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('if [ "$2" = "--licenses" ]; then exit 0; fi\nsleep 30'), { mode: 0o755 });
  await assert.rejects(installAndroidSdk(sdkOptions(root, { idleMs: 300 })), { code: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' });
  await writeFile(manager, script('if [ "$2" = "--licenses" ]; then exit 0; fi\nfor sdk_root in "$1"; do dir="${sdk_root#--sdk_root=}"; done\nfor n in $(seq 16); do echo "50%"; sleep 0.2; done\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$dir/$(echo "$arg" | tr ";" "/")";; esac; done'), { mode: 0o755 });
  await installAndroidSdk(sdkOptions(root, { idleMs: 2500 }));
});

test('emulador: sem aceleração o aparelho virtual não é criado e o motivo é dito; vale o código de saída do emulador (WHPX, AEHD, HAXM, KVM), no Mac não se pergunta', async () => {
  const { assertEmulatorAcceleration } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-emulator.mjs');
  const { checkAcceleration } = await import('../../../../../../../src/contexts/toolchain/infrastructure/android/acceleration.mjs');
  await assert.rejects(assertEmulatorAcceleration({ platform: 'linux', probe: async () => 'MISSING' }), { code: 'EMULATOR_ACCELERATION_MISSING' });
  await assert.rejects(assertEmulatorAcceleration({ platform: 'linux', probe: async () => 'UNKNOWN', kvm: async () => { throw new Error('sem /dev/kvm'); } }), { code: 'EMULATOR_ACCELERATION_MISSING' });
  await assertEmulatorAcceleration({ platform: 'linux', probe: async () => 'UNKNOWN', kvm: async () => {} });
  await assert.rejects(assertEmulatorAcceleration({ platform: 'win32', probe: async () => 'MISSING' }), { code: 'EMULATOR_ACCELERATION_MISSING' });
  await assertEmulatorAcceleration({ platform: 'win32', probe: async () => 'READY' });
  await assertEmulatorAcceleration({ platform: 'darwin', probe: async () => 'MISSING' });
  const exits = code => async () => { if (code !== 0) throw Object.assign(new Error('saída'), { code, stdout: 'AEHD is installed and usable.' }); };
  assert.equal(await checkAcceleration({ emulator: 'emulator', exec: exits(0) }), 'READY', 'AEHD, que o texto de WHPX não reconhece');
  assert.equal(await checkAcceleration({ emulator: 'emulator', exec: exits(1) }), 'MISSING', 'saída diferente de 0 vale, seja qual for o texto');
  assert.equal(await checkAcceleration({ emulator: 'emulator', exec: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } }), 'UNKNOWN');
});

test('o download não tem limite total de 120 s: só o de inatividade', async t => {
  const { openDownload } = await import('../../../../../../../src/shared/process/downloads/http-download.mjs');
  const server = http.createServer((_, response) => response.end('ok'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const original = AbortSignal.timeout, limits = [];
  AbortSignal.timeout = ms => { limits.push(ms); return original.call(AbortSignal, ms); };
  try { (await openDownload(`http://127.0.0.1:${server.address().port}/`, { allowLoopbackHttp: true })).resume(); } finally { AbortSignal.timeout = original; }
  assert.deepEqual(limits, []);
});

test('o download do runtime do iOS pelo xcodebuild, quieto e sem pasta que cresce, não é cortado pelo limite de inatividade', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), tools = await fakeXcode(root, { download: 'sleep 1.5; printf "iOS 18.2 (18.2 - 22C150) - com.apple.CoreSimulator.SimRuntime.iOS-18-2\\n" >> "$RUNTIMES"' });
  assert.deepEqual(await installIosSimulatorRuntime({ ...tools, platform: 'darwin', idleMs: 200 }), { id: 'ios-simulator-runtime' });
});

test('SDK em uso sem permissão de escrita não é trocado por outro: a instalação para com a explicação', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async t => {
  const { installTargetSdk } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs');
  const locked = await fixture(t);
  await chmod(locked, 0o555);
  try { await assert.rejects(installTargetSdk({ ANDROID_HOME: locked }), { code: 'ANDROID_SDK_NOT_WRITABLE' }); } finally { await chmod(locked, 0o755); }
  assert.equal(await installTargetSdk({ ANDROID_HOME: path.join(locked, 'nao-existe') }) === path.join(locked, 'nao-existe'), false, 'sem SDK nenhum, usa o próprio');
});

test('proxy que não responde ao CONNECT não prende o download: falha no prazo de conexão', async t => {
  const { openDownload } = await import('../../../../../../../src/shared/process/downloads/http-download.mjs');
  const net = await import('node:net');
  const sockets = new Set();
  const silent = net.createServer(socket => { sockets.add(socket); });
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); silent.close(); });
  const started = Date.now();
  await assert.rejects(openDownload('https://exemplo.invalid/arquivo.zip', { env: { HTTPS_PROXY: `http://127.0.0.1:${silent.address().port}` }, connectTimeoutMs: 200 }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.ok(Date.now() - started < 5000);
});

test('download longo e quieto na pasta .downloadIntermediates conta como vida: o limite de inatividade não corta', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('if [ "$2" = "--licenses" ]; then exit 0; fi\nfor sdk_root in "$1"; do dir="${sdk_root#--sdk_root=}"; done\nmkdir -p "$dir/.downloadIntermediates"\nfor n in $(seq 30); do head -c 4000 /dev/zero >> "$dir/.downloadIntermediates/pacote.zip"; sleep 0.2; done\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$dir/$(echo "$arg" | tr ";" "/")";; esac; done'), { mode: 0o755 });
  await installAndroidSdk(sdkOptions(root, { idleMs: 2500, pollMs: 50 }));
});

test('emulador: a aceleração é conferida logo depois do pacote pequeno do emulador, antes de baixar a imagem do sistema', async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  serve(t, await sdkRoutes(root));
  await installAndroidSdk(sdkOptions(root));
  await fakeAvdTools(sdk);
  await assert.rejects(installAndroidEmulator(sdkOptions(root, { arch: 'arm64', apiLevel: 36, accelerationProbe: async () => 'MISSING', platform: 'linux' })), { code: 'EMULATOR_ACCELERATION_MISSING' });
  const calls = await readFile(path.join(sdk, 'sdkmanager-calls'), 'utf8');
  assert.match(calls, /--sdk_root=\S+ emulator\n/);
  assert.doesNotMatch(calls, /system-images/);
});

test('cmdline-tools em outro disco: copia ao lado do destino e troca, sem apagar o que já existe antes de o novo estar no lugar', async t => {
  const { swapInFolder } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/common/archive/owned-folder.mjs');
  const { cp } = await import('node:fs/promises');
  const root = await fixture(t), source = path.join(root, 'extraido'), destination = path.join(root, 'sdk/cmdline-tools/latest');
  await mkdir(path.join(source, 'bin'), { recursive: true });
  await writeFile(path.join(source, 'bin/sdkmanager'), 'novo');
  await mkdir(path.join(destination, 'bin'), { recursive: true });
  await writeFile(path.join(destination, 'bin/sdkmanager'), 'antigo');
  const { rename } = await import('node:fs/promises');
  const exdev = async (from, to) => { if (from === source) throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); return rename(from, to); };
  await swapInFolder(source, destination, { move: exdev, copy: cp });
  assert.equal(await readFile(path.join(destination, 'bin/sdkmanager'), 'utf8'), 'novo');
  assert.deepEqual((await (await import('node:fs/promises')).readdir(path.dirname(destination))).sort(), ['latest'], 'sem sobras ao lado');
  // a troca que falha devolve o que havia
  await mkdir(source, { recursive: true });
  await writeFile(path.join(source, 'x'), 'x');
  let refused = false;
  const failing = async (from, to) => { if (to === destination && !refused) { refused = true; throw new Error('sem permissão'); } return rename(from, to); };
  await assert.rejects(swapInFolder(source, destination, { move: failing, copy: cp }), { message: 'sem permissão' });
  assert.equal(await readFile(path.join(destination, 'bin/sdkmanager'), 'utf8'), 'novo', 'o que já estava continua');
});

test('troca interrompida antes (Runner fechado no meio) não deixa sobras: a próxima troca limpa .new-* e .old-* ao lado', async t => {
  const { swapInFolder } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/common/archive/owned-folder.mjs');
  const root = await fixture(t), source = path.join(root, 'extraido'), destination = path.join(root, 'sdk/cmdline-tools/latest');
  await mkdir(path.join(source, 'bin'), { recursive: true });
  await writeFile(path.join(source, 'bin/sdkmanager'), 'novo');
  for (const name of ['latest.new-11111111-1111-1111-1111-111111111111', 'latest.old-22222222-2222-2222-2222-222222222222']) await mkdir(path.join(root, 'sdk/cmdline-tools', name), { recursive: true });
  await mkdir(path.join(root, 'sdk/cmdline-tools/outra-coisa'), { recursive: true });
  await swapInFolder(source, destination);
  assert.deepEqual((await (await import('node:fs/promises')).readdir(path.dirname(destination))).sort(), ['latest', 'outra-coisa']);
});

test('Runtime do iOS: xcrun e xcodebuild recebem o mesmo ambiente da verificação do Xcode, com DEVELOPER_DIR', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), record = path.join(root, 'ambiente');
  const tools = await fakeXcode(root, { download: `echo "$DEVELOPER_DIR" >> '${record}'; printf "iOS 18.2 (18.2 - 22C150) - com.apple.CoreSimulator.SimRuntime.iOS-18-2\\n" >> "$RUNTIMES"` });
  await writeFile(tools.xcrun, script(`echo "$DEVELOPER_DIR" >> '${record}'; cat '${path.join(root, 'runtimes')}'`), { mode: 0o755 });
  await installIosSimulatorRuntime({ ...tools, platform: 'darwin', env: { PATH: process.env.PATH, DEVELOPER_DIR: '/Applications/Xcode-16.app/Contents/Developer' } });
  const seen = (await readFile(record, 'utf8')).split('\n').filter(Boolean);
  assert.ok(seen.length >= 2 && seen.every(value => value === '/Applications/Xcode-16.app/Contents/Developer'), seen.join());
});

test('progresso conta os bytes de uma fonte só (a pasta de downloads); a cópia descompactada em .temp só mostra vida e não faz a barra passar de 100% antes da hora', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('if [ "$2" = "--licenses" ]; then exit 0; fi\nfor sdk_root in "$1"; do dir="${sdk_root#--sdk_root=}"; done\nmkdir -p "$dir/.downloadIntermediates" "$dir/.temp"\nhead -c 3000 /dev/zero > "$dir/.downloadIntermediates/pacote.zip"\nhead -c 3000 /dev/zero > "$dir/.temp/pacote"\nn=0; while [ ! -f "$dir/go" ] && [ $n -lt 300 ]; do sleep 0.05; n=$((n+1)); done\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$dir/$(echo "$arg" | tr ";" "/")";; esac; done'), { mode: 0o755 });
  const events = [];
  await installAndroidSdk(sdkOptions(root, { pollMs: 20, onProgress: event => { events.push(event); if (event.step === 'packages' && event.receivedBytes >= 3000) release(sdk); } }));
  const received = events.filter(event => event.step === 'packages' && event.receivedBytes !== undefined).map(event => event.receivedBytes);
  assert.equal(Math.max(...received), 3000, 'só a pasta de downloads conta');
});

test('emulador: o pacote do emulador e a imagem do sistema são duas etapas com nome, e dentro de cada uma o progresso nunca volta', async t => {
  const { root, sdk } = await totalsFixture(t);
  const events = [];
  await installAndroidEmulator(sdkOptions(root, { arch: 'arm64', pollMs: 20, onProgress: event => { events.push(event); releaseWhenDone(sdk, 2500)(event); } }));
  const order = events.map(event => event.step).filter((step, index, all) => step !== all[index - 1]);
  assert.deepEqual(order.filter(step => ['emulator', 'system-image'].includes(step)), ['emulator', 'system-image']);
  for (const step of ['emulator', 'system-image']) {
    const received = events.filter(event => event.step === step && event.receivedBytes !== undefined).map(event => event.receivedBytes);
    assert.deepEqual(received, [...received].sort((a, b) => a - b), step);
  }
});

test('cópia entre discos mantém os links relativos como estão (um JDK ou SDK tem links entre os próprios arquivos)', { skip: process.platform === 'win32' }, async t => {
  const { swapInFolder } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/common/archive/owned-folder.mjs');
  const { readlink, rename, symlink } = await import('node:fs/promises');
  const root = await fixture(t), source = path.join(root, 'extraido'), destination = path.join(root, 'sdk/latest');
  await mkdir(path.join(source, 'bin'), { recursive: true });
  await writeFile(path.join(source, 'bin/alvo'), 'x');
  await symlink('alvo', path.join(source, 'bin/atalho'));
  await mkdir(path.dirname(destination), { recursive: true });
  await swapInFolder(source, destination, { move: async (from, to) => { if (from === source) throw Object.assign(new Error('outro disco'), { code: 'EXDEV' }); return rename(from, to); } });
  assert.equal(await readlink(path.join(destination, 'bin/atalho')), 'alvo');
});

test('WebDriverAgent: trocar o projeto fixado não apaga as compilações por Xcode que ficam ao lado dele, e o que havia fica até o novo entrar', async t => {
  const root = await fixture(t), toolchains = path.join(root, 'toolchains');
  const archive = await pack(root, 'wda', { 'package/WebDriverAgent.xcodeproj/project.pbxproj': '// novo', 'package/package.json': '{"version":"17.2.1"}' });
  serve(t, { '/wda.tgz': archive });
  const source = wdaSourceDir(toolchains);
  await mkdir(path.join(source, 'velho'), { recursive: true });
  await mkdir(path.join(path.dirname(source), 'build-xcode-16'), { recursive: true });
  await writeFile(path.join(path.dirname(source), 'build-xcode-16', 'produto'), 'compilado');
  await installWebDriverAgent(wdaOptions(toolchains, { sha512: sha('sha512', archive) }));
  assert.ok(await exists(path.join(source, 'WebDriverAgent.xcodeproj/project.pbxproj')));
  assert.equal(await exists(path.join(source, 'velho')), false);
  assert.equal(await readFile(path.join(path.dirname(source), 'build-xcode-16', 'produto'), 'utf8'), 'compilado', 'as compilações ao lado continuam');
});

test('sdkmanager antigo baixa em .temp: os .zip de lá contam no progresso, a cópia descompactada não', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), sdk = path.join(root, 'sdk');
  await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
  const manager = path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager');
  await writeFile(manager, script('if [ "$2" = "--licenses" ]; then exit 0; fi\nfor sdk_root in "$1"; do dir="${sdk_root#--sdk_root=}"; done\nmkdir -p "$dir/.temp/PackageOperation01"\nhead -c 3000 /dev/zero > "$dir/.temp/PackageOperation01/pacote.zip"\nhead -c 3000 /dev/zero > "$dir/.temp/PackageOperation01/descompactado"\nn=0; while [ ! -f "$dir/go" ] && [ $n -lt 300 ]; do sleep 0.05; n=$((n+1)); done\nfor arg in "$@"; do case "$arg" in --*) ;; *) mkdir -p "$dir/$(echo "$arg" | tr ";" "/")";; esac; done'), { mode: 0o755 });
  const events = [];
  await installAndroidSdk(sdkOptions(root, { pollMs: 20, onProgress: event => { events.push(event); if (event.step === 'packages' && event.receivedBytes >= 3000) release(sdk); } }));
  const received = events.filter(event => event.step === 'packages' && event.receivedBytes !== undefined).map(event => event.receivedBytes);
  assert.equal(Math.max(...received), 3000, 'o .zip conta uma vez; o descompactado não');
});

const xcbeautifyOptions = (root, extra = {}) => ({ root: path.join(root, 'toolchains'), dir: path.join(root, 'toolchains/xcbeautify'), platform: 'darwin', allowLoopbackHttp: true, env: {}, retryDelayMs: 1, url: 'http://127.0.0.1/xcbeautify.zip', ...extra });

test('xcbeautify: baixa a versão fixada, confere o SHA-256, instala em toolchains e não baixa de novo', async t => {
  const { installXcbeautify } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/install-xcbeautify.mjs');
  const root = await fixture(t);
  await pack(root, 'xcb', { 'release/xcbeautify': script('cat') });
  // The release zip lists only the file, no folder entry.
  await promisify(execFile)(await resolveBinary('tar'), ['-cf', path.join(root, 'xcb-file.tar'), '-C', path.join(root, 'src-xcb'), 'release/xcbeautify']);
  const archive = await readFile(path.join(root, 'xcb-file.tar'));
  const requested = serve(t, { '/xcbeautify.zip': archive });
  const binary = await installXcbeautify(xcbeautifyOptions(root, { sha256: sha('sha256', archive) }));
  assert.match(binary, /xcbeautify\/3\.2\.1\/xcbeautify$/);
  await access(binary, constants.X_OK);
  assert.equal(await installXcbeautify(xcbeautifyOptions(root, { sha256: sha('sha256', archive) })), binary);
  assert.equal(requested.length, 1);
});

test('xcbeautify: sem rede, pacote adulterado ou fora do Mac resolve nulo, sem erro e sem nada instalado', async t => {
  const { installXcbeautify } = await import('../../../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/install-xcbeautify.mjs');
  const root = await fixture(t);
  const archive = await pack(root, 'xcb', { 'release/xcbeautify': script('cat') });
  serve(t, { '/xcbeautify.zip': archive });
  assert.equal(await installXcbeautify(xcbeautifyOptions(root)), null, 'o SHA-256 fixado não confere');
  assert.equal(await installXcbeautify(xcbeautifyOptions(root, { url: 'http://127.0.0.1/ausente.zip' })), null);
  assert.equal(await installXcbeautify(xcbeautifyOptions(root, { platform: 'linux' })), null);
  assert.equal(await exists(path.join(root, 'toolchains/xcbeautify')), false);
});
