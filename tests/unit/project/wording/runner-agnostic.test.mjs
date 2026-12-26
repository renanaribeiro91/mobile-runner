import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usesCode, usesName } from '../../../support/scan/forbidden-names.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
// Only the names are hashed (forbidden-names.mjs): the words never appear in the repository, tests included.
const removedFeatures = /\bremoteUrlInjection\b|\bMR_REMOTE_/;
const quotedCode = /['"`]([a-z]{2,4})['"`]/gi;
const internalHost = /https?:\/\/[^\s/'"`)]*\.(corp|intranet|internal|lan)\b/i;
const CODE_DIRECTORIES = /^(src|electron|scripts|ui\/src)\//;

// Every file the repository carries: tracked or not yet added, ignored files left out. Binary and huge files are skipped.
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\0').filter(Boolean);

async function lines(file) {
  const bytes = await readFile(path.join(root, file)).catch(() => null);
  if (!bytes || bytes.length > 2 * 1024 * 1024 || bytes.subarray(0, 4096).includes(0)) return [];
  return bytes.toString('utf8').split('\n');
}

test('o repositório inteiro (código, testes, scripts, docs e configs) não cita empresa, hospedagem, projeto ou endereço interno', async () => {
  const offenders = [];
  for (const file of files) {
    const text = await lines(file);
    const hit = text.findIndex(line => usesName(line) || removedFeatures.test(line) || internalHost.test(line));
    if (hit >= 0) offenders.push(`${file}:${hit + 1}`);
  }
  assert.deepEqual(offenders, []);
});

test('o Runner não usa códigos de projeto como valor: diferenças ficam no contrato do projeto', async () => {
  const offenders = [];
  for (const file of files.filter(item => CODE_DIRECTORIES.test(item) && /\.(mjs|js|cjs|ts|tsx)$/.test(item) && !/\.test\./.test(item))) {
    const hit = (await lines(file)).findIndex(line => [...line.matchAll(quotedCode)].some(match => usesCode(match[1])));
    if (hit >= 0) offenders.push(`${file}:${hit + 1}`);
  }
  assert.deepEqual(offenders, []);
});

test('a ajuda não usa códigos de projeto: exemplos usam nomes genéricos', async () => {
  const offenders = [];
  for (const file of [...files.filter(item => /^docs\/.*\.md$/.test(item)), 'src/contracts/schemas/mobile-runner-project.schema.json']) {
    const hit = (await lines(file)).findIndex(line => usesCode(line));
    if (hit >= 0) offenders.push(`${file}:${hit + 1}`);
  }
  assert.deepEqual(offenders, []);
});

test('o único nome de hospedagem permitido é o do arquivo de CI que o Runner lê para achar a versão do Node', async () => {
  const host = ['bit', 'bucket'].join('');
  assert.ok(!usesName(`${host}-pipelines.yml`));
  assert.ok(usesName(`https://exemplo.invalid/${host}/projeto`));
  assert.ok(usesName(['materialize', 'Bsc'].join('')));
  assert.ok(usesCode(`o ${['M', 'OB'].join('')} abre`));
});
