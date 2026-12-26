import test from 'node:test';
import assert from 'node:assert/strict';
import { patchWebServer } from '../../../../../src/contexts/device-route/infrastructure/ios/wda-relay.mjs';
import { createWdaManager } from '../../../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-manager.mjs';

const WEB_SERVER = '@implementation FBWebServer\n- (void)startServing\n{\n  [self initScreenshotsBroadcaster];\n}\n@end\n';

test('o relay entra no WDA antes da classe e liga logo depois da tela; outro WDA sem os pontos falha dizendo por quê', () => {
  const patched = patchWebServer(WEB_SERVER, 'static void MRRelayStart(void) {}');
  assert.ok(patched.indexOf('static void MRRelayStart') < patched.indexOf('@implementation FBWebServer'));
  assert.match(patched, /\[self initScreenshotsBroadcaster\];\n {2}MRRelayStart\(\);\n/);
  assert.throws(() => patchWebServer('@implementation Outro\n', 'x'), error => error.code === 'WDA_BUILD_FAILED' && /túnel do aparelho/.test(error.details.reason));
});

test('só o iPhone físico tem túnel pelo agente: o Simulador compartilha a rede do Mac', async () => {
  const manager = createWdaManager({ udid: 'SIM-1' });
  await assert.rejects(manager.relay(), error => error.code === 'IOS_REVERSE_FAILED');
});
