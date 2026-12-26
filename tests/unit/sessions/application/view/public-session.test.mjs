import assert from 'node:assert/strict';
import test from 'node:test';
import { publicSession } from '../../../../../src/contexts/sessions/application/view/public-session.mjs';

const failed = { id: 's1', state: 'FAILED', repositoryId: 'loja', createdAt: '2026-01-10T10:00:00.000Z', updatedAt: '2026-01-10T10:05:00.000Z', reason: 'CLEANUP_UNVERIFIED', processOwner: { pid: 1 } };

test('a sessão que muda só o motivo chega à tela com outra data, para o aviso antigo sair', () => {
  const before = publicSession(failed), after = publicSession({ ...failed, reason: 'PROCESS_EXITED', updatedAt: '2026-01-10T10:06:00.000Z' });
  assert.equal(before.state, after.state);
  assert.equal(before.updatedAt, failed.updatedAt);
  assert.notEqual(before.updatedAt, after.updatedAt);
});

test('a tela não recebe quem é dono dos processos nem endereço fora deste computador', () => {
  const shown = publicSession({ ...failed, serverUrl: 'http://10.0.0.2:4200/', remoteUrl: 'http://localhost:4201/' });
  assert.equal(shown.processOwner, undefined);
  assert.equal(shown.serverUrl, undefined);
  assert.equal(shown.remoteUrl, 'http://localhost:4201/');
});
