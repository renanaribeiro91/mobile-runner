import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutputBlocks } from '../../../../../../src/shared/process/execution/output/output-blocks.mjs';

function setup(options = {}) {
  let clock = 1000;
  const out = [];
  const blocks = createOutputBlocks({ emit: block => out.push(block), now: () => clock, ...options });
  return { blocks, out, advance: ms => { clock += ms; blocks.tick(); } };
}

test('linhas seguidas do mesmo fluxo viram um só evento, em ordem e sem perder nenhuma', () => {
  const { blocks, out, advance } = setup();
  for (const line of ['Mensagem geral', '  alfa', '  beta', 'fim']) blocks.push('stderr', line);
  advance(250);
  advance(1100);
  assert.deepEqual(out.map(({ ts, ...rest }) => rest), [{ lines: ['Mensagem geral', '  alfa', '  beta', 'fim'], severity: 'info', count: 1 }]);
});

test('a severidade do bloco é a mais alta que uma regra genérica deu a uma das linhas', () => {
  const { blocks, out } = setup();
  for (const line of ['linha comum', 'Warning: algo', 'outra linha']) blocks.push('stdout', line);
  blocks.push('stdout', 'Error: quebrou');
  blocks.flush();
  assert.equal(out.length, 1);
  assert.equal(out[0].severity, 'error');
  assert.equal(out[0].lines.length, 4);
});

test('mudar de fluxo ou passar da janela fecha o bloco', () => {
  const { blocks, out, advance } = setup();
  blocks.push('stdout', 'um');
  blocks.push('stderr', 'dois');
  advance(300);
  blocks.push('stderr', 'três');
  blocks.flush();
  assert.deepEqual(out.map(block => block.lines), [['um'], ['dois'], ['três']]);
});

test('blocos idênticos em sequência viram contagem, não evento novo', () => {
  const { blocks, out, advance } = setup();
  for (let round = 0; round < 3; round++) { blocks.push('stderr', 'mesma mensagem'); blocks.push('stderr', '  com detalhe'); advance(300); }
  blocks.push('stderr', 'outra');
  blocks.flush();
  assert.deepEqual(out.map(block => [block.lines, block.count]), [[['mesma mensagem', '  com detalhe'], 3], [['outra'], 1]]);
});

test('segredos conhecidos saem redigidos e blocos grandes são divididos, não descartados', () => {
  const { blocks, out } = setup({ secretValues: ['SEGREDO_X'] });
  blocks.push('stdout', 'token SEGREDO_X aqui');
  for (let i = 0; i < 305; i++) blocks.push('stdout', `linha ${i}`);
  blocks.flush();
  assert.equal(out[0].lines[0], 'token [redigido] aqui');
  assert.equal(out.reduce((sum, block) => sum + block.lines.length, 0), 306);
});

test('o fallback classifica as linhas que nenhuma regra reconhece', () => {
  const { blocks, out } = setup();
  blocks.push('stderr', 'corpo da causa', 'error');
  blocks.flush();
  assert.equal(out[0].severity, 'error');
});

test('o bloco leva a hora em que a primeira linha chegou, não a hora em que foi liberado, e o repetido mantém a hora do primeiro', () => {
  let clock = Date.parse('2026-12-03T10:00:00.000Z');
  const out = [];
  const blocks = createOutputBlocks({ emit: block => out.push(block), now: () => clock });
  blocks.push('stdout', 'primeira');
  clock += 300; blocks.tick();
  blocks.push('stdout', 'primeira');
  clock += 300; blocks.tick();
  clock += 5000; blocks.tick();
  assert.equal(out.length, 1);
  assert.equal(out[0].count, 2);
  assert.equal(out[0].ts, '2026-12-03T10:00:00.000Z');
});

test('blocos saem na ordem em que abriram, cada um com a própria hora', () => {
  let clock = Date.parse('2026-12-03T10:00:00.000Z');
  const out = [];
  const blocks = createOutputBlocks({ emit: block => out.push(block), now: () => clock });
  blocks.push('stdout', 'um'); clock += 400; blocks.push('stdout', 'dois'); clock += 400; blocks.push('stderr', 'três'); blocks.flush();
  assert.deepEqual(out.map(block => [block.lines[0], block.ts]), [['um', '2026-12-03T10:00:00.000Z'], ['dois', '2026-12-03T10:00:00.400Z'], ['três', '2026-12-03T10:00:00.800Z']]);
});

test('segredo entregue com várias linhas sai redigido mesmo quando as linhas chegam separadas, em blocos diferentes', () => {
  const out = [];
  const blocks = createOutputBlocks({ emit: block => out.push(block), secretValues: ['PRIMEIRA_LINHA_SEGREDO\nSEGUNDA_LINHA_SEGREDO'] });
  blocks.push('stdout', 'antes'); blocks.push('stdout', 'PRIMEIRA_LINHA_SEGREDO'); blocks.push('stdout', 'SEGUNDA_LINHA_SEGREDO'); blocks.push('stdout', 'depois');
  blocks.flush();
  const text = out.flatMap(block => block.lines).join('\n');
  assert.doesNotMatch(text, /LINHA_SEGREDO/);
  assert.match(text, /antes[\s\S]*\[redigido\][\s\S]*depois/);
});

test('o bloco aberto sai sozinho, sem ninguém chamar tick', async () => {
  const out = [];
  const blocks = createOutputBlocks({ emit: block => out.push(block), windowMs: 30, holdMs: 30 });
  blocks.push('stdout', 'uma linha');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].lines, ['uma linha']);
});
