import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { agentSource, patchFrameQuality } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/build/wda-source.mjs';
import { AGENT_SOURCE_VERSION } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/build/wda-source.constants.mjs';

const WEB_SERVER = '@implementation FBWebServer\n- (void)startServing\n{\n  [self initScreenshotsBroadcaster];\n}\n@end\n';
const IMAGES = 'CGFloat recompressionQuality = MAX(0.9,\n  MIN(FBMaxCompressionQuality, 0.5));\n';

test('a imagem ao vivo sai na qualidade pedida, sem o piso de 90%; outro WDA sem esse ponto falha dizendo por quê', () => {
  assert.match(patchFrameQuality(IMAGES), /MAX\(FBMinCompressionQuality,/);
  assert.throws(() => patchFrameQuality('nada'), error => error.code === 'WDA_BUILD_FAILED' && /qualidade da imagem/.test(error.details.reason));
});

test('a cópia com os ajustes do Runner fica ao lado da fonte fixada, uma por versão, e a fonte baixada não muda', async () => {
  const source = path.join(await mkdtemp(path.join(os.tmpdir(), 'wda-source-')), 'source');
  const server = ['WebDriverAgentLib', 'Routing', 'FBWebServer.m'], images = ['WebDriverAgentLib', 'Utilities', 'FBImageProcessor.m'];
  for (const [file, text] of [[server, WEB_SERVER], [images, IMAGES]]) {
    await mkdir(path.dirname(path.join(source, ...file)), { recursive: true });
    await writeFile(path.join(source, ...file), text);
  }
  await mkdir(path.join(source, 'WebDriverAgent.xcodeproj'));
  const patched = await agentSource(source);
  assert.equal(patched, `${source}-runner-${AGENT_SOURCE_VERSION}`);
  const text = await readFile(path.join(patched, ...server), 'utf8');
  assert.match(text, /MRR1 <token> <port>/, 'é o relay do repositório (wda-relay.m)');
  assert.match(text, /MRRelayStart\(\);/);
  assert.doesNotMatch(await readFile(path.join(patched, ...images), 'utf8'), /MAX\(0\.9,/);
  assert.equal(await readFile(path.join(source, ...server), 'utf8'), WEB_SERVER);
  assert.equal(await agentSource(source), patched, 'a segunda vez reaproveita a cópia');
});
