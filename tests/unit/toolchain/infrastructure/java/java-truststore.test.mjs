import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { fixture } from '../../../../support/core/helpers.mjs';
import { javaTrustOptions } from '../../../../../src/contexts/toolchain/infrastructure/java/java-truststore.mjs';
import { sdkToolEnv } from '../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';

async function company(t) {
  const dir = await fixture(t);
  await writeFile(path.join(dir, 'ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=empresa', '-config', 'ca.cnf', '-extensions', 'ext'], { cwd: dir, stdio: 'ignore' });
  const ca = await readFile(path.join(dir, 'ca.pem'), 'utf8');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca2.key', '-out', 'ca2.pem', '-days', '2', '-subj', '/CN=filial', '-config', 'ca.cnf', '-extensions', 'ext'], { cwd: dir, stdio: 'ignore' });
  const other = await readFile(path.join(dir, 'ca2.pem'), 'utf8');
  const bundle = path.join(dir, 'trust.pem');
  await writeFile(bundle, `${rootCertificates[0]}\n${ca}\n${other}\n${ca}`);
  const home = path.join(dir, 'jdk');
  await mkdir(path.join(home, 'lib/security'), { recursive: true });
  await writeFile(path.join(home, 'lib/security/cacerts'), 'x');
  return { dir, bundle, home };
}

test('com CA da empresa: truststore PKCS12 com o cacerts do JDK e um alias por autoridade nova, guardado por hash', async t => {
  const { dir, bundle, home } = await company(t);
  const calls = [];
  const exec = async (file, args) => {
    const source = args[args.indexOf('-srckeystore') + 1];
    calls.push([path.basename(file), args[0], await readFile(source)]);
    await writeFile(args[args.indexOf('-destkeystore') + 1], 'p12');
  };
  const options = await javaTrustOptions({ javaHome: home, root: dir, bundle, platform: 'linux', exec });
  assert.match(options, /-Djavax\.net\.ssl\.trustStore="[^"]+\.p12" -Djavax\.net\.ssl\.trustStoreType=PKCS12 -Djavax\.net\.ssl\.trustStorePassword=\S+$/);
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [['keytool', '-importkeystore'], ['keytool', '-importkeystore']], 'o Java abre duas vezes, seja qual for o número de autoridades');
  assert.equal(calls[1][2].readUInt32BE(8), 2, 'só as autoridades que a lista pública não tem entram, cada uma uma vez');
  assert.equal(calls[1][2].toString('latin1').match(/mobile-runner-[0-9a-f]{16}/g).length, 2);
  assert.equal(await javaTrustOptions({ javaHome: home, root: dir, bundle, platform: 'linux', exec }), options);
  assert.equal(calls.length, 2, 'o mesmo bundle não refaz o arquivo');
  assert.ok((await stat(options.match(/trustStore="([^"]+)"/)[1])).isFile());
});

test('sem autoridade nova ou sem keytool que funcione, nenhuma opção; o ambiente do sdkmanager leva a opção quando existe', async t => {
  const { dir, bundle, home } = await company(t);
  const publicOnly = path.join(dir, 'public.pem');
  await writeFile(publicOnly, rootCertificates[0]);
  assert.equal(await javaTrustOptions({ javaHome: home, root: dir, bundle: publicOnly, exec: async () => assert.fail('nada a importar') }), '');
  assert.equal(await javaTrustOptions({ javaHome: home, root: dir, bundle, exec: async () => { throw new Error('keytool'); } }), '');
  assert.match(sdkToolEnv({ sdk: '/s', javaHome: '/j', platform: 'linux', source: {}, trust: '-Dx=1' }).JAVA_TOOL_OPTIONS, /-Dx=1/);
});
