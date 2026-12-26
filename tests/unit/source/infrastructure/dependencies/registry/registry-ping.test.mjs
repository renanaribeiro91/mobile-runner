import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { pingRegistry } from '../../../../../../src/contexts/source/infrastructure/dependencies/registry/registry-ping.mjs';
import { tokenKeyFor } from '../../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.mjs';

const registryUrl = 'https://registry.example.test/npm/';
const secret = 'FAKE-REGISTRY-TOKEN-SENTINEL';

async function fakeNpm(t, mode = 'ok') {
  const root = await fixture(t);
  const capturePath = path.join(root, 'capture.json');
  const scriptPath = path.join(root, 'fake-npm.mjs');
  await writeFile(scriptPath, `
    import { readFileSync, statSync, writeFileSync } from 'node:fs';
    const config = readFileSync(process.env.npm_config_userconfig, 'utf8');
    const settings = Object.fromEntries(config.split('\\n').filter(Boolean).map(line => {
      const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)];
    }));
    const capture = {
      argv: process.argv.slice(2), cwd: process.cwd(),
      tokenPresent: Object.keys(settings).some(key => key.endsWith(':_authToken')),
      registry: settings.registry, strictSsl: settings['strict-ssl'],
      cafile: settings.cafile, caFromEnv: process.env.npm_config_cafile,
      proxy: process.env.HTTPS_PROXY, npmProxy: process.env.npm_config_https_proxy,
      noProxy: process.env.NO_PROXY, extraCa: process.env.NODE_EXTRA_CA_CERTS,
      strictFromEnv: process.env.npm_config_strict_ssl,
      globalTlsDisabled: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
      configMode: statSync(process.env.npm_config_userconfig).mode & 0o777,
      directoryMode: statSync(process.cwd()).mode & 0o777,
      logRetention: process.env.npm_config_logs_max,
      globalConfig: process.env.npm_config_globalconfig,
    };
    writeFileSync(${JSON.stringify(capturePath)}, JSON.stringify(capture));
    switch (${JSON.stringify(mode)}) {
      case 'auth':
        process.stderr.write('npm ERR! code E401\\n' + config);
        process.stdout.write(config);
        process.exitCode = 1;
        break;
      case 'tls':
        process.stderr.write('UNABLE_TO_GET_ISSUER_CERT_LOCALLY\\n');
        process.exitCode = 1;
        break;
      case 'down':
        process.stderr.write('ECONNREFUSED\\n');
        process.exitCode = 1;
        break;
      case 'sem-ping':
        process.stderr.write('npm error code E404\\n');
        process.exitCode = 1;
        break;
      case 'fora':
        process.stderr.write('npm error code E503\\n');
        process.exitCode = 1;
        break;
      case 'hang':
        setInterval(() => {}, 1000);
        break;
      default:
        process.stdout.write('PONG\\n');
    }
  `);
  return {
    root, capturePath,
    node: { nodePath: process.execPath, npmCliPath: scriptPath },
  };
}

async function captured(fixtureData) {
  return JSON.parse(await readFile(fixtureData.capturePath, 'utf8'));
}

async function assertClean(fixtureData) {
  const entries = await readdir(path.join(fixtureData.root, 'registry-ping'));
  assert.deepEqual(entries, [], 'nenhum diretório temporário após npm ping');
}

test('ping real pelo runtime selecionado: token em npmrc 0600, fora de argv e resposta', async t => {
  for (const token of [undefined, secret]) {
    const context = await fakeNpm(t);
    const result = await pingRegistry({ registryUrl: registryUrl.slice(0, -1),
      node: context.node, token, env: { PATH: process.env.PATH }, root: context.root });
    assert.deepEqual(result, { status: 'ok', authenticationVerified: false });
    const evidence = await captured(context);
    assert.deepEqual(evidence.argv, ['ping']);
    assert.equal(evidence.registry, registryUrl);
    assert.equal(evidence.tokenPresent, token !== undefined);
    assert.equal(evidence.configMode, 0o600);
    assert.equal(evidence.directoryMode, 0o700);
    assert.equal(evidence.logRetention, '0');
    assert.equal(evidence.globalTlsDisabled, undefined);
    assert.equal(JSON.stringify(evidence).includes(secret), false);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(evidence.cwd.startsWith(context.root + path.sep), true);
    await assertClean(context);
  }
});

test('token também é selecionado pelo escopo npmrc; stderr/stdout do npm não são devolvidos', async t => {
  const context = await fakeNpm(t, 'auth');
  const result = await pingRegistry({ registryUrl, node: context.node, root: context.root,
    npmrc: { [tokenKeyFor(registryUrl)]: secret }, env: {} });
  assert.deepEqual(result, { status: 'blocked', code: 'REGISTRY_AUTH_MISSING' });
  assert.equal((await captured(context)).tokenPresent, true);
  assert.equal(JSON.stringify(result).includes(secret), false);
  await assertClean(context);
});

test('indisponibilidade e erro TLS são classificados sem declarar conectividade', async t => {
  for (const [mode, expected] of [
    ['down', { status: 'blocked', code: 'REGISTRY_UNREACHABLE' }],
    ['sem-ping', { status: 'ok', authenticationVerified: false }],
    ['fora', { status: 'blocked', code: 'REGISTRY_UNREACHABLE', httpStatus: '503' }],
    ['tls', { status: 'blocked', code: 'REGISTRY_UNREACHABLE', tlsChainError: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }],
  ]) {
    const context = await fakeNpm(t, mode);
    const result = await pingRegistry({ registryUrl, node: context.node, root: context.root, env: {} });
    assert.deepEqual(result, expected);
    await assertClean(context);
  }
});

test('timeout e abort encerram npm antes da limpeza', async t => {
  const timeout = await fakeNpm(t, 'hang');
  assert.deepEqual(await pingRegistry({ registryUrl, node: timeout.node, root: timeout.root,
    timeoutMs: 700, env: {} }),
  { status: 'blocked', code: 'REGISTRY_UNREACHABLE', timedOut: true });
  await assertClean(timeout);

  const abort = await fakeNpm(t, 'hang');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300);
  try {
    await assert.rejects(pingRegistry({ registryUrl, node: abort.node, root: abort.root,
      timeoutMs: 2000, signal: controller.signal, env: {} }), { code: 'PREFLIGHT_CANCELLED' });
  } finally { clearTimeout(timer); }
  await assertClean(abort);
});

test('herda CA/proxy e strict-ssl explícito sem transportar desativação global TLS', async t => {
  const context = await fakeNpm(t);
  const result = await pingRegistry({ registryUrl, node: context.node, root: context.root,
    chainError: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', npmrc: {
      'strict-ssl': 'true', cafile: path.join(context.root, 'corporate-ca.pem'),
    }, env: {
      PATH: process.env.PATH, HTTPS_PROXY: 'http://proxy.example.test:8080',
      NO_PROXY: 'localhost', npm_config_https_proxy: 'http://npm-proxy.example.test:8080',
      npm_config_cafile: path.join(context.root, 'npm-ca.pem'),
      NODE_EXTRA_CA_CERTS: path.join(context.root, 'node-ca.pem'),
      NODE_TLS_REJECT_UNAUTHORIZED: '0', npm_config_strict_ssl: 'true',
    } });
  assert.deepEqual(result, { status: 'ok', authenticationVerified: false,
    tlsWarning: { code: 'TLS_CHAIN_INCOMPLETE', host: 'registry.example.test', relaxed: false } });
  const evidence = await captured(context);
  assert.equal(evidence.strictSsl, 'true');
  assert.equal(evidence.strictFromEnv, 'true');
  assert.equal(evidence.cafile, path.join(context.root, 'corporate-ca.pem'));
  assert.equal(evidence.caFromEnv, path.join(context.root, 'npm-ca.pem'));
  assert.equal(evidence.proxy, 'http://proxy.example.test:8080');
  assert.equal(evidence.npmProxy, 'http://npm-proxy.example.test:8080');
  assert.equal(evidence.noProxy, 'localhost');
  assert.equal(evidence.extraCa, path.join(context.root, 'node-ca.pem'));
  assert.equal(evidence.globalTlsDisabled, undefined);
  await assertClean(context);
});

test('relaxamento TLS exige opt-in e fica restrito ao processo npm', async t => {
  const context = await fakeNpm(t);
  const result = await pingRegistry({ registryUrl, node: context.node, root: context.root,
    env: {}, chainError: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    allowRegistryTlsRelaxation: true });
  assert.equal(result.status, 'ok');
  assert.equal(result.tlsWarning?.relaxed, true);
  const evidence = await captured(context);
  assert.equal(evidence.strictFromEnv, 'false');
  assert.equal(evidence.globalTlsDisabled, undefined);
  await assertClean(context);
});

test('falha no spawn não deixa credenciais ou workspace temporário', async t => {
  const context = await fakeNpm(t);
  const result = await pingRegistry({ registryUrl, root: context.root, token: secret,
    node: { ...context.node, nodePath: path.join(context.root, 'missing-node') }, env: {} });
  assert.deepEqual(result, { status: 'blocked', code: 'PROBE_UNAVAILABLE' });
  assert.equal(JSON.stringify(result).includes(secret), false);
  await assertClean(context);
});

test('rejeita injeção em token, configuração e URL antes do spawn', async t => {
  const context = await fakeNpm(t);
  for (const options of [
    { token: `${secret}\nstrict-ssl=false` },
    { npmrc: { 'strict-ssl': 'true\nregistry=https://evil.example.test/' } },
    { registryUrl: 'https://registry.example.test/\nregistry=https://evil.example.test/' },
  ]) {
    await assert.rejects(pingRegistry({ registryUrl, node: context.node, root: context.root,
      env: {}, ...options }), { code: 'CONFIG_INVALID' });
  }
  await assert.rejects(access(context.capturePath), { code: 'ENOENT' });
});
