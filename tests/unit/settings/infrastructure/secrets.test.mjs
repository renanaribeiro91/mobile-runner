import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { createSecretStore } from '../../../../src/contexts/settings/infrastructure/secrets/secrets.mjs';
import { resolveCliSecrets } from '../../../../src/contexts/settings/infrastructure/secrets/cli-secrets.mjs';
import { createSecurityKeychain } from '../../../../src/contexts/settings/infrastructure/secrets/security-keychain.mjs';

test('segredos CLI são isolados por repositório e stage', async t => {
  await fixture(t);
  const env = { MR_SECRET_EXAMPLE_APP_DSV_PASSWORD: 'ENV_SENTINEL', MR_SECRET_EXAMPLE_APP_PROD_TOKEN: 'OTHER_SENTINEL' };
  assert.deepEqual({ ...await resolveCliSecrets('example.app/dsv', ['PASSWORD', 'TOKEN'], { env }) }, { PASSWORD: 'ENV_SENTINEL' });
  assert.deepEqual({ ...await resolveCliSecrets('example.app/prod', ['TOKEN'], { env }) }, { TOKEN: 'OTHER_SENTINEL' });
  // Any project environment name is a valid scope; malformed ones are not.
  for (const scope of ['example.app/Prod', 'example.app/../x', 'example.app/']) await assert.rejects(resolveCliSecrets(scope, ['TOKEN'], { env }), { code: 'CONFIG_INVALID' });
});

test('cofre armazena ciphertext, preserva escritas concorrentes e recusa basic_text', async t => {
  const root = await fixture(t);
  const safeStorage = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'keychain',
    encryptString: value => Buffer.from(value).map(byte => byte ^ 0xa5),
    decryptString: value => Buffer.from(value).map(byte => byte ^ 0xa5).toString() };
  const store = createSecretStore({ root, safeStorage, platform: 'linux' });
  await Promise.all([store.set('example.app/dsv', 'PASSWORD', 'SENTINEL-1234567890'), store.set('example.app/dsv', 'TOKEN', 'other')]);
  assert.equal(await store.get('example.app/dsv', 'PASSWORD'), 'SENTINEL-1234567890');
  assert.deepEqual((await store.status('example.app/dsv')).sort(), ['PASSWORD', 'TOKEN']);
  const file = path.join(root, 'secrets.bin');
  assert(!(await readFile(file)).includes(Buffer.from('SENTINEL-1234567890')));
  if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
  const unavailable = createSecretStore({ root, safeStorage: { ...safeStorage, getSelectedStorageBackend: () => 'basic_text' }, platform: 'linux' });
  await assert.rejects(unavailable.set('example.app/dsv', 'KEY', 'value'), { code: 'SECRET_STORAGE_UNAVAILABLE' });
});

test('consulta vazia não abre o cofre; ciphertext existente ainda exige criptografia', async t => {
  const root = await fixture(t);
  let probes = 0;
  const unavailable = createSecretStore({ root, platform: 'linux', safeStorage: {
    isEncryptionAvailable: () => { probes++; return false; },
  } });
  assert.equal(await unavailable.get('example.app/dsv', 'TOKEN'), undefined);
  assert.deepEqual(await unavailable.status('example.app/dsv'), []);
  assert.equal(probes, 0);
  await writeFile(path.join(root, 'secrets.bin'), Buffer.from('ciphertext'));
  await assert.rejects(unavailable.get('example.app/dsv', 'TOKEN'), { code: 'SECRET_STORAGE_UNAVAILABLE' });
  assert.equal(probes, 1);
});

test('instâncias concorrentes no mesmo processo esperam a vez: as duas gravações ficam', async t => {
  const root = await fixture(t);
  const safeStorage = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'keychain', encryptString: text => Buffer.from(text).reverse(), decryptString: bytes => Buffer.from(bytes).reverse().toString() };
  const a = createSecretStore({ root, safeStorage, platform: 'linux' }), b = createSecretStore({ root, safeStorage, platform: 'linux' });
  const results = await Promise.allSettled([a.set('example.app/dsv', 'ONE', '1'), b.set('example.app/dsv', 'TWO', '2')]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'fulfilled']);
  assert.deepEqual((await a.status('example.app/dsv')).sort(), ['ONE', 'TWO']);
});

test('cofre gravado por outra instalação do app começa vazio e a próxima gravação guarda o arquivo antigo ao lado', async t => {
  const root = await fixture(t);
  const other = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'keychain',
    encryptString: value => Buffer.from(value).map(byte => byte ^ 0x5a), decryptString: value => Buffer.from(value).map(byte => byte ^ 0x5a).toString() };
  await createSecretStore({ root, safeStorage: other, platform: 'linux' }).set('a/b', 'K', 'antigo-1234567890');
  const mine = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'keychain',
    encryptString: value => Buffer.from(value), decryptString: () => { throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.'); } };
  const store = createSecretStore({ root, safeStorage: mine, platform: 'linux' });
  assert.equal(await store.get('a/b', 'K'), undefined);
  assert.deepEqual(await store.status('a/b'), []);
  mine.decryptString = value => Buffer.from(value).toString();
  await store.set('a/b', 'K', 'novo-1234567890');
  assert.equal(await store.get('a/b', 'K'), 'novo-1234567890');
  assert.ok((await stat(path.join(root, 'secrets.bin.unreadable'))).size > 0);
});

const fakeKeychain = () => { const box = { value: null, sets: 0 }; return Object.assign(box, { get: async () => box.value, set: async value => { box.value = value; box.sets++; } }); };

test('macOS: cofre AES-GCM com chave do Keychain sobrevive a outra instância do app (outra assinatura) e a reinstalações', async t => {
  const root = await fixture(t), keychain = fakeKeychain();
  const first = createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} });
  await first.set('example.app/dsv', 'PASSWORD', 'SENTINEL-1234567890');
  assert.equal(keychain.sets, 1);
  const file = await readFile(path.join(root, 'secrets.bin'));
  assert.equal(file.subarray(0, 4).toString(), 'MRV1');
  assert(!file.includes(Buffer.from('SENTINEL-1234567890')));
  // A new process / a reinstalled app: nothing is shared but the Keychain item.
  const second = createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} });
  assert.equal(await second.get('example.app/dsv', 'PASSWORD'), 'SENTINEL-1234567890');
  await second.set('example.app/dsv', 'TOKEN', 'other-token-value');
  assert.deepEqual((await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).status('example.app/dsv')).sort(), ['PASSWORD', 'TOKEN']);
  assert.equal(keychain.sets, 1);
});

test('macOS: arquivo adulterado, de outro formato ou sem a chave começa vazio, nunca falha sem código', async t => {
  const root = await fixture(t), keychain = fakeKeychain();
  await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).set('a/b', 'K', 'valor-1234567890');
  const file = path.join(root, 'secrets.bin'), original = await readFile(file);
  const tampered = Buffer.from(original); tampered[tampered.length - 1] ^= 1;
  await writeFile(file, tampered);
  assert.equal(await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).get('a/b', 'K'), undefined);
  await writeFile(file, Buffer.from('safeStorage-ciphertext-de-outro-app-xxxxxxxx'));
  assert.deepEqual(await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).status('a/b'), []);
  await writeFile(file, original);
  keychain.value = null;
  assert.equal(await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).get('a/b', 'K'), undefined);
  await createSecretStore({ root, platform: 'darwin', keychain, safeStorage: {} }).set('a/b', 'K', 'novo-1234567890');
  assert.ok((await stat(path.join(root, 'secrets.bin.unreadable'))).size > 0);
});

test('macOS: Keychain indisponível falha com código próprio', async t => {
  const root = await fixture(t);
  const broken = { get: async () => { throw Object.assign(new Error('x'), { code: 'SECRET_STORAGE_UNAVAILABLE' }); }, set: async () => {} };
  await writeFile(path.join(root, 'secrets.bin'), Buffer.from('MRV1' + 'x'.repeat(40)));
  await assert.rejects(createSecretStore({ root, platform: 'darwin', keychain: broken, safeStorage: {} }).get('a/b', 'K'), { code: 'SECRET_STORAGE_UNAVAILABLE' });
});

test('o cofre não depende do nome do app: chave do Keychain com nome fixo e dados do Electron dentro da pasta de dados', async () => {
  const [vault, folder, main] = await Promise.all([readFile(new URL('../../../../src/contexts/settings/infrastructure/secrets/secrets.constants.mjs', import.meta.url), 'utf8'), readFile(new URL('../../../../electron/app/data-folder.mjs', import.meta.url), 'utf8'), readFile(new URL('../../../../electron/app/main.mjs', import.meta.url), 'utf8')]);
  assert.match(vault, /service: 'mobile-runner\.vault', account: 'mobile-runner'/);
  assert.match(folder, /const electronData = path\.join\(dataDir, 'electron'\);/);
  assert.match(main, /app\.setPath\('userData', electronData\);/);
  assert.doesNotMatch(main, /app\.(setName|getName)|app\.name/);
});

test('a chave do cofre nunca vai como argumento do security, e só conta como guardada depois de relida', async () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const fake = keeps => {
    let stored = null; const args = [];
    const run = (_file, list) => {
      args.push(list);
      if (list[0] !== '-i') return stored ? Promise.resolve({ stdout: `${stored}\n` }) : Promise.reject(Object.assign(new Error('44'), { code: 44 }));
      const done = Promise.resolve({ stdout: '' });
      done.child = { stdin: { on() {}, end(text) { if (keeps) stored = / -w (\S+) -U\n$/.exec(text)[1]; } } };
      return done;
    };
    return { keychain: createSecurityKeychain({ run }), args };
  };
  const good = fake(true);
  await good.keychain.set(key);
  assert.equal(await good.keychain.get(), key);
  assert.ok(!good.args.flat().includes(key));
  await assert.rejects(fake(false).keychain.set(key), { code: 'SECRET_STORAGE_UNAVAILABLE' });
  await assert.rejects(good.keychain.set('a -U\ndelete-keychain'), { code: 'SECRET_STORAGE_UNAVAILABLE' });
});
