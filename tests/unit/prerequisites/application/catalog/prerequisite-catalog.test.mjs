import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { prerequisiteCatalog, prerequisiteFor, prerequisiteLink } from '../../../../../src/contexts/prerequisites/application/catalog/prerequisite-catalog.mjs';
import { npmFailureCode } from '../../../../../src/contexts/source/infrastructure/dependencies/install/dependency-installer.mjs';

test('prerequisite catalog is schema-valid, unique and maps toolchains without guessing', async () => {
  const ajv = new Ajv({ strict: true, allowUnionTypes: true }); addFormats(ajv);
  const valid = ajv.compile(JSON.parse(await readFile(new URL('../../../../../src/contracts/universal/prerequisite-action.schema.json', import.meta.url), 'utf8')));
  for (const item of prerequisiteCatalog) assert.equal(valid(item), true, `${item.code}: ${JSON.stringify(valid.errors)}`);
  assert.equal(new Set(prerequisiteCatalog.map(item => item.code)).size, prerequisiteCatalog.length);
});

test('o catálogo diz o que o Runner instala em cada sistema e o que continua link oficial', () => {
  const installId = (detector, platform) => prerequisiteLink(prerequisiteFor(detector), platform).installId;
  assert.deepEqual(['emulator', 'sdk', 'adb', 'simctl', 'git', 'jdk', 'cocoapods'].map(detector => installId(detector, 'darwin')),
    ['android-emulator', 'android-sdk', 'android-sdk', 'ios-simulator-runtime', 'git', 'jdk', 'cocoapods']);
  assert.deepEqual(['emulator', 'simctl', 'git', 'cocoapods'].map(detector => installId(detector, 'linux')), ['android-emulator', null, 'git', null]);
  assert.equal(installId('git', 'win32'), 'git');
  for (const detector of ['firewall', 'corporate-ca', 'registry']) assert.equal(installId(detector, 'darwin'), null, detector);
});

test('npm failure codes separate an out-of-sync lockfile from other install failures', () => {
  const outOfSync = 'npm error code EUSAGE\nnpm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.\nnpm error Invalid: lock file\'s archiver@5.3.2 does not satisfy archiver@8.0.0';
  assert.equal(npmFailureCode(outOfSync), 'DEPENDENCY_LOCK_OUT_OF_SYNC');
  assert.equal(npmFailureCode('npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree'), 'DEPENDENCY_INSTALL_FAILED');
  assert.equal(npmFailureCode('npm error code E401'), 'REGISTRY_AUTH_MISSING');
  assert.equal(npmFailureCode('npm error code ECONNRESET'), 'REGISTRY_UNREACHABLE');
  assert.equal(npmFailureCode('npm error code ENOTFOUND\nnpm error network request failed'), 'REGISTRY_UNREACHABLE');
  assert.equal(npmFailureCode('npm error code UNABLE_TO_GET_ISSUER_CERT_LOCALLY'), 'REGISTRY_CERTIFICATE_UNKNOWN');
  assert.equal(npmFailureCode('npm error code EBADENGINE\nnpm error Unsupported engine'), 'DEPENDENCY_INSTALL_FAILED');
  assert.equal(npmFailureCode('npm error code EJSONPARSE\nnpm error Invalid package.json in the network folder'), 'DEPENDENCY_INSTALL_FAILED');
  assert.equal(npmFailureCode('npm error network This is a problem related to network connectivity.'), 'REGISTRY_UNREACHABLE');
  assert.equal(npmFailureCode('npm error code EINTEGRITY\nnpm error sha512-AAAA integrity checksum failed when using sha512: wanted sha512-AAAA but got sha512-BBBB. (1024 bytes)'), 'DEPENDENCY_CACHE_CORRUPT');
  assert.equal(npmFailureCode('ERR_PNPM_TARBALL_INTEGRITY Got unexpected checksum for "https://r/x.tgz"'), 'DEPENDENCY_CACHE_CORRUPT');
  assert.equal(npmFailureCode(''), 'DEPENDENCY_INSTALL_FAILED');
});
