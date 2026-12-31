import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { computerRoots } from '../../../../../src/contexts/device-route/infrastructure/certificates/trusted-roots.mjs';

test('as autoridades públicas e o que não dá para ler ficam de fora: sem nada do computador, o texto é vazio', () => {
  assert.equal(computerRoots([...tls.rootCertificates.slice(0, 3), 'quebrado']), '');
});
