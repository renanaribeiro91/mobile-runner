import test from 'node:test';
import assert from 'node:assert/strict';
import { validators } from '../../electron/ipc-schemas.mjs';
import { appleAccountItem } from '../../src/contexts/prerequisites/application/check-apple-account.mjs';
import { absentJavas, detectJava, javaItem } from '../../src/contexts/prerequisites/application/check-java.mjs';
import { prerequisiteCatalog, prerequisiteLink } from '../../src/contexts/prerequisites/application/prerequisite-catalog.mjs';
import { projectNeeds } from '../../src/contexts/prerequisites/application/project-needs.mjs';
import { declaredTeams } from '../../src/contexts/projects/infrastructure/inspection/native.mjs';
import { installSystemPackage } from '../../src/contexts/toolchain/infrastructure/install/install-system-package.mjs';
import { openXcode } from '../../src/contexts/toolchain/infrastructure/install/install-xcode.mjs';
import { createToolInstalls } from '../../src/entrypoints/core/tool-installs.mjs';
import { installMissingJdk } from '../../src/contexts/toolchain/infrastructure/install/install-jdk.mjs';
import { refreshToolSearchDirs } from '../../src/contexts/toolchain/infrastructure/toolchains.mjs';
import { INSTALLABLE_TOOLS, installableIds } from '../../src/shared/domain/installable-tools.mjs';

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
  const ok = Promise.resolve({ status: 'ok' }), needs = ios => Promise.resolve({ android: [], ios });
  assert.equal(await appleAccountItem(Promise.resolve({ status: 'missing' }), needs([]), async () => []), null);
  assert.equal((await appleAccountItem(ok, needs([]), async () => [])).status, 'warn');
  assert.equal((await appleAccountItem(ok, needs([{ name: 'Loja', teams: [] }]), async () => [{ id: 'AAAAAAAAAA' }])).status, 'ok', 'projeto sem equipe escrita usa a do Mac');
  assert.equal((await appleAccountItem(ok, needs([{ name: 'Loja', teams: ['AAAAAAAAAA', 'BBBBBBBBBB'] }]), async () => [{ id: 'BBBBBBBBBB' }])).status, 'ok');
  const other = await appleAccountItem(ok, needs([{ name: 'Loja', teams: ['CCCCCCCCCC'] }, { name: 'Caixa', teams: ['AAAAAAAAAA'] }]), async () => [{ id: 'AAAAAAAAAA' }]);
  assert.equal(other.status, 'warn');
  assert.match(other.message, /Loja assina com a equipe Apple CCCCCCCCCC/);
  assert.doesNotMatch(other.message, /Caixa/);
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
