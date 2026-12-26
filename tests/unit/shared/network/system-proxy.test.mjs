import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSystemProxy, javaProxyOptions, parseScutilProxy, proxyEnvFrom } from '../../../../src/shared/network/system-proxy.mjs';
import { corporateProxyItem } from '../../../../src/contexts/prerequisites/application/network/check-project-network.mjs';

const sample = `<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
    2 : intranet.empresa.com
  }
  HTTPEnable : 1
  HTTPPort : 8080
  HTTPProxy : proxy.empresa.com
  HTTPSEnable : 1
  HTTPSPort : 8443
  HTTPSProxy : proxy.empresa.com
  ProxyAutoConfigEnable : 1
  ProxyAutoConfigURLString : http://pac.empresa.com/proxy.pac
}`;

test('scutil --proxy is parsed into proxies, exceptions and PAC', () => {
  const parsed = parseScutilProxy(sample);
  assert.deepEqual(parsed.https, { host: 'proxy.empresa.com', port: 8443 });
  assert.deepEqual(parsed.http, { host: 'proxy.empresa.com', port: 8080 });
  assert.deepEqual(parsed.exceptions, ['*.local', '169.254/16', 'intranet.empresa.com']);
  assert.equal(parsed.pac, 'http://pac.empresa.com/proxy.pac');
  assert.deepEqual(proxyEnvFrom(parsed), { HTTPS_PROXY: 'http://proxy.empresa.com:8443', HTTP_PROXY: 'http://proxy.empresa.com:8080',
    NO_PROXY: '.local,169.254/16,intranet.empresa.com,localhost,127.0.0.1,::1' });
});

test('disabled or empty proxies yield nothing', () => {
  const parsed = parseScutilProxy('<dictionary> {\n  ExceptionsList : <array> {\n    0 : *.local\n  }\n  HTTPEnable : 0\n  HTTPProxy : x.com\n  HTTPPort : 1\n}');
  assert.equal(parsed.http, null);
  assert.equal(proxyEnvFrom(parsed), null);
});

test('system proxy fills missing variables only, and never overrides the environment', async () => {
  const env = {};
  const result = await detectSystemProxy({ env, platform: 'darwin', read: async () => sample });
  assert.equal(env.HTTPS_PROXY, 'http://proxy.empresa.com:8443');
  assert.deepEqual([result.source, result.proxy, result.pac], ['system', 'proxy.empresa.com:8443', 'http://pac.empresa.com/proxy.pac']);
  const own = { https_proxy: 'http://meu:3128' };
  assert.equal((await detectSystemProxy({ env: own, platform: 'darwin', read: async () => sample })).source, 'env');
  assert.equal(own.HTTPS_PROXY, undefined);
  assert.equal((await detectSystemProxy({ env: {}, platform: 'linux', read: async () => sample })).source, 'none');
});

test('Gradle receives the proxy as JVM properties, without credentials', () => {
  const env = { HTTPS_PROXY: 'http://proxy.empresa.com:8443', NO_PROXY: '.local,169.254/16,intranet.empresa.com' };
  assert.equal(javaProxyOptions(env), '-Dhttps.proxyHost=proxy.empresa.com -Dhttps.proxyPort=8443 -Dhttp.nonProxyHosts=*.local|intranet.empresa.com');
  assert.equal(javaProxyOptions({ HTTPS_PROXY: 'http://u:p@proxy:1' }), '');
  assert.equal(javaProxyOptions({}), '');
});

test('doctor reports the company proxy and a PAC it cannot evaluate', () => {
  assert.equal(corporateProxyItem({ source: 'none', proxy: null, pac: null }), null);
  const found = corporateProxyItem({ source: 'system', proxy: 'proxy.empresa.com:8443', pac: null });
  assert.equal(found.status, 'ok');
  assert.match(found.message, /^Proxy detectado: proxy\.empresa\.com:8443/);
  assert.match(corporateProxyItem({ source: 'env', proxy: 'p:1', pac: null }, { HTTPS_PROXY: 'http://u:s@p:1' }).message, /o Gradle e o Android SDK não/);
  const pac = corporateProxyItem({ source: 'none', proxy: null, pac: 'http://pac.empresa.com/proxy.pac' });
  assert.equal(pac.status, 'warn');
  assert.match(pac.message, /PAC em pac\.empresa\.com/);
});
