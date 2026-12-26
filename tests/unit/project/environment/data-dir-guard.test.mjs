import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const probe = ['--input-type=module', '-e', "const { dataDir } = await import('./src/shared/files/paths/paths.mjs'); console.log(dataDir);"];
const run = env => execFileSync(process.execPath, probe, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: os.homedir(), ...env } });

test('um teste sem pasta de dados própria falha em vez de escrever na pasta do usuário', () => {
  assert.throws(() => run({ NODE_TEST_CONTEXT: 'child-v8' }), error => /não usam a pasta de dados do usuário/.test(String(error.stderr)));
  assert.throws(() => run({ NODE_TEST_CONTEXT: 'child-v8', MR_DATA_DIR: path.join(os.homedir(), '.mobile-runner') }), error => /não usam a pasta de dados do usuário/.test(String(error.stderr)));
});

test('com uma pasta temporária o teste segue, e fora de teste a pasta do usuário continua sendo a padrão', () => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'mr-guard-'));
  assert.equal(run({ NODE_TEST_CONTEXT: 'child-v8', MR_DATA_DIR: temporary }).trim(), execFileSync('node', ['-e', `console.log(require('fs').realpathSync(${JSON.stringify(temporary)}))`], { encoding: 'utf8' }).trim());
  assert.equal(run({}).trim(), path.join(os.homedir(), '.mobile-runner'));
});
