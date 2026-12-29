import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validators } from '../../../../../electron/ipc/validation/ipc-schemas.mjs';
import { appleAccountItem } from '../../../../../src/contexts/prerequisites/application/apple/check-apple-account.mjs';
import { absentJavas, detectJava, javaItem } from '../../../../../src/contexts/prerequisites/application/tools/check-java.mjs';
import { prerequisiteCatalog, prerequisiteLink } from '../../../../../src/contexts/prerequisites/application/catalog/prerequisite-catalog.mjs';
import { detectXcode } from '../../../../../src/contexts/prerequisites/application/tools/check-xcode.mjs';
import { folderNeeds } from '../../../../../src/contexts/build/application/native-needs.mjs';
import { projectNeeds } from '../../../../../src/contexts/prerequisites/application/checks/project-needs.mjs';
import { androidStudioItem, cocoapodsItem } from '../../../../../src/contexts/prerequisites/application/tools/check-native-tools.mjs';
import { declaredTeams } from '../../../../../src/contexts/projects/infrastructure/inspection/native/native.mjs';
import { installSystemPackage } from '../../../../../src/contexts/toolchain/infrastructure/install/common/package/install-system-package.mjs';
import { installAndroidStudio, studioDownload } from '../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-studio.mjs';
import { androidStudioPlaces, findAndroidStudio, studioJava } from '../../../../../src/contexts/toolchain/infrastructure/android/android-studio.mjs';
import { jdkPlaces } from '../../../../../src/contexts/toolchain/infrastructure/java/jdk-discovery.mjs';
import { openXcode } from '../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/install-xcode.mjs';
import { createToolInstalls } from '../../../../../src/entrypoints/core/machine/tool-installs.mjs';
import { installMissingJdk } from '../../../../../src/contexts/toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { refreshToolSearchDirs } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/tool-search.mjs';
import { INSTALLABLE_TOOLS, installableIds } from '../../../../../src/shared/domain/devices/installable-tools.mjs';

test('a lista de ferramentas é uma só: cada uma tem instalador, passa na validação e o catálogo só cita as que existem', () => {
  const { installers } = createToolInstalls({ window: { emit() {} } });
  assert.deepEqual(Object.keys(installers).sort(), [...installableIds].sort());
  for (const id of installableIds) assert.equal(validators['doctor.install']({ id, ...(INSTALLABLE_TOOLS[id].licensed ? { acceptLicenses: true } : {}) }), true, id);
  for (const item of prerequisiteCatalog.filter(entry => entry.runnerInstall)) assert.ok(INSTALLABLE_TOOLS[item.runnerInstall], item.code);
});

test('o botão só aparece no sistema em que a ferramenta existe', () => {
  const of = (code, platform) => prerequisiteLink(prerequisiteCatalog.find(item => item.code === code), platform).installId;
  for (const platform of ['darwin', 'linux', 'win32']) { assert.equal(of('GIT_REQUIRED', platform), 'git'); assert.equal(of('JDK_REQUIRED', platform), 'jdk'); }
  assert.deepEqual(['darwin', 'linux', 'win32'].map(platform => of('XCODE_REQUIRED', platform)), ['xcode', null, null]);
  assert.deepEqual(['darwin', 'linux', 'win32'].map(platform => of('UNZIP_REQUIRED', platform)), [null, 'unzip', null]);
});

test('Ajustes diz qual Java falta e para qual projeto, com a versão no botão; quem já tem o seu não aparece', async () => {
  const absent = await absentJavas([{ name: 'Loja', java: { major: 21, max: 21 } }, { name: 'Caixa', java: { major: 17, max: 17 } }, { name: 'Antigo', java: { major: 8, max: 11 } }, { name: 'Entrega', java: { major: 21, max: 21 } }],
    async need => need.major === 17 ? { home: '/j17', major: 17 } : null);
  assert.deepEqual(absent, [{ version: 11, names: ['Antigo'] }, { version: 21, names: ['Entrega', 'Loja'] }]);
  const item = javaItem({ installed: [17], onPath: true, absent: [absent[1]] });
  assert.deepEqual([item.status, item.code, item.version], ['warn', 'JAVA_PROJECT_VERSION', '21']);
  assert.match(item.message, /Falta o Java 21, que Entrega, Loja pedem/);
  assert.equal(javaItem({ installed: [17], onPath: true, absent: [] }).status, 'ok');
  assert.equal(javaItem({ installed: [], onPath: false, absent: [absent[1]] }).version, '21');
  assert.equal((await detectJava(async () => ({ home: '/j', major: 21, source: 'PATH' }), Promise.resolve({ android: [] }))).code, undefined);
});

test('conta Apple: sem conta, ou de outra equipe, é aviso e nunca falta; sem Xcode não se fala dela', async () => {
  const ok = Promise.resolve({ status: 'ok' }), needs = ios => Promise.resolve({ android: [], ios }), has = (teams, signedIn = teams.length > 0) => async () => ({ teams, signedIn });
  assert.equal(await appleAccountItem(Promise.resolve({ status: 'missing' }), needs([]), has([])), null);
  assert.equal((await appleAccountItem(ok, needs([]), has([]))).status, 'warn');
  assert.equal((await appleAccountItem(ok, needs([{ name: 'Loja', teams: [] }]), has([{ id: 'AAAAAAAAAA' }]))).status, 'ok', 'projeto sem equipe escrita usa a do Mac');
  assert.equal((await appleAccountItem(ok, needs([{ name: 'Loja', teams: ['AAAAAAAAAA', 'BBBBBBBBBB'] }]), has([{ id: 'BBBBBBBBBB' }]))).status, 'ok');
  const other = await appleAccountItem(ok, needs([{ name: 'Loja', teams: ['CCCCCCCCCC'] }, { name: 'Caixa', teams: ['AAAAAAAAAA'] }]), has([{ id: 'AAAAAAAAAA' }]));
  assert.equal(other.status, 'warn');
  assert.match(other.message, /Loja assina com a equipe Apple CCCCCCCCCC/);
  assert.doesNotMatch(other.message, /Caixa/);
  assert.deepEqual([(await appleAccountItem(ok, needs([{ name: 'Loja', teams: ['CCCCCCCCCC'] }]), has([], true))).status], ['ok'], 'conta conectada sem a lista de equipes ainda não é falta de conta');
  assert.equal(await appleAccountItem(ok, needs([]), async () => ({ teams: [], signedIn: undefined })), null, 'o que não foi lido não é afirmado');
});

test('CocoaPods só é pedido a quem usa: projeto com Swift Package Manager roda sem ele', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-pods-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pods = async () => (await folderNeeds({ checkoutPath: root, manifest: { platforms: { ios: {} } } }, 'ios')).pods;
  assert.equal(await pods(), true, 'sem a pasta ios ainda não dá para dispensar');
  await mkdir(path.join(root, 'ios/App/CapApp-SPM'), { recursive: true });
  await writeFile(path.join(root, 'ios/App/CapApp-SPM/Package.swift'), '// swift-tools-version: 5.9\n');
  assert.equal(await pods(), false);
  const missing = { id: 'cocoapods', status: 'missing' }, ready = { id: 'cocoapods', status: 'ok' };
  assert.equal(cocoapodsItem(missing, [{ pods: false }]), null);
  assert.equal(cocoapodsItem(missing, [{ pods: false }, { pods: true }]), missing);
  assert.equal(cocoapodsItem(missing, []), missing);
  assert.equal(cocoapodsItem(ready, [{ pods: false }]), ready);
  await writeFile(path.join(root, 'ios/App/Podfile'), "platform :ios, '15.0'\n");
  assert.equal(await pods(), true);
});

test('a equipe do projeto só conta quando está escrita nele, não numa variável', () => {
  assert.deepEqual(declaredTeams('DEVELOPMENT_TEAM = ABCDE12345;\n"DEVELOPMENT_TEAM[sdk=iphoneos*]" = ZZZZZ99999;\nDEVELOPMENT_TEAM = "$(TEAM)";\nDEVELOPMENT_TEAM = "";\nDEVELOPMENT_TEAM = ABCDE12345;'), ['ABCDE12345', 'ZZZZZ99999']);
});

test('um projeto que não pode ser lido não derruba a conferência dos outros; fora do Mac não se olha iPhone', async () => {
  const list = async () => [{ id: 'loja', manifest: { displayName: 'Loja', platforms: { android: {}, ios: {} } } }, { id: 'quebrado', manifest: { platforms: { android: {} } } }, { id: 'registro', problem: 'REGISTRATION_INVALID' }];
  const needs = async repository => { if (repository.id === 'quebrado') throw new Error('sem acesso'); return { java: { major: 21, max: 21 } }; };
  const found = await projectNeeds({ list, needs, platform: 'linux' });
  assert.deepEqual([found.android.map(item => item.name), found.ios], [['Loja'], []]);
});

test('Xcode: sem ele abre a App Store; com ele abre o Xcode; fora do Mac recusa', async () => {
  const opened = [], run = async args => { opened.push(args); };
  assert.equal((await openXcode({ platform: 'darwin', run, apps: async () => [] })).pending, true);
  await openXcode({ platform: 'darwin', run, apps: async () => ['Xcode-beta.app', 'Xcode.app'] });
  assert.match(opened[0][0], /^macappstore:/);
  assert.deepEqual(opened[1], ['-a', '/Applications/Xcode.app']);
  await assert.rejects(openXcode({ platform: 'win32', run }), { code: 'TOOLCHAIN_UNSUPPORTED' });
});

test('Git no Windows vem do winget e no Linux do gerenciador da distribuição, com a senha pedida pelo sistema; sem nenhum, diz o que fazer', async () => {
  const calls = [], run = async (file, args) => { calls.push([file, ...args].join(' ')); return { stdout: '', stderr: '' }; };
  const only = names => async name => { if (names.includes(name)) return `/b/${name}`; throw new Error('ausente'); };
  await installSystemPackage('git', { platform: 'win32', resolve: only(['winget']), run });
  await installSystemPackage('git', { platform: 'linux', resolve: only(['pkexec', 'dnf']), run });
  await installSystemPackage('unzip', { platform: 'linux', resolve: only(['pkexec', 'apt-get']), run });
  assert.match(calls[0], /^\/b\/winget install --id Git\.Git --exact/);
  assert.equal(calls[1], '/b/pkexec /b/dnf install -y git');
  assert.equal(calls[2], '/b/pkexec /bin/sh -c /b/apt-get update; exec /b/apt-get install -y unzip');
  await assert.rejects(installSystemPackage('git', { platform: 'linux', resolve: only(['apt-get']), run }), { code: 'SYSTEM_INSTALLER_MISSING' });
  await assert.rejects(installSystemPackage('git', { platform: 'win32', resolve: only([]), run }), { code: 'SYSTEM_INSTALLER_MISSING' });
});

test('Windows: o que foi instalado com o Runner aberto entra no fim do PATH dele, uma vez só, sem reiniciar', async () => {
  const env = { PATH: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };
  const read = async args => args[1].startsWith('HKLM') ? '    Path    REG_EXPAND_SZ    C:\\windows;%ProgramFiles%\\Git\\cmd\r\n' : '';
  await refreshToolSearchDirs({ platform: 'win32', env, read });
  await refreshToolSearchDirs({ platform: 'win32', env, read });
  assert.equal(env.PATH, 'C:\\Windows;C:\\Program Files\\Git\\cmd');
});

test('Java que não pôde ser baixado não é pedido de novo por um minuto; cancelar a sessão não conta como falha', async () => {
  let asked = 0, at = 0;
  const failing = async () => { asked++; throw new Error('rede'); }, now = () => at;
  const stopped = AbortSignal.abort();
  await assert.rejects(installMissingJdk(11, { install: failing, now, signal: stopped }));
  assert.equal(await installMissingJdk(11, { install: failing, now }), null);
  assert.equal(await installMissingJdk(11, { install: failing, now }), null);
  assert.equal(asked, 2);
  at = 61_000;
  assert.equal(await installMissingJdk(11, { install: async () => ({ home: '/j11' }), now }), '/j11');
});

test('Android Studio é oferecido e nunca cobrado: sem ele é opcional, com ele está pronto, e onde o Google não publica não aparece', async () => {
  const absent = await androidStudioItem(async () => null, { platform: 'win32', arch: 'x64' });
  assert.deepEqual([absent.status, absent.optional], ['warn', true]);
  const here = await androidStudioItem(async () => '/s', { platform: 'linux', arch: 'x64' });
  assert.deepEqual([here.status, here.optional], ['ok', undefined]);
  assert.equal(await androidStudioItem(async () => null, { platform: 'linux', arch: 'arm64' }), null);
  assert.deepEqual(['darwin', 'linux', 'win32'].map(platform => prerequisiteLink(prerequisiteCatalog.find(item => item.code === 'ANDROID_STUDIO_OPTIONAL'), platform).installId), Array(3).fill('android-studio'));
});

test('as pastas do Android Studio são uma lista só, também para o Java que vem nele; pasta vazia não conta como instalado', async t => {
  for (const platform of ['darwin', 'linux', 'win32']) {
    const place = { platform, env: { ProgramFiles: '/p', LOCALAPPDATA: '/l' }, home: '/h' };
    assert.deepEqual(jdkPlaces(place).one, androidStudioPlaces(place).map(folder => studioJava(folder, platform)));
  }
  const folder = await mkdtemp(path.join(os.tmpdir(), 'studio-')); t.after(() => rm(folder, { recursive: true, force: true }));
  assert.equal(await findAndroidStudio({ platform: 'linux', places: [folder] }), null);
  await writeFile(path.join(folder, 'product-info.json'), '{}');
  assert.equal(await findAndroidStudio({ platform: 'linux', places: [folder] }), folder);
});

const studioRow = (file, sum) => `<tr><td>X</td><td><button data-modal-dialog-id="a"\n>${file}</button> <br> texto</td><td>1.5 GB</td>\n<td>${sum}</td></tr>`;
const studioPage = ['mac.dmg', 'mac_arm.dmg', 'linux.tar.gz'].map((end, index) => `${studioRow(`android-studio-x1-${end}`, String(index).repeat(64))}<a href="https://edgedl.me.gvt1.com/android/studio/1/android-studio-x1-${end}">b</a>`).join('\n');

test('Android Studio: o arquivo do sistema e a conferência dele saem da mesma linha da página do Google; endereço de fora é recusado', () => {
  const of = (platform, arch, page = studioPage) => studioDownload(page, { platform, arch });
  assert.deepEqual(of('darwin', 'x64'), { url: 'https://edgedl.me.gvt1.com/android/studio/1/android-studio-x1-mac.dmg', expectedHex: '0'.repeat(64) });
  assert.deepEqual([of('darwin', 'arm64').expectedHex[0], of('linux', 'x64').expectedHex[0]], ['1', '2']);
  assert.throws(() => of('linux', 'arm64'), { code: 'PLATFORM_UNSUPPORTED' });
  for (const page of ['', studioPage.replaceAll('edgedl.me.gvt1.com', 'gvt1.com.exemplo.net'), studioRow('android-studio-x1-mac.dmg', 'curto')]) assert.throws(() => of('darwin', 'x64', page), { code: 'TOOLCHAIN_INSTALL_FAILED' });
});

test('Android Studio: no Windows vem do winget; o que já existe não é tocado; no Linux uma pasta da pessoa com o mesmo nome não é trocada', async t => {
  const home = await realpath(await mkdtemp(path.join(os.tmpdir(), 'studio-'))); t.after(() => rm(home, { recursive: true, force: true }));
  const calls = [], run = async (file, args) => { calls.push([file, ...args].join(' ')); return { stdout: '', stderr: '' }; };
  await installAndroidStudio({ platform: 'win32', places: [path.join(home, 'nada')], resolve: async name => `/b/${name}`, run });
  assert.match(calls[0], /^\/b\/winget install --id Google\.AndroidStudio --exact/);
  const folder = path.join(home, 'android-studio'); await mkdir(folder); await writeFile(path.join(folder, 'meu.txt'), 'x');
  const { createServer } = await import('node:http');
  const server = createServer((_request, response) => response.end(studioPage)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const options = { platform: 'linux', arch: 'x64', home, places: [folder], pageUrl: `http://127.0.0.1:${server.address().port}/`, allowLoopbackHttp: true };
  await assert.rejects(installAndroidStudio(options), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.deepEqual(await readdir(folder), ['meu.txt']);
  await writeFile(path.join(folder, 'product-info.json'), '{}');
  assert.deepEqual(await installAndroidStudio({ ...options, pageUrl: 'http://127.0.0.1:1/' }), { id: 'android-studio' });
});

test('uma ferramenta não impede a outra: o que mexe no mesmo SDK espera a vez, o resto anda junto e pedir de novo não é erro', async () => {
  const events = [], ran = [], ends = {};
  const { installers, install } = createToolInstalls({ window: { emit: (_channel, event) => events.push(event) } });
  for (const id of ['android-studio', 'android-sdk', 'android-emulator', 'jdk']) installers[id] = () => { ran.push(id); return new Promise((resolve, reject) => { ends[id] = { resolve, reject }; }); };
  const last = id => events.findLast(event => event.id === id);
  assert.equal((await install({ id: 'android-studio', acceptLicenses: true })).status, 'started');
  assert.equal((await install({ id: 'android-sdk', acceptLicenses: true })).status, 'started');
  assert.equal((await install({ id: 'android-studio', acceptLicenses: true })).status, 'started');
  assert.equal((await install({ id: 'android-emulator', acceptLicenses: true })).status, 'started');
  assert.deepEqual(ran, ['android-studio', 'android-sdk']);
  assert.equal(last('android-emulator').step, 'queued');
  await install({ id: 'android-emulator', action: 'cancel' });
  await new Promise(setImmediate);
  assert.equal(last('android-emulator').status, 'cancelled');
  const emulator = install({ id: 'android-emulator', acceptLicenses: true, wait: true });
  ends['android-sdk'].reject(new Error('sem rede'));
  await new Promise(setImmediate);
  assert.equal(last('android-sdk').status, 'failed');
  assert.deepEqual(ran, ['android-studio', 'android-sdk', 'android-emulator']);
  ends['android-emulator'].resolve({});
  assert.equal((await emulator).status, 'installed');
  await install({ id: 'jdk' });
  await install({ id: 'android-sdk', acceptLicenses: true });
  assert.equal(ran.at(-1), 'jdk');
  ends.jdk.resolve({});
  await new Promise(setImmediate);
  assert.equal(ran.at(-1), 'android-sdk');
  for (const end of Object.values(ends)) end.resolve({});
});

test('download: rede que cai várias vezes é retomada do ponto em que parou; página de bloqueio no lugar do arquivo é dita como bloqueio, sem insistir minutos', async t => {
  const { createServer } = await import('node:http');
  const { createHash } = await import('node:crypto');
  const { downloadVerified } = await import('../../../../../src/shared/process/downloads/download-verified.mjs');
  const folder = await mkdtemp(path.join(os.tmpdir(), 'baixar-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const bytes = Buffer.alloc(200_000, 7); let mode = 'cut', asked = 0;
  const server = createServer((request, response) => {
    asked++;
    if (mode !== 'cut') { response.writeHead(mode, { 'content-type': 'text/html; charset=UTF-8' }); response.end('<html>File Transfer Blocked</html>'); return; }
    const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0);
    if (asked > 1 && asked < 10) { request.socket.destroy(); return; }
    response.writeHead(from ? 206 : 200, { 'content-length': bytes.length - from, ...(from ? { 'content-range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : {}) });
    if (asked === 1) { response.write(bytes.subarray(0, 100_000)); setTimeout(() => request.socket.destroy(), 100); return; }
    response.end(bytes.subarray(from));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const fetchTo = (name, attempts) => downloadVerified(`http://127.0.0.1:${server.address().port}/x.dmg`, { destination: path.join(folder, name), expectedHex: createHash('sha256').update(bytes).digest('hex'), maxBytes: 1e6, attempts, requestOptions: { env: {}, allowLoopbackHttp: true }, retryDelayMs: 1,
    failureCodes: { interrupted: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED', blocked: 'TOOLCHAIN_DOWNLOAD_BLOCKED', checksum: 'TOOLCHAIN_CHECKSUM_MISMATCH' } });
  await fetchTo('a', 30);
  assert.equal(asked, 10);
  for (const [status, tries] of [[503, 5], [200, 1]]) {
    mode = status; asked = 0;
    await assert.rejects(fetchTo(`b${status}`, 30), { code: 'TOOLCHAIN_DOWNLOAD_BLOCKED' });
    assert.equal(asked, tries, String(status));
  }
});

test('instalar tudo: o Android Studio, opcional e grande, fica por último e não faz ninguém esperar', () => {
  const byOrder = [...installableIds].sort((a, b) => INSTALLABLE_TOOLS[a].order - INSTALLABLE_TOOLS[b].order);
  assert.deepEqual(byOrder.slice(-3), ['xcode', 'xcode-open', 'android-studio']);
  assert.equal(new Set(byOrder.map(id => INSTALLABLE_TOOLS[id].order)).size, byOrder.length);
});

test('Ajustes diz em uma linha quantos projetos não estão prontos para o iOS 27, por mais que sejam, sem virar Atenção; com o Xcode 26 não diz nada', async () => {
  const many = Array.from({ length: 20 }, (_, index) => ({ name: `App ${String(index).padStart(2, '0')}`, scenes: 'adoptable' })), probe = version => async () => ({ ok: true, version });
  const item = await detectXcode(probe('27.3'), { ios: [...many, { name: 'Caixa', scenes: 'own-window' }, { name: 'Pronto', scenes: null }] });
  assert.deepEqual([item.status, item.projects.summary, item.projects.groups.map(group => group.names.length)], ['ok', '21 projetos ainda não estão prontos para o iOS 27', [20, 1]]);
  assert.doesNotMatch(item.message, /App 0/);
  assert.equal((await detectXcode(probe('27.3'), { ios: [many[0]] })).projects.summary, '1 projeto ainda não está pronto para o iOS 27');
  assert.equal((await detectXcode(probe('26.2'), { ios: many })).projects, undefined);
  assert.equal((await detectXcode(probe('27.3'), { ios: [{ name: 'Pronto', scenes: null }] })).projects, undefined);
  const old = await detectXcode(probe('16.4'), { ios: many.map(project => ({ ...project, xcode: { xcode: 26 } })) });
  assert.match(old.message, /tem o Xcode 16.4, e 20 projetos pedem o 26 ou mais novo/);
});
