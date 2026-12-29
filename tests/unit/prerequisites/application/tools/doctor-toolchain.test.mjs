import test from 'node:test';
import assert from 'node:assert/strict';
import { javaItem } from '../../../../../src/contexts/prerequisites/application/tools/check-java.mjs';
import { nodeItem } from '../../../../../src/contexts/prerequisites/application/tools/check-node.mjs';
import { toolSearchDirs, GUI_PATH_DIRS } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/tool-search.mjs';
import { managedBinDirs, managedCocoaPodsBin } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';

test('Java: critério único conferido de verdade, JAVA_HOME inválido não vira "ok"', () => {
  assert.equal(javaItem({ javaHome: '/x', javaHomeMajor: undefined, installed: [21], onPath: true }).status, 'missing');
  assert.match(javaItem({ javaHome: '/x', javaHomeMajor: undefined, installed: [], onPath: false }).message, /pasta do Java/);
  assert.match(javaItem({ javaHome: '/x', javaHomeMajor: 17, installed: [], onPath: false }).message, /versão 17/);
  assert.match(javaItem({ installed: [21, 17], onPath: false }).message, /21, 17/);
  assert.equal(javaItem({ installed: [], onPath: true }).status, 'ok');
  assert.equal(javaItem({ installed: [], onPath: false }).status, 'missing');
});

test('Node: mostra o que o Runner usa nos projetos, não o Node do app', () => {
  assert.match(nodeItem({ runtimes: ['v22.1.0'], system: 'v20.5.0' }).message, /v22\.1\.0 \(instalado pelo Runner\), v20\.5\.0 \(do computador\)/);
  assert.doesNotMatch(nodeItem({ runtimes: [], system: null }).message, /v\d/);
  assert.match(nodeItem({ runtimes: [], system: null }).message, /Nenhum Node instalado/);
  assert.equal(nodeItem({ runtimes: [], system: null, mirrorRejected: true }).status, 'warn');
});

test('doctor e plano procuram ferramentas na mesma lista de diretórios', () => {
  assert.deepEqual(toolSearchDirs(['/a']), ['/a', managedCocoaPodsBin, ...GUI_PATH_DIRS, ...managedBinDirs], 'o CocoaPods que o Runner instalou vem antes do que não funcionava');
});

test('emulador só conta com um aparelho virtual compatível e com a imagem no disco', async () => {
  const { emulatorVerdict } = await import('../../../../../src/contexts/prerequisites/application/tools/check-native-tools.mjs');
  const deps = { architecture: async () => 'arm64', sdks: ['/sdk'] };
  assert.match(await emulatorVerdict('', deps), /falta criar o aparelho virtual/);
  assert.match(await emulatorVerdict('Antigo\nINFO: lixo\n', { ...deps, compatible: async () => false, imageSdk: async () => '/sdk' }), /nenhum aparelho virtual serve/);
  assert.match(await emulatorVerdict('mobile-runner-36\n', { ...deps, compatible: async () => true, imageSdk: async () => null }), /falta a imagem/);
  assert.equal(await emulatorVerdict('mobile-runner-36\n', { ...deps, compatible: async (name, arch) => name === 'mobile-runner-36' && arch === 'arm64', imageSdk: async () => '/sdk' }), true);
});

test('aceleração sem o emulador instalado é aviso; com o emulador pronto, continua falta', async () => {
  const { accelerationItem } = await import('../../../../../src/contexts/prerequisites/application/tools/check-native-tools.mjs');
  const missing = { id: 'acceleration', status: 'missing', message: 'Aceleração indisponível.' };
  assert.equal((await accelerationItem(missing, { id: 'emulator', status: 'missing' })).status, 'warn');
  assert.equal((await accelerationItem(missing, { id: 'emulator', status: 'ok' })).status, 'missing');
  assert.equal((await accelerationItem({ ...missing, status: 'ok' }, { id: 'emulator', status: 'missing' })).status, 'ok');
});

test('doctor: a aceleração é a resposta do emulador; sem emulador, o Linux olha o KVM e o Windows avisa que não pôde verificar', async () => {
  const { detectAcceleration } = await import('../../../../../src/contexts/prerequisites/application/tools/check-native-tools.mjs');
  const found = async () => '/sdk/emulator/emulator';
  assert.equal((await detectAcceleration(['/sdk'], { resolve: found, check: async () => 'READY' })).status, 'ok');
  assert.match((await detectAcceleration(['/sdk'], { resolve: found, check: async () => 'MISSING', platform: 'win32' })).message, /indisponível/);
  const absent = async () => { throw new Error('sem emulador'); };
  assert.equal((await detectAcceleration(['/sdk'], { resolve: absent, platform: 'linux', kvm: async () => {} })).status, 'ok');
  assert.match((await detectAcceleration(['/sdk'], { resolve: absent, platform: 'win32' })).message, /ainda não está instalado/);
});

test('o doctor pergunta o Java uma vez só, refazendo o que se sabia, e o resultado diz a versão', async () => {
  const { detectJava } = await import('../../../../../src/contexts/prerequisites/application/tools/check-java.mjs');
  let asked = 0;
  const item = await detectJava(async () => { asked += 1; return { home: '/j', major: 11, source: 'PATH' }; });
  assert.equal(asked, 1);
  assert.equal(item.status, 'warn');
  assert.match(item.message, /versão 11/);
});

test('Java lento: a linha não oferece instalar (sem link de instalação) e a ação é verificar de novo', async () => {
  const { presentItem } = await import('../../../../../src/contexts/prerequisites/application/checks/doctor.mjs');
  const { javaItem } = await import('../../../../../src/contexts/prerequisites/application/tools/check-java.mjs');
  const item = presentItem(javaItem({ installed: [], onPath: false, slow: true }));
  assert.equal(item.code, 'JAVA_SLOW');
  assert.equal(item.prerequisite, undefined);
  assert.match(item.action, /Verificar de novo/);
  assert.notEqual(presentItem(javaItem({ installed: [], onPath: false })).prerequisite, undefined, 'Java que falta continua com a instalação');
});
