import test from 'node:test';
import assert from 'node:assert/strict';
import { accessProblemOf } from '../../../../../../src/contexts/source/infrastructure/git/command/git-command.mjs';

test('só a lista de IPs permitidos prova que o servidor recusa esta rede, mesmo respondendo 403', () => {
  const stderr = "remote: The repository owner has an IP allow list enabled, and 203.0.113.9 is not permitted to access this repository.\nfatal: unable to access 'https://git.example.invalid/app.git/': The requested URL returned error: 403";
  assert.equal(accessProblemOf(stderr), 'not-allowed');
});

test('servidor que não responde é rede: nome não resolvido, conexão recusada, tempo esgotado e processo morto sem saída', () => {
  for (const stderr of ['fatal: unable to access: Could not resolve host: git.example.invalid', 'ssh: connect to host git.example.invalid port 22: Connection refused',
    'fatal: unable to access: Failed to connect to git.example.invalid port 443 after 15000 ms', 'ssh: connect to host x port 22: Operation timed out', 'ssh: Could not resolve hostname git.example.invalid: Name or service not known']) {
    assert.equal(accessProblemOf(stderr), 'network', stderr);
  }
  assert.equal(accessProblemOf('', true), 'network');
});

test('login e permissão recusados são acesso negado', () => {
  for (const stderr of ["remote: Invalid username or password.\nfatal: Authentication failed for 'https://git.example.invalid/app.git/'", 'git@git.example.invalid: Permission denied (publickey).',
    'remote: Repository not found.', 'fatal: could not read Username for https://git.example.invalid: terminal prompts disabled']) {
    assert.equal(accessProblemOf(stderr), 'denied', stderr);
  }
});

test('outra falha do Git não é atribuída à rede nem ao login', () => {
  assert.equal(accessProblemOf("fatal: couldn't find remote ref refs/heads/nao-existe"), undefined);
  assert.equal(accessProblemOf('', false), undefined);
});
