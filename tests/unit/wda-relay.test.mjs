import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { patchWebServer, RELAY_VERSION, relaySource } from '../../src/contexts/device-route/infrastructure/wda-relay.mjs';
import { createWdaManager } from '../../src/contexts/devices/infrastructure/ios/wda-manager.mjs';

const WEB_SERVER = '@implementation FBWebServer\n- (void)startServing\n{\n  [self initScreenshotsBroadcaster];\n}\n@end\n';

test('o relay entra no WDA antes da classe e liga logo depois da tela; outro WDA sem os pontos falha dizendo por quê', () => {
  const patched = patchWebServer(WEB_SERVER, 'static void MRRelayStart(void) {}');
  assert.ok(patched.indexOf('static void MRRelayStart') < patched.indexOf('@implementation FBWebServer'));
  assert.match(patched, /\[self initScreenshotsBroadcaster\];\n {2}MRRelayStart\(\);\n/);
  assert.throws(() => patchWebServer('@implementation Outro\n', 'x'), error => error.code === 'WDA_BUILD_FAILED' && /túnel do aparelho/.test(error.details.reason));
});

test('a cópia com o relay fica ao lado da fonte fixada, uma por versão do relay, e a fonte baixada não muda', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wda-relay-'));
  const source = path.join(root, 'source');
  await mkdir(path.join(source, 'WebDriverAgentLib', 'Routing'), { recursive: true });
  await mkdir(path.join(source, 'WebDriverAgent.xcodeproj'));
  await writeFile(path.join(source, 'WebDriverAgentLib', 'Routing', 'FBWebServer.m'), WEB_SERVER);
  const patched = await relaySource(source);
  assert.equal(patched, `${source}-relay-${RELAY_VERSION}`);
  const text = await readFile(path.join(patched, 'WebDriverAgentLib', 'Routing', 'FBWebServer.m'), 'utf8');
  assert.match(text, /MRR1 <token> <port>/, 'é o relay do repositório (wda-relay.m)');
  assert.match(text, /MRRelayStart\(\);/);
  assert.equal(await readFile(path.join(source, 'WebDriverAgentLib', 'Routing', 'FBWebServer.m'), 'utf8'), WEB_SERVER);
  assert.equal(await relaySource(source), patched, 'a segunda vez reaproveita a cópia');
});

test('só o iPhone físico tem túnel pelo agente: o Simulador compartilha a rede do Mac', async () => {
  const manager = createWdaManager({ udid: 'SIM-1' });
  await assert.rejects(manager.relay(), error => error.code === 'IOS_REVERSE_FAILED');
});
