import nodeTest, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { freePort } from '../../../../../../../src/shared/network/free-port.mjs';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { createWdaManager } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-manager.mjs';
import { SCREEN_SETTINGS } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-manager.constants.mjs';
import { announcedAddress, deviceFailure, reasonOf } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/build/wda-output.mjs';
import { releaseIdleAgents, releaseParkedAgents } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-parking.mjs';
import { createWdaClient } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/client/wda-client.mjs';
import { createControlRegistry } from '../../../../../../../src/contexts/devices/application/session/control/device-controls.mjs';

// The iPhone's agent is opened by Xcode: there is none of it off a Mac.
const test = process.platform === 'darwin' ? nodeTest : nodeTest.skip;

afterEach(() => releaseParkedAgents());

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Where the fake phone really listens: the 8100 of this computer may be in use, by another test or by the Runner itself. */
const agentPort = await freePort();
const reached = port => port === 8100 ? agentPort : port;
const read = file => readFile(file, 'utf8').catch(() => '');
const until = async (check, ms = 60000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await check()) return true; await new Promise(resolve => setTimeout(resolve, 25)); } return false; };

/**
 * A real executable standing in for xcodebuild: it logs its arguments, answers -version, writes an xctestrun where `-derivedDataPath` says,
 * and for test-without-building runs a real HTTP server on the port the manager chose (TEST_RUNNER_USE_PORT), on the address it asked for (TEST_RUNNER_USE_IP).
 */
async function toolchain(t, { build = '17F42', failBuild = '', buildSeconds = 0, ready = true, versionFails = false, launchFails = '', launchFailsOnce = '', announces = '', directFails = 0, silentFirst = false, says = '' } = {}) {
  const root = await fixture(t), bin = path.join(root, 'bin');
  await mkdir(bin);
  const log = path.join(root, 'xcodebuild.log'), listener = path.join(root, 'listener.txt'), pidFile = path.join(root, 'wda.pid');
  await writeFile(path.join(root, 'server.mjs'), `import http from 'node:http'; import { writeFileSync } from 'node:fs';
const [port, host] = process.argv.slice(2); writeFileSync(${JSON.stringify(listener)}, host + ':' + port);
http.createServer((request, response) => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ value: { ready: ${ready}, build: { version: '17.2.1' } } })); }).listen(port === '8100' ? ${agentPort} : Number(port), host);`);
  const script = `#!/bin/sh
echo "$@" >> ${JSON.stringify(log)}
if [ "$1" = "-version" ]; then ${versionFails ? 'echo "xcode-select: error: tool xcodebuild requires Xcode" >&2; exit 1' : `echo "Xcode 26.5"; echo "Build version ${build}"; exit 0`}; fi
if [ "$1" = "build-for-testing" ]; then
  ${buildSeconds ? `sleep ${buildSeconds}` : ''}
  ${failBuild ? `echo "${failBuild}" >&2; exit 65` : ''}
  while [ $# -gt 0 ]; do if [ "$1" = "-derivedDataPath" ]; then dd="$2"; fi; shift; done
  mkdir -p "$dd/Build/Products"; echo plist > "$dd/Build/Products/WebDriverAgentRunner_iphonesimulator26.5.xctestrun"
  app="$dd/Build/Products/Debug-iphoneos/WebDriverAgentRunner-Runner.app/Frameworks"; mkdir -p "$app/XCTest.framework" "$app/Testing.framework" "$app/Other.framework"; exit 0
fi
${launchFails ? `if [ "$1" = "test-without-building" ]; then echo "${launchFails}" >&2; exit 70; fi` : ''}
${launchFailsOnce ? `if [ "$1" = "test-without-building" ] && [ ! -f ${JSON.stringify(path.join(root, 'tried'))} ]; then touch ${JSON.stringify(path.join(root, 'tried'))}; echo "${launchFailsOnce}" >&2; exit 70; fi` : ''}
if [ "$1" = "test-without-building" ]; then echo $$ > ${JSON.stringify(pidFile)}; ${announces ? `echo "ServerURLHere->${announces}<-ServerURLHere";` : ''} exec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(root, 'server.mjs'))} "$TEST_RUNNER_USE_PORT" "$TEST_RUNNER_USE_IP"; fi
`;
  await writeFile(path.join(bin, 'xcodebuild'), script); await chmod(path.join(bin, 'xcodebuild'), 0o755);
  const xcrunLog = path.join(root, 'xcrun.log');
  await writeFile(path.join(bin, 'xcrun'), `#!/bin/sh\necho "$@ alive=$(kill -0 $(cat ${JSON.stringify(pidFile)} 2>/dev/null) 2>/dev/null && echo yes || echo no)" >> ${JSON.stringify(xcrunLog)}
if [ "$1 $2" = "codesign -d" ]; then echo certificate > "\${3#--extract-certificates=}0"; fi
if [ "$1 $4" = "devicectl launch" ]; then
  tries=${JSON.stringify(path.join(root, 'direct-tries'))}; echo x >> "$tries"
  if [ "$(wc -l < "$tries")" -le ${directFails} ]; then echo "App terminated due to signal 6." >&2; exit 1; fi
  ${silentFirst ? 'if [ "$(wc -l < "$tries")" -eq 1 ]; then exec sleep 60; fi' : ''}
  echo $$ > ${JSON.stringify(pidFile)}
  ${says ? `if [ "$(wc -l < "$tries")" -eq 1 ]; then (while [ ! -f ${JSON.stringify(path.join(root, 'say'))} ]; do sleep 0.05; done; echo "${says}") & fi` : ''}
  exec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(root, 'server.mjs'))} "$DEVICECTL_CHILD_USE_PORT" 127.0.0.1
fi\n`); await chmod(path.join(bin, 'xcrun'), 0o755);
  const source = path.join(root, 'wda-source');
  // The pinned WDA's FBWebServer.m, and FBImageProcessor.m, reduced to the places the Runner patches for a physical iPhone.
  const install = async () => {
    await mkdir(path.join(source, 'WebDriverAgentLib', 'Routing'), { recursive: true });
    await writeFile(path.join(source, 'WebDriverAgentLib', 'Routing', 'FBWebServer.m'), '@implementation FBWebServer\n- (void)startServing\n{\n  [self initScreenshotsBroadcaster];\n}\n@end\n');
    await mkdir(path.join(source, 'WebDriverAgentLib', 'Utilities'), { recursive: true });
    await writeFile(path.join(source, 'WebDriverAgentLib', 'Utilities', 'FBImageProcessor.m'), 'CGFloat recompressionQuality = MAX(0.9, 0.5);\n');
    return { source };
  };
  const make = (extra = {}) => createWdaManager({ udid: 'UDID-1', root: path.join(root, 'wda'), install, xcodebuild: path.join(bin, 'xcodebuild'), xcrun: path.join(bin, 'xcrun'), launchTimeoutMs: 60000, ...extra });
  return { root, log, listener, pidFile, xcrunLog, source, make,
    builds: async () => (await read(log)).split('\n').filter(line => line.startsWith('build-for-testing')) };
}

test('compila uma vez sem assinatura para qualquer Simulador, abre na porta livre só em loopback e entrega o cliente', async t => {
  const tc = await toolchain(t);
  const manager = tc.make(); t.after(() => manager.stop());
  const client = await manager.ready();
  assert.equal(manager.state(), 'ready');
  const [build] = await tc.builds();
  assert.match(build, new RegExp(`-project ${tc.source}/WebDriverAgent.xcodeproj -scheme WebDriverAgentRunner -destination generic/platform=iOS Simulator -derivedDataPath ${tc.root}/wda/17.2.1/build-17F42 CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= GCC_TREAT_WARNINGS_AS_ERRORS=0`));
  const launch = (await read(tc.log)).split('\n').find(line => line.startsWith('test-without-building'));
  assert.match(launch, /-xctestrun .*\.xctestrun -destination id=UDID-1$/);
  assert.equal(await read(tc.listener), `127.0.0.1:${client.port}`, 'o WDA escuta só em loopback, na porta que o Runner escolheu');
  assert.equal((await client.status()).ready, true);
});

test('o build fica em cache por versão do Xcode: segunda sessão não compila de novo; Xcode novo compila de novo', async t => {
  const first = await toolchain(t);
  const a = first.make(); await a.ready(); await a.stop();
  const b = first.make(); t.after(() => b.stop());
  await b.ready();
  assert.equal((await first.builds()).length, 1);
  const updated = await toolchain(t, { build: '17G99' });
  const c = updated.make({ root: path.join(first.root, 'wda') }); t.after(() => c.stop());
  await c.ready();
  assert.equal((await updated.builds()).length, 1, 'outro Xcode, outra pasta de build');
});

test('dois Simuladores compilando ao mesmo tempo dividem um build só', async t => {
  const tc = await toolchain(t, { buildSeconds: 1 });
  const one = tc.make({ udid: 'UDID-1' }), two = tc.make({ udid: 'UDID-2' });
  t.after(() => Promise.all([one.stop(), two.stop()]));
  await Promise.all([one.ready(), two.ready()]);
  assert.equal((await tc.builds()).length, 1);
});

test('falha de compilação vira WDA_BUILD_FAILED com a linha do erro, sem o caminho da máquina; nada fica em cache', async t => {
  const tc = await toolchain(t, { failBuild: '/Users/someone/Library/WebDriverAgent/Foo.m:10:3: error: no such module Foo' });
  const manager = tc.make({ retryAfterMs: 0 });
  await assert.rejects(manager.ready(), error => error.code === 'WDA_BUILD_FAILED' && error.details.reason === 'Foo.m:10:3: error: no such module Foo');
  assert.equal(manager.state(), 'failed');
  await assert.rejects(manager.ready(), { code: 'WDA_BUILD_FAILED' });
  assert.equal((await tc.builds()).length, 2, 'passado o intervalo, tenta compilar de novo (nada ficou marcado como pronto)');
});

test('depois de uma falha, chamadas seguidas não recompilam em laço: o erro vem na hora até o intervalo passar', async t => {
  const tc = await toolchain(t, { failBuild: 'error: boom' });
  const manager = tc.make({ retryAfterMs: 60000 });
  await assert.rejects(manager.ready(), { code: 'WDA_BUILD_FAILED' });
  await assert.rejects(manager.ready(), { code: 'WDA_BUILD_FAILED' });
  await assert.rejects(manager.ready(), { code: 'WDA_BUILD_FAILED' });
  assert.equal((await tc.builds()).length, 1);
});

test('sem Xcode (só as ferramentas de linha de comando) é TOOLCHAIN_MISSING, sem tentar compilar', async t => {
  const tc = await toolchain(t, { versionFails: true });
  await assert.rejects(tc.make().ready(), error => error.code === 'TOOLCHAIN_MISSING' && error.details.tool === 'xcode');
  assert.equal((await tc.builds()).length, 0);
});

test('compilando por mais tempo que a espera, quem pede ouve em que passo está, e a preparação continua', async t => {
  const tc = await toolchain(t, { buildSeconds: 1 });
  const manager = tc.make({ waitMs: 100 }); t.after(() => manager.stop());
  await assert.rejects(manager.ready(), error => error.code === 'WDA_UNAVAILABLE' && /sendo compilado pela primeira vez/.test(error.details.reason));
  assert.equal(manager.state(), 'building');
  assert.match(manager.reason(), /compilado/);
  assert.ok(await until(() => manager.state() === 'ready'), 'a compilação seguiu sozinha e o WDA abriu');
  assert.ok((await manager.ready()).port > 0);
});

test('parar fecha a sessão do WDA e o app do agente antes de derrubar o xcodebuild, para o SpringBoard do Simulador não cair', async t => {
  const tc = await toolchain(t);
  const closedWhileAlive = [];
  const manager = tc.make({ clientOf: options => { const client = createWdaClient(options); const close = client.close; client.close = async () => { closedWhileAlive.push(alive(Number(await read(tc.pidFile)))); return close(); }; return client; } });
  await manager.ready();
  const pid = Number(await read(tc.pidFile));
  await manager.stop({ keep: false });
  assert.deepEqual(closedWhileAlive, [true], 'a sessão do WDA fecha com o xcodebuild ainda vivo');
  assert.match(await read(tc.xcrunLog), /simctl terminate UDID-1 com\.facebook\.WebDriverAgentRunner\.xctrunner alive=yes/);
  assert.ok(await until(() => !alive(pid)));
});

test('parar um iPhone de verdade pede ao aparelho que feche o app do agente, com o pacote assinado do Runner', async t => {
  const tc = await toolchain(t);
  const asked = [];
  const manager = tc.make({ device: { hardwareUdid: 'HW', arch: 'arm64', team: 'TEAM1', bundleId: 'dev.mobilerunner.wda.team1', forward: async port => ({ port: reached(port), close: async () => {} }) }, terminateOnDevice: async bundleId => { asked.push(bundleId); } });
  await manager.ready();
  await manager.stop({ keep: false });
  assert.deepEqual(asked, ['dev.mobilerunner.wda.team1.xctrunner']);
});

test('parar derruba o processo do WDA, pede ao Simulador que feche o app do agente e mantém o build', async t => {
  const tc = await toolchain(t);
  const manager = tc.make();
  await manager.ready();
  const pid = Number(await read(tc.pidFile));
  assert.ok(alive(pid));
  await manager.stop({ keep: false });
  assert.ok(await until(() => !alive(pid)), 'o processo do WDA terminou');
  assert.match(await read(tc.xcrunLog), /simctl terminate UDID-1 com\.facebook\.WebDriverAgentRunner\.xctrunner/);
  assert.equal(manager.state(), 'idle');
});

test('o agente que morre com a sessão aberta é aberto de novo no próximo pedido, sem ficar com o cliente morto', async t => {
  const tc = await toolchain(t);
  const manager = tc.make(); t.after(() => manager.stop());
  const first = await manager.ready();
  const pid = Number(await read(tc.pidFile));
  process.kill(pid);
  assert.ok(await until(() => manager.state() === 'idle'), 'o gerenciador percebeu que o agente caiu');
  const second = await manager.ready();
  assert.notEqual(second, first);
  assert.equal((await second.status()).ready, true);
  assert.notEqual(Number(await read(tc.pidFile)), pid, 'abriu outro processo');
  assert.equal((await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length, 2);
});

test('o agente que fecha sozinho reabre na hora, sem esperar pedido, avisa no log e para de insistir depois do limite', async t => {
  const tc = await toolchain(t);
  const notices = [];
  const manager = tc.make({ relaunchDelayMs: 50, maxRestarts: 1, onNotice: (severity, code) => notices.push([severity, code]) }); t.after(() => manager.stop());
  await manager.ready();
  const launches = async () => (await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length;
  assert.deepEqual(notices, [['info', 'DEVICE_CONTROL_READY']]);
  process.kill(Number(await read(tc.pidFile)));
  assert.ok(await until(async () => await launches() === 2 && manager.state() === 'ready'), 'reabriu sozinho');
  assert.deepEqual(notices, [['info', 'DEVICE_CONTROL_READY'], ['warn', 'DEVICE_CONTROL_RESTART'], ['info', 'DEVICE_CONTROL_READY']]);
  process.kill(Number(await read(tc.pidFile)));
  assert.ok(await until(() => manager.state() === 'idle'));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await launches(), 2, 'passado o limite, espera o próximo pedido');
});

test('falha ao abrir avisa no log com a causa', async t => {
  const tc = await toolchain(t, { launchFails: 'Testing failed: device is locked' });
  const notices = [];
  const manager = tc.make({ onNotice: (severity, code, message) => notices.push([severity, code, message]) }); t.after(() => manager.stop());
  await assert.rejects(manager.ready());
  assert.equal(notices.length, 1);
  assert.equal(notices[0][1], 'DEVICE_CONTROL_FAILED');
  assert.match(notices[0][2], /^A tela do aparelho não abriu/);
});

test('o fim da sessão deixa o agente vivo para a próxima, e o fechar do Runner o derruba, como o registro de controles faz', async t => {
  const tc = await toolchain(t);
  const managers = new Map();
  const controls = createControlRegistry({ open: id => { const wda = tc.make(); managers.set(id, wda); return { control: wda, close: () => wda.stop() }; } });
  await controls.of('sessao-1').ready();
  const first = Number(await read(tc.pidFile));
  assert.ok(alive(first));
  await controls.drop('sessao-1');
  assert.equal(managers.get('sessao-1').state(), 'idle');
  assert.ok(alive(first), 'a sessão acabou: o agente fica vivo para a próxima');
  await controls.of('sessao-2').ready();
  assert.equal(Number(await read(tc.pidFile)), first, 'a sessão seguinte assume o mesmo agente');
  await controls.dropAll();
  await releaseParkedAgents();
  assert.ok(await until(() => !alive(first)), 'o Runner fechou: o agente saiu');
});

test('sessão que acaba enquanto o WDA ainda abre: o processo é derrubado e quem esperava ouve que a sessão terminou', async t => {
  const tc = await toolchain(t, { ready: false });
  const manager = tc.make({ launchTimeoutMs: 20000 });
  const waiting = manager.ready().then(() => 'pronto', error => error);
  assert.ok(await until(() => existsSync(tc.pidFile)), 'o WDA começou a abrir');
  const pid = Number(await read(tc.pidFile));
  await manager.stop({ keep: false });
  assert.ok(await until(() => !alive(pid)), 'o processo terminou com a sessão');
  const outcome = await waiting;
  assert.equal(outcome.code, 'WDA_UNAVAILABLE');
  assert.match(outcome.details.reason, /a sessão terminou/);
});

const launchesOf = async tc => (await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length;

test('a segunda sessão no mesmo aparelho e build assume o agente que ficou vivo, sem abrir o xcodebuild de novo', async t => {
  const tc = await toolchain(t);
  const first = tc.make(); await first.ready();
  const pid = Number(await read(tc.pidFile));
  await first.stop();
  assert.ok(alive(pid), 'parar só fecha a sessão do WDA');
  const second = tc.make();
  const client = await second.ready();
  assert.equal(second.state(), 'ready');
  assert.equal((await client.status()).ready, true);
  assert.equal(await launchesOf(tc), 1);
  assert.equal(Number(await read(tc.pidFile)), pid);
  await second.stop({ keep: false });
  assert.ok(await until(() => !alive(pid)));
});

test('ninguém mais usando o aparelho: o automatizador sai sozinho, fechando o app dele antes do processo', async t => {
  const tc = await toolchain(t);
  const manager = tc.make({ parkedMs: 50, inUse: () => false });
  await manager.ready();
  const pid = Number(await read(tc.pidFile));
  await manager.stop();
  assert.ok(await until(() => !alive(pid)), 'saiu sem o Runner fechar');
  assert.match(await read(tc.xcrunLog), /simctl terminate UDID-1 com\.facebook\.WebDriverAgentRunner\.xctrunner alive=yes/);
});

test('outra sessão ainda usa o automatizador do aparelho: ele fica, e sai quando ela também termina', async t => {
  const tc = await toolchain(t);
  let used = true, looks = 0;
  const manager = tc.make({ parkedMs: 50, inUse: () => { looks++; return used; } });
  await manager.ready();
  const pid = Number(await read(tc.pidFile));
  await manager.stop();
  assert.ok(await until(() => looks >= 3));
  await releaseIdleAgents();
  assert.ok(alive(pid), 'desligar a chave de uma sessão não tira o automatizador da outra');
  used = false;
  assert.ok(await until(() => !alive(pid)));
});

test('desligar a chave tira o automatizador na hora, sem esperar o prazo', async t => {
  const tc = await toolchain(t);
  const manager = tc.make({ inUse: () => false });
  await manager.ready();
  const pid = Number(await read(tc.pidFile));
  await manager.stop();
  await releaseIdleAgents();
  assert.ok(await until(() => !alive(pid), 5000));
});

test('sessão que abre enquanto o automatizador anterior fecha espera ele sair e abre o seu', async t => {
  const tc = await toolchain(t);
  const first = tc.make({ inUse: () => false }); await first.ready();
  const pid = Number(await read(tc.pidFile));
  await first.stop();
  void releaseIdleAgents();
  const second = tc.make(); t.after(() => second.stop());
  await second.ready();
  assert.ok(!alive(pid));
  assert.equal(await launchesOf(tc), 2);
  assert.ok(alive(Number(await read(tc.pidFile))));
});

test('o agente que ficou vivo e não responde mais é derrubado, e a sessão abre um novo', async t => {
  const tc = await toolchain(t);
  const first = tc.make(); await first.ready();
  const pid = Number(await read(tc.pidFile));
  await first.stop();
  process.kill(pid, 'SIGSTOP');
  const second = tc.make(); t.after(() => second.stop());
  await second.ready();
  assert.ok(await until(() => !alive(pid)), 'o agente parado foi derrubado');
  assert.equal(await launchesOf(tc), 2);
  assert.notEqual(Number(await read(tc.pidFile)), pid);
});

test('outro aparelho não assume o agente de um aparelho', async t => {
  const tc = await toolchain(t);
  const one = tc.make(); await one.ready();
  const pid = Number(await read(tc.pidFile));
  await one.stop();
  const other = tc.make({ udid: 'UDID-2' }); t.after(() => other.stop());
  await other.ready();
  assert.equal(await launchesOf(tc), 2, 'o outro aparelho abriu o seu');
  assert.ok(alive(pid), 'o agente do primeiro segue vivo');
});

test('só um agente fica vivo por aparelho: o que fica depois derruba o anterior', async t => {
  const tc = await toolchain(t);
  const a = tc.make(); await a.ready();
  const pidA = Number(await read(tc.pidFile));
  const b = tc.make(); await b.ready();
  const pidB = Number(await read(tc.pidFile));
  assert.notEqual(pidA, pidB);
  await a.stop(); await b.stop();
  assert.ok(await until(() => !alive(pidA)), 'o anterior foi derrubado');
  assert.ok(alive(pidB));
});

test('depois de parar, um pedido na fila não abre o WDA de novo: só um gerenciador novo começa', async t => {
  const tc = await toolchain(t);
  const manager = tc.make();
  await manager.ready();
  await manager.stop();
  const launches = async () => (await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length;
  const before = await launches();
  manager.warm();
  await assert.rejects(manager.ready(), { code: 'WDA_UNAVAILABLE' });
  assert.equal(await launches(), before);
  assert.equal(manager.state(), 'idle');
});

test('WDA que fica em silêncio além do prazo é derrubado e vira WDA_UNAVAILABLE dizendo o silêncio, sem culpar o aparelho', async t => {
  const tc = await toolchain(t, { ready: false });
  const manager = tc.make({ launchTimeoutMs: 400 });
  await assert.rejects(manager.ready(), error => error.code === 'WDA_UNAVAILABLE' && /parou de responder enquanto abria \(\d+ s sem resposta\)/.test(error.details.reason));
  const pid = Number(await read(tc.pidFile));
  assert.ok(await until(() => !alive(pid)));
});

test('Simulador que o xcodebuild não acha vira aparelho não encontrado, e um que está em uso vira ocupado; o resto segue WDA_UNAVAILABLE', async t => {
  const cases = [['xcodebuild: error: Unable to find a device matching the provided destination specifier', 'DEVICE_UNREACHABLE'],
    ['Testing failed: The device is busy', 'DEVICE_BUSY'], ['algo inesperado', 'WDA_UNAVAILABLE']];
  for (const [output, code] of cases) {
    const tc = await toolchain(t, { launchFails: output });
    const manager = tc.make(); t.after(() => manager.stop());
    await assert.rejects(manager.ready(), error => error.code === code, output);
    assert.equal(manager.state(), 'failed');
  }
});

const SERVER_DIED = 'WebDriverAgentRunner-Runner encountered an error (Failed to install or launch the test runner. (Underlying Error: The operation couldn’t be completed. (Mach error -308 - (ipc/mig) server died)))';

test('o serviço de testes que cai ao abrir é tentado uma vez de novo e o controle abre', async t => {
  const tc = await toolchain(t, { launchFailsOnce: SERVER_DIED });
  const manager = tc.make({ relaunchDelayMs: 10 }); t.after(() => manager.stop());
  assert.ok(await manager.ready());
  assert.equal((await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length, 2);
});

test('o serviço de testes que cai duas vezes falha com mensagem própria, sem pedir para desbloquear', async t => {
  const tc = await toolchain(t, { launchFails: SERVER_DIED });
  const manager = tc.make({ relaunchDelayMs: 10 }); t.after(() => manager.stop());
  await assert.rejects(manager.ready(), error => error.code === 'WDA_SERVICE_INTERRUPTED');
  assert.equal((await read(tc.log)).split('\n').filter(line => line.startsWith('test-without-building')).length, 2);
});

test('a linha do erro sai sem o caminho da máquina', () => {
  assert.equal(reasonOf(['ok', '/Users/a/b/File.m:1:2: error: bad thing', 'depois']), 'File.m:1:2: error: bad thing');
  assert.equal(reasonOf([]), '');
  assert.equal(reasonOf(['Testing started', 'xcodebuild: error: The certificate used to sign "WebDriverAgentRunner-Runner" has been revoked.', '', '** TEST EXECUTE FAILED **']),
    'xcodebuild: error: The certificate used to sign "WebDriverAgentRunner-Runner" has been revoked.');
  assert.equal(deviceFailure(['Developer certificate is not valid for this device', '** TEST EXECUTE FAILED **'], 'WDA_UNAVAILABLE').code, 'WDA_SIGNING_FAILED');
});

const phone = (closed = []) => ({ hardwareUdid: '00008101-001650DC0E00801E', arch: 'arm64e', team: 'TEAM123456', bundleId: 'dev.mobilerunner.wda.team123456',
  forward: async port => ({ port: reached(port), close: async () => { closed.push(port); } }) });

test('iPhone de verdade: compila assinado com o time e o id próprio, em cache por Xcode, time, arquitetura e aparelho, e abre na 8100 sem restringir o IP', async t => {
  const tc = await toolchain(t);
  const closed = [];
  const manager = tc.make({ device: phone(closed) }); t.after(() => manager.stop());
  const client = await manager.ready();
  const [build] = await tc.builds();
  assert.match(build, new RegExp(`-destination id=00008101-001650DC0E00801E -derivedDataPath ${tc.root}/wda/17.2.1/build-device-17F42-TEAM123456-arm64e-00008101-001650DC0E00801E-runner2 -allowProvisioningUpdates -allowProvisioningDeviceRegistration CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM=TEAM123456 PRODUCT_BUNDLE_IDENTIFIER=dev.mobilerunner.wda.team123456 GCC_TREAT_WARNINGS_AS_ERRORS=0`));
  assert.doesNotMatch(build, /CODE_SIGNING_ALLOWED=NO/);
  const launch = (await read(tc.log)).split('\n').find(line => line.startsWith('test-without-building'));
  assert.match(launch, /-destination id=00008101-001650DC0E00801E$/);
  assert.equal(await read(tc.listener), ':8100', 'o aparelho escuta na 8100 e o Runner chega nela pelo encaminhamento, não pelo IP');
  assert.equal(client.port, agentPort);
  assert.equal((await client.status()).ready, true);
  const again = tc.make({ device: phone() }); t.after(() => again.stop());
  await manager.stop({ keep: false }); await again.ready();
  assert.equal((await tc.builds()).length, 1, 'mesmo time e aparelho: não compila de novo');
  assert.deepEqual(closed.sort(), [8100, 9100], 'parar fecha o encaminhamento do comando e o da tela');
});

const DIRECT = 'dev.mobilerunner.wda.team123456.xctrunner';
const sinceLines = async (file, start) => (await read(file)).split('\n').filter(line => line.startsWith(start));

test('iPhone com iOS 17 ou mais novo: abre direto o app instalado, instala uma vez só e o Xcode não abre nada', async t => {
  const tc = await toolchain(t);
  const manager = tc.make({ device: { ...phone(), coreDevice: 'CORE-1' } }); t.after(() => manager.stop({ keep: false }));
  assert.equal((await (await manager.ready()).status()).ready, true);
  const app = path.join(tc.root, 'wda/17.2.1/build-device-17F42-TEAM123456-arm64e-00008101-001650DC0E00801E-runner2/direct/WebDriverAgentRunner-Runner.app');
  assert.deepEqual(['XCTest.framework', 'Testing.framework', 'Other.framework'].map(name => existsSync(path.join(app, 'Frameworks', name))), [false, false, true], 'sem as bibliotecas que só o Xcode usa');
  assert.match((await sinceLines(tc.xcrunLog, 'devicectl device process launch'))[0], new RegExp(`--device CORE-1 --terminate-existing --console ${DIRECT}`));
  await manager.stop({ keep: false });
  const again = tc.make({ device: { ...phone(), coreDevice: 'CORE-1' } }); t.after(() => again.stop({ keep: false }));
  await again.ready();
  assert.equal((await sinceLines(tc.xcrunLog, 'devicectl device install')).length, 1);
  assert.equal((await sinceLines(tc.log, 'test-without-building')).length, 0);
});

test('o app instalado que não abre é aberto outra vez, depois instalado de novo; se ainda assim não abrir, o Xcode abre', async t => {
  for (const [directFails, installs, xcode] of [[1, 1, 0], [2, 2, 0], [3, 2, 1]]) {
    const tc = await toolchain(t, { directFails });
    const manager = tc.make({ device: { ...phone(), coreDevice: 'CORE-1' } });
    assert.equal((await (await manager.ready()).status()).ready, true);
    assert.equal((await sinceLines(tc.xcrunLog, 'devicectl device install')).length, installs);
    assert.equal((await sinceLines(tc.log, 'test-without-building')).length, xcode);
    await manager.stop({ keep: false });
  }
});

test('o iPhone que tira a permissão do app no meio do uso: ele é fechado e reaberto na hora, sem ninguém pedir', async t => {
  const tc = await toolchain(t, { says: 'Error Domain=XCTDaemonErrorDomain Code=41 Not authorized for performing UI testing actions.' });
  const manager = tc.make({ device: { ...phone(), coreDevice: 'CORE-1' }, relaunchDelayMs: 50 }); t.after(() => manager.stop({ keep: false }));
  await manager.ready();
  const before = await read(tc.pidFile);
  await writeFile(path.join(tc.root, 'say'), '');
  assert.ok(await until(async () => manager.state() === 'ready' && await read(tc.pidFile) !== before, 15000));
});

test('a abertura que fica muda é encerrada em segundos e o app é instalado de novo na hora, sem repetir a mesma abertura', async t => {
  const tc = await toolchain(t, { silentFirst: true });
  const manager = tc.make({ silentOpenMs: 3000, device: { ...phone(), coreDevice: 'CORE-1' } }); t.after(() => manager.stop({ keep: false }));
  assert.equal((await (await manager.ready()).status()).ready, true);
  assert.equal((await sinceLines(tc.xcrunLog, 'devicectl device process launch')).length, 2);
  assert.equal((await sinceLines(tc.xcrunLog, 'devicectl device install')).length, 2);
  assert.equal((await sinceLines(tc.log, 'test-without-building')).length, 0);
});

test('a tela que demora a abrir diz só o que a pessoa faz no iPhone', async t => {
  const tc = await toolchain(t, { ready: false });
  const manager = tc.make({ waitMs: 300, device: { ...phone(), coreDevice: 'CORE-1' } }); t.after(() => manager.stop({ keep: false }));
  await until(() => existsSync(tc.pidFile) || (manager.warm(), false), 15000);
  await assert.rejects(manager.screen(), error => error.details.pending && /digite nele.*Ativar Automação de Interface/.test(error.details.reason));
});

test('o agente do iPhone que sai sozinho fecha os dois encaminhamentos, sem esperar o fim da sessão', async t => {
  const tc = await toolchain(t);
  const closed = [];
  const manager = tc.make({ device: phone(closed) }); t.after(() => manager.stop());
  await manager.ready();
  process.kill(Number(await read(tc.pidFile)));
  assert.ok(await until(() => closed.length === 2));
  assert.deepEqual(closed.sort(), [8100, 9100]);
});

test('iPhone bloqueado ao abrir o automatizador: avisa uma vez, não guarda a falha e abre sozinho depois de desbloquear', async t => {
  const tc = await toolchain(t);
  let locked = true;
  const told = [];
  const manager = tc.make({ device: async () => { if (locked) throw Object.assign(new Error(), { code: 'IOS_DEVICE_LOCKED' }); return phone(); }, onNotice: (severity, code, text) => told.push([code, text]) }); t.after(() => manager.stop());
  for (let i = 0; i < 3; i++) await assert.rejects(manager.ready(), error => error.code === 'IOS_DEVICE_LOCKED' && error.details.pending === true);
  assert.deepEqual(told.map(([code]) => code), ['DEVICE_CONTROL_FAILED']);
  assert.match(told[0][1], /desbloqueie a tela e o Runner continua sozinho/);
  locked = false;
  assert.equal((await (await manager.ready()).status()).ready, true);
});

test('a descoberta do time falha dentro do agente: WDA_NO_SIGNING_TEAM vira falha do agente, com o motivo exposto para o modo sem agente', async t => {
  const tc = await toolchain(t);
  const manager = tc.make({ device: async () => { throw Object.assign(new Error(), { code: 'WDA_NO_SIGNING_TEAM' }); } });
  await assert.rejects(manager.ready(), { code: 'WDA_NO_SIGNING_TEAM' });
  assert.equal(manager.state(), 'failed');
  assert.equal(manager.failure().code, 'WDA_NO_SIGNING_TEAM');
  assert.equal((await tc.builds()).length, 0);
});

test('compilação assinada que o Xcode recusa vira WDA_SIGNING_FAILED com a linha do erro', async t => {
  const tc = await toolchain(t, { failBuild: 'error: Signing for "WebDriverAgentRunner" requires a development team. Select a development team in the Signing & Capabilities editor.' });
  const manager = tc.make({ device: phone() });
  await assert.rejects(manager.ready(), error => error.code === 'WDA_SIGNING_FAILED' && /requires a development team/.test(error.details.reason));
});

test('a saída do xcodebuild no aparelho diz o que fazer: Modo Desenvolvedor, confiança, bloqueio, assinatura; o resto mantém o código dado', () => {
  const code = (text, fallback = 'WDA_UNAVAILABLE') => deviceFailure(text.split('\n'), fallback).code;
  assert.equal(code('error: Developer Mode is disabled on the device.'), 'IOS_DEVELOPER_MODE_OFF');
  assert.equal(code('Unable to launch br.x because it has an invalid code signature, inadequate entitlements or its profile has not been explicitly trusted by the user.'), 'IOS_DEVELOPER_APP_UNTRUSTED');
  assert.equal(code('Failed to launch: the device was not, or could not be, unlocked.'), 'IOS_DEVICE_LOCKED');
  assert.equal(code('error: No profiles for \'x\' were found: Xcode couldn\'t find any iOS App Development provisioning profiles'), 'WDA_SIGNING_FAILED');
  assert.equal(code('error: No Account for Team "ABC".'), 'WDA_SIGNING_FAILED');
  assert.equal(code('Foo.m:10:3: error: no such module Foo', 'WDA_BUILD_FAILED'), 'WDA_BUILD_FAILED');
  assert.equal(deviceFailure(['/Users/x/Foo.m:1: error: boom'], 'WDA_BUILD_FAILED').details.reason, 'Foo.m:1: error: boom');
});

test('iPhone fora do usbmux (só pela rede): o agente abre mas o Runner não o alcança, e a falha vira IOS_DEVICE_USB_REQUIRED na hora, sem esperar o prazo', async t => {
  const tc = await toolchain(t);
  const manager = tc.make({ launchTimeoutMs: 60000, device: { ...phone(), forward: async () => ({ port: 1, failure: () => existsSync(tc.pidFile) ? new Error('DEVICE_NOT_CONNECTED') : undefined, close: async () => {} }) } });
  const started = Date.now();
  await assert.rejects(manager.ready(), { code: 'IOS_DEVICE_USB_REQUIRED' });
  assert.ok(Date.now() - started < 10000);
  const pid = Number(await read(tc.pidFile));
  assert.ok(await until(() => !alive(pid)), 'o agente foi derrubado');
});

test('numa sessão o agente devolve a frente ao app dela, e nunca tira da frente um app que a pessoa abriu', async t => {
  for (const [top, pressed, app] of [['dev.mobilerunner.wda.team123456.xctrunner', []], ['dev.mobilerunner.wda.team123456.xctrunner', ['br.com.exemplo'], 'br.com.exemplo'], ['br.com.loja', [], 'br.com.exemplo']]) {
    const tc = await toolchain(t), buttons = [];
    const manager = tc.make({ appInFront: () => app, device: phone(), clientOf: () => ({ status: async () => ({ ready: true }), settings: async () => {}, appOnTop: async () => top, activate: async id => { buttons.push(id); }, close: async () => {} }) });
    await manager.ready();
    assert.deepEqual(buttons, pressed);
    await manager.stop({ keep: false });
  }
});

test('o iPhone que sumiu e voltou abre no pedido seguinte, sem repetir a falha guardada', async t => {
  const tc = await toolchain(t);
  let away = true;
  const manager = tc.make({ retryAfterMs: 60000, device: { ...phone(), forward: async () => ({ port: away ? 1 : agentPort, failure: () => away && existsSync(tc.pidFile) ? new Error('DEVICE_NOT_CONNECTED') : undefined, close: async () => {} }) } });
  await assert.rejects(manager.ready(), { code: 'IOS_DEVICE_USB_REQUIRED' });
  away = false;
  assert.ok(await manager.ready());
  await manager.stop({ keep: false });
});

test('VPN que leva o endereço do iPhone para fora da rede local: a falha diz isso e o que fazer; sem VPN, fala da rede Wi-Fi', async t => {
  for (const [vpn, said] of [[true, /VPN deste Mac.*Ligue o cabo USB/], [false, /mesma rede Wi-Fi/], [null, /mesma rede Wi-Fi/]]) {
    const tc = await toolchain(t, { announces: 'http://192.168.0.20:8100' });
    const manager = tc.make({ launchTimeoutMs: 1500, viaVpn: async () => vpn, device: { ...phone(), forward: async () => ({ port: 1, failure: () => undefined, close: async () => {} }) } });
    await assert.rejects(manager.ready(), error => { assert.match(error.details?.reason ?? error.reason, said); return true; });
  }
});

test('o controle que abre num iPhone de verdade deixa a evidência de Automação de Interface daquele aparelho; no Simulador não', async t => {
  const tc = await toolchain(t);
  const seen = [];
  const manager = tc.make({ device: phone([]), onAutomation: (udid, outcome) => seen.push([udid, outcome]) }); t.after(() => manager.stop());
  await manager.ready();
  assert.deepEqual(seen, [['00008101-001650DC0E00801E', 'ok']]);
  const simulator = tc.make({ onAutomation: (udid, outcome) => seen.push([udid, outcome]) }); t.after(() => simulator.stop());
  await simulator.ready();
  assert.equal(seen.length, 1);
});

test('o build do WDA passa do prazo de silêncio enquanto escreve, morre no silêncio e morre no teto total', async () => {
  const { runLogged } = await import('../../../../../../../src/contexts/devices/infrastructure/ios/agent/build/wda-output.mjs');
  const { spawn } = await import('node:child_process');
  const run = (script, options) => runLogged(process.execPath, ['-e', script], { spawnImpl: spawn, ...options }).done;
  assert.equal(await run("let n = 0; const t = setInterval(() => { console.log('Compiling ' + n); if (++n === 8) clearInterval(t); }, 100);", { idleMs: 400 }), 0);
  assert.notEqual(await run('setInterval(() => {}, 1000)', { idleMs: 300 }), 0);
  const started = Date.now();
  assert.notEqual(await run("setInterval(() => console.log('x'), 40);", { idleMs: 5000, ceilingMs: 400 }), 0);
  assert.ok(Date.now() - started < 3000);
});

test('o endereço que o agente anuncia ao escutar é lido da saída, IPv4 ou IPv6', () => {
  assert.equal(announcedAddress(['Testing started', '2026-01-01 WebDriverAgentRunner-Runner[1:2] ServerURLHere->http://192.168.0.5:8100<-ServerURLHere']), '192.168.0.5');
  assert.equal(announcedAddress(['ServerURLHere->http://[fd00::5]:8100<-ServerURLHere']), 'fd00::5');
  assert.equal(announcedAddress(['Testing started']), '');
});

test('linhas internas de diagnóstico do Xcode ([MT]) nunca viram motivo', () => {
  const lines = ['2026-01-01 xcodebuild[1:2] [MT] DVTDevice: Error locating DeviceSupport directory', '2026-01-01 xcodebuild[1:2] [MT] IDERunDestination: Supported platforms for the buildables in the current scheme is empty.'];
  assert.equal(reasonOf(lines), '');
  assert.equal(reasonOf([...lines, 'Testing failed: device is locked']), 'Testing failed: device is locked');
});

test('a tela ao vivo do iPhone vai em metade do tamanho e qualidade 50, não em JPEG cheio a 30 quadros', () => {
  assert.deepEqual(SCREEN_SETTINGS, { mjpegServerScreenshotQuality: 50, mjpegServerFramerate: 30, mjpegScalingFactor: 50 });
});

/** A client whose first settings call happens while the person stops the session: the last thing the opening does with a ready agent. */
const stoppingWhileOpening = (stop) => options => { const client = createWdaClient(options); const settings = client.settings; let once = false; client.settings = async value => { if (!once) { once = true; await stop(); } return settings(value); }; return client; };

test('parar enquanto o agente recém-aberto ainda é ajustado não deixa o xcodebuild vivo sem dono', async t => {
  const tc = await toolchain(t);
  let manager;
  manager = tc.make({ clientOf: stoppingWhileOpening(() => manager.stop()) });
  await assert.rejects(manager.ready(), { code: 'WDA_UNAVAILABLE' });
  const pid = Number(await read(tc.pidFile));
  assert.ok(await until(() => !alive(pid), 10000), 'o processo do agente foi encerrado');
});

test('parar enquanto o agente guardado é retomado o devolve à espera, sem deixá-lo órfão', async t => {
  const tc = await toolchain(t);
  let second, stopping = false;
  // The kept agent answers `status` while the second session takes it over: the person stops right then.
  const first = tc.make({ clientOf: options => { const client = createWdaClient(options); const status = client.status; client.status = async () => { if (stopping) { stopping = false; await second.stop(); } return status(); }; return client; } });
  await first.ready(); await first.stop();
  const pid = Number(await read(tc.pidFile));
  second = tc.make();
  stopping = true;
  await assert.rejects(second.ready(), { code: 'WDA_UNAVAILABLE' });
  await releaseParkedAgents();
  assert.ok(await until(() => !alive(pid), 10000), 'continuou na fila, então o fim do Runner o encerra');
});

test('sem a permissão do agente nada abre o automatizador: nem o toque, nem a tela, nem a rede; com ela, abre', async () => {
  let allowed = false;
  const opened = [];
  const wda = createWdaManager({ udid: 'x', allowed: () => allowed, device: async () => { opened.push('aparelho'); throw new Error('basta ter tentado'); }, install: async () => { opened.push('fonte'); throw new Error('basta ter tentado'); }, xcodebuild: '/usr/bin/false', xcrun: '/usr/bin/false', waitMs: 20 });
  wda.warm();
  const refused = { details: { reason: /Agente pode tocar e digitar está desligada/ } };
  for (const ask of [() => wda.ready(), () => wda.screen(), () => wda.relay()]) await assert.rejects(ask, error => refused.details.reason.test(error.details.reason));
  assert.deepEqual([opened, wda.state()], [[], 'idle']);
  allowed = true;
  wda.warm();
  assert.equal(await until(() => opened.length > 0, 5000), true);
  await wda.stop();
});
