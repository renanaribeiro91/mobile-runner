import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDownload } from '../../../../../src/shared/process/downloads/http-download.mjs';

test('um redirecionamento para um endereço inválido vira falha do download, sem erro solto', async t => {
  const server = http.createServer((_request, response) => { response.writeHead(302, { Location: 'http://[' }); response.end(); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  await assert.rejects(openDownload(`http://127.0.0.1:${server.address().port}/arquivo`, { env: {}, allowLoopbackHttp: true }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
});
