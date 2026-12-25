import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedFile, extensionOf } from '../../../../electron/web-sessions/web-recorder.mjs';

const SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('o vídeo da web só é escrito na pasta de vídeos da própria sessão, com extensão de vídeo', () => {
  const dir = `/dados/artifacts/${SESSION}/videos`;
  assert.equal(allowedFile('/dados', SESSION, `${dir}/2026.mp4`), true);
  assert.equal(allowedFile('/dados', SESSION, `${dir}/2026.webm`), true);
  for (const file of [`${dir}/../x.mp4`, `${dir}/sub/x.mp4`, `${dir}/x.sh`, '/etc/passwd', `/dados/artifacts/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/videos/x.mp4`, 'videos/x.mp4', 42])
    assert.equal(allowedFile('/dados', SESSION, file), false, String(file));
  assert.equal(allowedFile('/dados', '../x', `${dir}/x.mp4`), false);
  assert.equal(extensionOf('video/mp4;codecs=avc1.42E01E'), 'mp4');
  assert.equal(extensionOf('video/webm;codecs=vp9'), 'webm');
});
