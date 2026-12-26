import test from 'node:test';
import assert from 'node:assert/strict';
import { argsAsJson, parseHttp, plain } from '../../../../../../src/contexts/observation/domain/report/session/report-values.mjs';
import { reportFacts, sessionReport } from '../../../../../../src/contexts/observation/domain/report/session/session-report.mjs';

const at = (second, rest) => ({ ts: `2026-12-21T10:00:${String(second).padStart(2, '0')}.000Z`, severity: 'info', ...rest });
const events = [
  at(1, { channel: 'console', message: 'carregou', detail: { args: [{ $o: '', p: [['id', 7], ['nome', 'Ana']] }] } }),
  at(2, { channel: 'http', id: 'abc123def-1', message: 'GET 200 /api/consultas?pagina=1 · 42 ms', detail: { host: 'api.exemplo.test' } }),
  at(3, { channel: 'http', id: 'abc123def-2', message: 'POST falhou /api/login · 5 ms' }),
  at(4, { channel: 'console', severity: 'error', message: 'Falha ao salvar\nsegunda linha', detail: { stack: [{ function: 'salvar', url: 'app.js', line: 3, column: 9 }] } }),
  at(5, { channel: 'activity', message: 'Tocou em "Entrar"' }),
  at(6, { channel: 'activity', severity: 'warn', message: 'Não agiu: o agente não tem permissão para tocar e digitar nesta sessão' }),
  at(7, { channel: 'runner', message: '{"ok":true,"itens":[1,2]}' }),
];
const detail = { method: 'GET', url: 'https://api.exemplo.test/api/consultas?pagina=1', status: 200, durationMs: 41.6, requestHeaders: { accept: 'application/json' }, responseHeaders: { 'content-type': 'application/json' },
  request: { kind: 'empty', size: 0 }, response: { kind: 'json', size: 20, text: '{\n  "total": 1\n}' } };
const facts = [['Projeto', 'Loja'], ['Plataforma', 'Android'], ['Aparelho', '']];
const flat = text => text.replace(/^ {2}/gm, '');
const make = extra => sessionReport({ title: 'Loja · dsv', facts, events, generatedAt: '2026-12-21T10:05:00.000Z', ...extra });
const order = text => ['## Resumo', '## Erros', '## Rede', '## Console', '## Ações do agente', '## Arquivos'].map(title => text.indexOf(title));

test('cabeçalho, seções fixas na ordem e campos vazios omitidos', () => {
  const text = make({ files: ['logs.md'] });
  assert.match(text, /^# Loja · dsv\n\n- Projeto: Loja\n- Plataforma: Android\n- Gerado em: 21 de dezembro de 2026 às \d\d:05:00\n/);
  assert.doesNotMatch(text, /Aparelho/);
  const positions = order(text);
  assert.ok(positions.every(position => position > 0) && positions.every((position, index) => index === 0 || position > positions[index - 1]));
  assert.match(text, /7 linhas: 1 erro, 2 requisições \(1 com falha\), 2 no console, 2 ações do agente/);
});

test('seção sem conteúdo some', () => {
  const text = sessionReport({ title: 't', facts: [], events: [at(1, { channel: 'console', message: 'oi' })], generatedAt: 'agora' });
  assert.deepEqual(['## Erros', '## Rede', '## Ações do agente', '## Arquivos'].filter(title => text.includes(title)), []);
});

test('rede em tabela com link para o detalhe inline ou para o arquivo; corpos e cabeçalhos inteiros', () => {
  const inline = make({ requests: { 'abc123def-1': detail } });
  assert.match(inline, /\| \d.* \| GET \| \/api\/consultas\?pagina=1 \(api\.exemplo\.test\) \| 200 \| 42 \| \[detalhe\]\(#requisicao-1\) \|/);
  assert.match(inline, /### requisicao-1[\s\S]*accept: application\/json[\s\S]*```json\n\{\n  "total": 1\n\}\n```/);
  assert.match(inline, /\| POST \| \/api\/login \| falhou \| 5 \|  \|/);
  const linked = make({ requestLink: id => `requisicoes/${id}.json` });
  assert.match(linked, /\[detalhe\]\(requisicoes\/abc123def-2\.json\)/);
});

test('JSON, valores do console e pilha em blocos; erro só em Erros; aviso do agente marcado', () => {
  const text = flat(make());
  assert.match(text, /```json\n\{\n  "id": 7,\n  "nome": "Ana"\n\}\n```/);
  assert.match(text, /```json\n\{\n  "ok": true,\n  "itens": \[\n    1,\n    2\n  \]\n\}\n```/);
  const errors = text.slice(text.indexOf('## Erros'), text.indexOf('## Rede'));
  assert.match(errors, /Falha ao salvar\nsegunda linha/);
  assert.match(errors, /em salvar \(app\.js:3:9\)/);
  assert.equal(text.slice(text.indexOf('## Console')).includes('Falha ao salvar'), false);
  assert.match(text, /· activity · aviso · Não agiu: o agente não tem permissão para tocar e digitar nesta sessão/);
});

test('versão curta (resumo) sem rede, console e ações; blocos com crases não quebram', () => {
  const brief = make({ brief: true });
  assert.deepEqual(['## Rede', '## Console', '## Ações do agente'].filter(title => brief.includes(title)), []);
  assert.match(brief, /## Erros/);
  const text = flat(sessionReport({ title: 't', facts: [], events: [at(1, { channel: 'console', message: 'a\n```\nb' })], generatedAt: 'x' }));
  assert.match(text, /````\na\n```\nb\n````/);
});

test('ajudantes: linha http, texto sem cor e valores do console', () => {
  assert.deepEqual(parseHttp('GET 404 /x?a=1 · 9 ms'), { method: 'GET', status: '404', path: '/x', query: '?a=1', ms: '9' });
  assert.equal(parseHttp('lixo'), null);
  assert.equal(plain('\u001b[31mErro\u001b[0m\r\nfim'), 'Erro\nfim');
  assert.equal(argsAsJson(['{"a":1}']), '{\n  "a": 1\n}');
});

test('reportFacts: mesmos campos e ordem, datas legíveis, fim real só com sessão encerrada', () => {
  const session = { state: 'RUNNING', platform: 'ios', stage: 'dsv', device: 'iPhone 17', sourceMode: 'local', branch: 'feat/x', commitSha: 'abc', createdAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:30:00.000Z' };
  const names = facts => facts.map(([name]) => name);
  const running = reportFacts(session, { project: 'Loja' });
  assert.deepEqual(names(running), ['Projeto', 'Branch', 'Commit', 'Ambiente', 'Plataforma', 'Aparelho', 'Início', 'Fim', 'Estado']);
  const value = (facts, name) => facts.find(([key]) => key === name)[1];
  assert.equal(value(running, 'Branch'), 'feat/x (pasta do projeto)');
  assert.equal(value(running, 'Plataforma'), 'iPhone');
  assert.equal(value(running, 'Estado'), 'Em execução');
  assert.equal(value(running, 'Fim'), 'em andamento');
  assert.match(value(running, 'Início'), /^21 de dezembro de 2026 às \d\d:00:00$/);
  const stopped = reportFacts({ ...session, state: 'STOPPED', sourceMode: 'ref', ref: 'main' }, { project: 'Loja' });
  assert.match(value(stopped, 'Fim'), /^21 de dezembro de 2026 às \d\d:30:00$/);
  assert.equal(value(stopped, 'Branch'), 'main');
});
