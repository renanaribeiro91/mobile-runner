import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { root } from '../../../support/core/helpers.mjs';

const copiloto = path.join(root, 'copiloto');
const normalizar = texto => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function gatilhos() {
  const mapa = {};
  for (const nome of await readdir(path.join(copiloto, 'skills'))) {
    const texto = await readFile(path.join(copiloto, 'skills', nome, 'SKILL.md'), 'utf8');
    const descricao = texto.match(/^description: "(.*)"$/m)[1];
    mapa[nome] = descricao.slice(descricao.lastIndexOf(': ') + 2).replace(/\.$/, '').split(',').map(item => normalizar(item.trim()));
  }
  return mapa;
}

const casa = (pedido, gatilho) => new RegExp(`(^|[^a-z])${gatilho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(pedido);

/** Longest trigger of each skill found in the request: the skill with the strictly longest wins. */
const escolher = (pedido, mapa) => {
  const pontos = Object.entries(mapa).map(([skill, lista]) => [skill, Math.max(0, ...lista.filter(item => casa(pedido, item)).map(item => item.length))]).sort((a, b) => b[1] - a[1]);
  return pontos[0][1] > 0 && pontos[0][1] > pontos[1][1] ? pontos[0][0] : pontos[0][1] === 0 ? null : 'ambiguo';
};

test('cada pedido dos casos de disparo casa só com a skill esperada', async () => {
  const mapa = await gatilhos();
  const casos = JSON.parse(await readFile(path.join(copiloto, 'evals', 'disparo.json'), 'utf8'));
  assert.ok(Object.keys(mapa).includes('operar'));
  assert.ok(casos.some(caso => caso.skill === null));
  for (const caso of casos) assert.equal(escolher(normalizar(caso.pedido), mapa), caso.skill, caso.pedido);
});

test('o agente e a tabela de pedidos citam toda skill do plugin', async () => {
  const agente = await readFile(path.join(copiloto, 'agents', 'runner-copiloto.md'), 'utf8');
  for (const nome of Object.keys(await gatilhos())) assert.ok(agente.includes(`runner-copiloto:${nome}`), nome);
});
