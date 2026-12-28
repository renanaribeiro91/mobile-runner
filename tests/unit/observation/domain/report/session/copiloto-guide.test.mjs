import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { reportFacts, sessionReport } from '../../../../../../src/contexts/observation/domain/report/session/session-report.mjs';
import { checksOf } from '../../../../../../src/contexts/observation/domain/report/checks/checks.mjs';
import { splitFiles, ticketText } from '../../../../../../src/contexts/observation/domain/report/ticket/ticket-text.mjs';
import { root } from '../../../../../support/core/helpers.mjs';

const guide = await readFile(path.join(root, 'docs/guias/claude/copiloto.md'), 'utf8');
const skills = await readdir(path.join(root, 'copiloto/skills'));
const SESSION = '3f2a9c1e-7b4d-4e21-9a6f-0c5d8e2b1a47';
const http = (ts, message) => ({ channel: 'http', severity: 'info', ts, message });

/** Dates depend on the time zone of the computer that runs the test: only their place is compared. */
const undated = text => text.replace(/\d{1,2} de [a-zç]+ de \d{4}[^\d\n]+\d{2}:\d{2}:\d{2}/g, 'DATA').replace(/\d{2}:\d{2}:\d{2}\.\d{3}/g, 'HORA').trim();

test('o guia mostra um exemplo de cada habilidade, com os mesmos itens que a habilidade manda responder', async () => {
  for (const skill of skills) {
    const example = guide.split(`#### \`${skill}\``)[1]?.split(/\n#{2,4} /)[0];
    assert.ok(example, `sem exemplo de ${skill}`);
    const answer = (await readFile(path.join(root, 'copiloto/skills', skill, 'SKILL.md'), 'utf8')).split('## Resposta\n')[1]?.split('\n## ')[0];
    assert.ok(answer, `${skill} não diz como responder`);
    for (const [label] of answer.matchAll(/\*\*[^*]+\*\*/g)) assert.ok(example.includes(label), `${skill}: falta ${label} no exemplo`);
  }
});

test('o texto do ticket e o resumo.md mostrados no guia são os que o Runner escreve', () => {
  const events = [
    http('2026-12-16T17:01:40.105Z', 'GET 200 /carrinho · 64 ms'),
    { ...http('2026-12-16T17:02:11.310Z', 'POST 500 /carrinho/total · 182 ms'), detail: { host: 'api.loja.exemplo' } },
    { channel: 'console', severity: 'error', ts: '2026-12-16T17:02:11.334Z', message: 'Não foi possível recalcular o total' },
    { channel: 'activity', severity: 'info', ts: '2026-12-16T17:02:11.020Z', message: 'Tocar em Aumentar quantidade' },
    { channel: 'activity', severity: 'info', ts: '2026-12-16T17:01:50.000Z', message: 'Conferiu "Abrir o carrinho"' },
    { channel: 'activity', severity: 'warn', ts: '2026-12-16T17:02:14.000Z', message: 'Conferiu "Aumentar a quantidade"' },
  ];
  const checks = [
    { name: 'Abrir o carrinho', expected: 'Total: R$ 40,00', got: 'Igual ao esperado', proof: 'capturas/2026-12-16T17-01-50-117Z.png', ok: true, ms: 1240 },
    { name: 'Aumentar a quantidade', expected: 'Total: R$ 80,00', got: 'Passo 1: não apareceu "Total: R$ 80,00"; 1 chamada falhou', proof: 'capturas/2026-12-16T17-02-14-417Z.png', ok: false, ms: 5310 },
  ];
  const report = { title: 'LOJA-123: total do carrinho não atualiza', events, generatedAt: '2026-12-16T17:10:00.000Z',
    notes: 'O servidor recusa a quantidade enviada como texto.', checks: checksOf(checks, ['Pagar no Android']),
    facts: reportFacts({ state: 'APP_READY', platform: 'web', stage: 'Homologação (hml)', sourceMode: 'ref', ref: 'feature/carrinho', commitSha: '9b1c4de07a52f3b86e1d4c90aa7f2b3c5d6e8f01', createdAt: '2026-12-16T16:58:02.000Z' }, { project: 'loja-web' }) };
  const files = ['capturas/2026-12-16T17-01-50-117Z.png', 'capturas/2026-12-16T17-02-14-417Z.png', 'videos/2026-12-16T17-01-30-002Z.mp4', 'requisicoes/ (2 arquivos)', 'logs.md', 'resumo.md', 'ticket.md'];
  const written = sessionReport({ ...report, brief: true, files });
  const shown = /```md\n(# LOJA-123[\s\S]*?)```/.exec(guide)?.[1];
  assert.ok(shown, `sem o exemplo do resumo.md; o Runner escreve:\n${written}`);
  assert.equal(undated(shown), undated(written));
  const text = ticketText({ ...report, attach: splitFiles(files).attach });
  assert.ok(undated(guide).includes(undated(text)), `o texto do ticket no guia difere; o Runner escreve:\n${text}`);
  assert.ok(guide.includes(`2026-12-16-${SESSION.slice(0, 8)}`), 'a pasta tem a data e o começo do id da sessão');
});
