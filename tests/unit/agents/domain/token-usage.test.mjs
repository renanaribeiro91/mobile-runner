import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsOfSession, usageView } from '../../../../src/contexts/agents/domain/token-usage.mjs';

const request = (key, more) => ({ key, agent: 'Conversa principal', calls: [], runner: false, reads: [], sent: 10, cached: 100, written: 1, measured: true, ...more });

test('gasto da sessão: conta o pedido que a usou e o que só leu a resposta, cada um uma vez, e deixa o resto de fora', () => {
  const calls = new Map([['t1', 'Ver a tela'], ['t2', 'Tocar'], ['t3', 'Ver a tela']]);
  const found = requestsOfSession([
    request('a', { calls: ['t1'], runner: true }),
    request('b', { calls: ['t2', 't3'], runner: true, reads: ['t1'], skill: 'runner-copiloto:validar' }),
    request('leitura', { reads: ['t2', 't3'], calls: ['outra-ferramenta'] }),
    request('outra sessão', { calls: ['x'], runner: true, reads: ['t3'] }),
    request('sem relação'),
    request('sem medida', { calls: ['t1'], runner: true, agent: 'explorador', sent: 0, cached: 0, written: 0, measured: false }),
  ], calls);
  assert.deepEqual(found.map(item => [item.key, item.action]), [['a', 'Ver a tela'], ['b', 'Tocar + Ver a tela'], ['leitura', 'Ler a resposta e concluir'], ['sem medida', 'Ver a tela']]);
  const view = usageView(found, 2);
  assert.deepEqual([view.requests, view.sent, view.cached, view.written, view.unmeasured, view.unknown], [3, 30, 300, 3, 1, 2]);
  for (const group of [view.actions, view.agents]) assert.equal(group.reduce((total, item) => total + item.sent, 0), view.sent, 'cada grupo soma o total');
  assert.deepEqual(view.skills.map(item => [item.name, item.requests]), [['runner-copiloto:validar', 1]]);
});
