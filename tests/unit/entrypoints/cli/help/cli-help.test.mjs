import test from 'node:test';
import assert from 'node:assert/strict';
import { CLI_HELP } from '../../../../../src/entrypoints/cli/arguments/help.constants.mjs';
import { parseArguments, sessionIntent } from '../../../../../src/entrypoints/cli/arguments/arguments.mjs';

test('toda opção de session plan/start citada na ajuda é aceita pelo analisador', () => {
  const plan = CLI_HELP.split('\n').find(line => line.includes('session plan'));
  const flags = [...plan.matchAll(/--([a-z-]+)/g)].map(match => match[1]);
  assert.ok(flags.includes('link') && flags.includes('variant'));
  for (const flag of flags) {
    const value = flag === 'source-mode' ? 'ref' : flag === 'android-user' ? 'work' : 'x';
    assert.doesNotThrow(() => parseArguments(['session', 'plan', '--repo', 'r', '--stage', 'dsv', `--${flag}`, value]), flag);
  }
});

test('cache prune aceita --max-age-days só como inteiro positivo e a ajuda o cita', () => {
  assert.match(CLI_HELP, /cache prune .*--max-age-days/);
  assert.doesNotThrow(() => parseArguments(['cache', 'prune', '--max-age-days', '30']));
  for (const value of ['0', '-1', 'x', '1.5']) assert.throws(() => parseArguments(['cache', 'prune', '--max-age-days', value]), value);
  assert.throws(() => parseArguments(['logs', '--session', 'x', '--max-age-days', '30']));
});

test('--link pode se repetir, uma vez para cada projeto ligado', () => {
  const { options } = parseArguments(['session', 'plan', '--repo', 'r', '--stage', 'dsv', '--link', 'carrinho', '--link', 'pagamentos']);
  assert.deepEqual(options.link, ['carrinho', 'pagamentos']);
  assert.throws(() => parseArguments(['session', 'plan', '--repo', 'r', '--stage', 'dsv', '--remote-url', 'http://localhost:4201/a.js']));
});

test('--link <projeto>[@<ref>]: sem @ é a pasta do projeto, com @ é a branch ou tag', async () => {
  const { options } = parseArguments(['session', 'plan', '--repo', 'r', '--stage', 'dsv', '--source', 'local', '--link', 'carrinho@develop', '--link', 'pagamentos']);
  assert.deepEqual((await sessionIntent(options)).links, [{ repositoryId: 'carrinho', sourceMode: 'ref', ref: 'develop' }, { repositoryId: 'pagamentos', sourceMode: 'local' }]);
});
