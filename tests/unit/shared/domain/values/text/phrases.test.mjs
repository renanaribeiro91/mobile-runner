import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretEnvironment } from '../../../../../../src/shared/domain/values/text/environment-phrases.mjs';
import { interpretLogs } from '../../../../../../src/shared/domain/values/text/log-phrases.mjs';
import { interpretStorage, interpretSources } from '../../../../../../src/shared/domain/values/text/inspector-phrases.mjs';
import { words } from '../../../../../../src/shared/domain/values/text/phrases.mjs';

const steps = text => interpretEnvironment(text).steps?.map(step => `${step.kind}.${step.op}${step.params ? ` ${JSON.stringify(step.params)}` : ''}`);

test('o aparelho entende o pedido em português e em inglês, com e sem acento', () => {
  assert.deepEqual(steps('deixa sem internet'), ['network.offline {"enabled":true}']);
  assert.deepEqual(steps('Go offline'), ['network.offline {"enabled":true}']);
  assert.deepEqual(steps('volta a rede'), ['network.reset']);
  assert.deepEqual(steps('internet lenta'), ['network.throttle {"profile":"umts"}']);
  assert.deepEqual(steps('slow network 2g'), ['network.throttle {"profile":"edge"}']);
  assert.deepEqual(steps('fonte grande'), ['environment.font_scale {"scale":1.5}']);
  assert.deepEqual(steps('mande uma notificação: promoção chegou'), ['system.notification {"text":"promoção chegou"}']);
  assert.deepEqual(steps('biometria recusada'), ['system.biometric {"action":"remove"}']);
  assert.deepEqual(steps('abre o link https://exemplo.com/oferta?x=1'), ['app.open_url {"url":"https://exemplo.com/oferta?x=1"}']);
  assert.deepEqual(steps('estou em São Paulo'), ['location.set {"latitude":-23.5505,"longitude":-46.6333}']);
  assert.deepEqual(steps('tira a localização'), ['location.clear']);
  assert.deepEqual(steps('dá permissão de câmera'), ['permissions.grant {"permission":"camera"}']);
  assert.deepEqual(steps('limpa os dados do app'), ['app.clear_data']);
  assert.deepEqual(steps('reinicia o app'), ['app.terminate', 'app.launch']);
});

test('pedido ambíguo ou desconhecido devolve as opções reais, nunca falha muda', () => {
  for (const said of ['faz alguma coisa', '', 'claro, mostra os logs', 'deixa mais claro']) {
    const heard = interpretEnvironment(said);
    assert(!heard.steps && heard.options.includes('deixa sem internet'), said);
  }
});

test('vários pedidos de uma vez viram vários passos', () => {
  assert.deepEqual(steps('fonte grande e sem internet'), ['network.offline {"enabled":true}', 'environment.font_scale {"scale":1.5}']);
});

test('o armazenamento entende "o que tem no banco", "mostra o localStorage" e pede para escolher quando é vago', () => {
  assert.deepEqual(interpretStorage('o que tem no banco'), { kind: 'sqlite', action: 'databases' });
  assert.deepEqual(interpretStorage('mostra o localStorage'), { kind: 'local' });
  assert.deepEqual(interpretStorage('os cookies'), { kind: 'cookies' });
  assert.deepEqual(interpretStorage('what is in the IndexedDB'), { kind: 'indexeddb', action: 'databases' });
  assert(interpretStorage('mostra o armazenamento').options.length >= 4);
});

test('os logs entendem "o que deu erro", "as chamadas que falharam" e o log nativo', () => {
  assert.deepEqual(interpretLogs('o que deu erro').filters, { severity: 'error' });
  assert.deepEqual(interpretLogs('as chamadas que falharam').filters, { channel: ['http'], statusMin: 400 });
  assert.deepEqual(interpretLogs('show failed requests').filters, { channel: ['http'], statusMin: 400 });
  assert.deepEqual(interpretLogs('os avisos').filters, { severity: 'warn' });
  assert.deepEqual(interpretLogs('o log nativo do aparelho').filters, { channel: ['android', 'ios'] });
  assert(interpretLogs('blablabla').options.includes('o que deu erro'));
});

test('words tira acento, caixa e pontuação', () => assert.equal(words('  Notificação,  TESTE!! '), 'notificacao, teste'));

test('as Fontes entendem breakpoint, pausa, continua e "roda isso no app", em português e em inglês', () => {
  assert.deepEqual(interpretSources('põe um breakpoint na linha 40 do app.js').request, { action: 'breakpoint_set', url: 'app.js', line: 40 });
  assert.deepEqual(interpretSources('set a breakpoint at line 12 in main.ts').request, { action: 'breakpoint_set', url: 'main.ts', line: 12 });
  assert.deepEqual(interpretSources('tira o breakpoint da linha 40 do app.js').request, { action: 'breakpoint_remove', url: 'app.js', line: 40 });
  assert.deepEqual(interpretSources('continua').request, { action: 'resume' });
  assert.deepEqual(interpretSources('próximo passo').request, { action: 'step_over' });
  assert.deepEqual(interpretSources('pausa').request, { action: 'pause' });
  assert.deepEqual(interpretSources('roda isso no app: document.title').request, { action: 'evaluate', expression: 'document.title' });
  assert.deepEqual(interpretSources('lista os scripts').request, { action: 'scripts' });
  assert.deepEqual(interpretSources('mostra o código do app.js').request, { action: 'source', url: 'app.js' });
  assert(interpretSources('breakpoint').options.includes('continua'));
});

test('os exemplos oferecidos não citam o que o aparelho não faz mais (tema do sistema e idioma)', async () => {
  const { ENVIRONMENT_EXAMPLES } = await import('../../../../../../src/shared/domain/values/text/phrases.constants.mjs');
  assert.deepEqual(ENVIRONMENT_EXAMPLES.filter(text => /escuro|claro|idioma|tema/i.test(text)), []);
});
