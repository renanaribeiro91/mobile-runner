import test from 'node:test';
import assert from 'node:assert/strict';
import { registryTlsEnv } from '../../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.mjs';

const registryUrl = 'https://reg.example.test/repo/';

test('relaxamento de strict-ssl só para o host do registry e só com erro de cadeia', () => {
  const chain = registryTlsEnv({ registryUrl, env: {}, chainError: 'UNABLE_TO_GET_ISSUER_CERT' });
  assert.deepEqual(chain.env, { npm_config_strict_ssl: 'false' });
  assert.equal(chain.warning.code, 'TLS_CHAIN_INCOMPLETE');
  assert.doesNotMatch(chain.warning.fix, /Pré-requisitos|registry|npm /i);
  assert.equal(registryTlsEnv({ registryUrl, env: {}, chainError: 'CERT_HAS_EXPIRED' }).relaxed, false);
  assert.equal(registryTlsEnv({ registryUrl, env: {}, chainError: null }).relaxed, false);
});

test('configuração do usuário tem precedência e a opção desliga o relaxamento', () => {
  assert.equal(registryTlsEnv({ registryUrl, env: {}, npmrc: { 'strict-ssl': 'true' }, chainError: 'UNABLE_TO_GET_ISSUER_CERT' }).relaxed, false);
  assert.equal(registryTlsEnv({ registryUrl, env: { npm_config_strict_ssl: 'true' }, chainError: 'UNABLE_TO_GET_ISSUER_CERT' }).relaxed, false);
  const off = registryTlsEnv({ registryUrl, env: {}, chainError: 'UNABLE_TO_GET_ISSUER_CERT', allowRelaxation: false });
  assert.equal(off.relaxed, false); assert.equal(off.warning.relaxed, false);
});

test('nunca define NODE_TLS_REJECT_UNAUTHORIZED', () => {
  const result = registryTlsEnv({ registryUrl, env: {}, chainError: 'UNABLE_TO_GET_ISSUER_CERT' });
  assert.equal(Object.hasOwn(result.env, 'NODE_TLS_REJECT_UNAUTHORIZED'), false);
});
