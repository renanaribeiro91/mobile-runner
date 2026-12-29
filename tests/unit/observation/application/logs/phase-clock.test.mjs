import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhaseClock } from '../../../../../src/contexts/observation/application/logs/phase-clock.mjs';

test('o passo termina quando o trabalho dele termina: a espera depois dele não entra na conta', () => {
  const clock = createPhaseClock();
  assert.equal(clock.start('PHASE_INSTALL', 'Instalando e abrindo br.app em iPhone.', 0), null);
  assert.equal(clock.stop(21_000), 'Instalando e abrindo br.app em iPhone levou 21 s.');
  assert.equal(clock.start('PHASE_FIRST_REQUEST', 'Aguardando o app abrir a primeira tela (até 1 minuto).', 21_000), null);
  assert.equal(clock.start('PHASE_APP_OBSERVE', 'Observando o app.', 8 * 3600_000), null);
  assert.equal(clock.stop(60_000), 'Aguardando o app abrir a primeira tela levou 39 s.');
  assert.equal(clock.stop(8 * 3600_000), null);
});

test('mensagens de observação não abrem nem fecham passos', () => {
  const clock = createPhaseClock();
  clock.start('PHASE_BUILD', 'Compilando android.', 0);
  assert.equal(clock.start('PHASE_APP_OBSERVE', 'O app abriu.', 1_000), null);
  assert.equal(clock.start('DEVICE_LOCKED', 'bloqueado', 2_000), null);
  assert.equal(clock.start('PHASE_DEVICE', 'Conectando ao iPhone.', 5_500), 'Compilando android levou 5.5 s.');
  assert.equal(clock.stop(5_500), 'Conectando ao iPhone levou 0.0 s.');
  assert.equal(clock.stop(9_000), null);
});

test('projetos ligados sobem juntos: o passo é um só e as linhas de cada projeto não fecham passo nem ganham tempo falso', () => {
  const clock = createPhaseClock();
  clock.start('PHASE_LINKED_START', 'Iniciando os projetos ligados: lib-a, lib-b.', 0);
  assert.equal(clock.start('PHASE_LINKED_PROVIDER', 'lib-a: iniciando…', 0), null);
  assert.equal(clock.start('PHASE_LINKED_PROVIDER', 'lib-b: iniciando…', 10), null);
  assert.equal(clock.start('PHASE_LINKED_PROVIDER', 'lib-b: pronto em 0:56.', 56_000), null);
  assert.equal(clock.start('PHASE_SERVER', 'Executando o servidor.', 116_000), 'Iniciando os projetos ligados: lib-a, lib-b levou 116 s.');
});

test('o nome do passo sai inteiro, mesmo com uma versão de nome comprido', () => {
  const clock = createPhaseClock(), step = `Copiando o código da versão feat/${'x'.repeat(60)} para esta sessão`;
  clock.start('PHASE_STAGE_SOURCE', `${step} (a sua pasta não muda).`, 0);
  assert.equal(clock.stop(1_000), `${step} levou 1.0 s.`);
});
