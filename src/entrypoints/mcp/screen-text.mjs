// @ts-check
// How the screen tools speak: what an action, a wait and a set of steps answer to the agent, and the fields they share.
const quoted = (/** @type {string[]} */ names) => names.map(name => `"${name}"`).join(', ');
const text = (/** @type {string} */ description) => ({ type: 'string', description });

export const elementRef = text('Referência do elemento (ex.: e12), de device_observe.');
export const screenPoint = { type: 'object', required: ['x', 'y'], properties: { x: { type: 'integer', minimum: 0 }, y: { type: 'integer', minimum: 0 } }, additionalProperties: false, description: 'Ponto da tela em pixels da captura.' };
export const actionFields = {
  action: { enum: ['tap', 'long_press', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press', 'navigate'] }, ref: elementRef, at: screenPoint,
  obs: { type: 'integer', minimum: 0, description: 'Número da observação em que o ref foi lido (opcional: um ref antigo é reencontrado na tela atual).' }, text: text('Texto a digitar.'),
  direction: { enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number', minimum: 0, maximum: 1, description: 'Fração da tela (padrão 0.5).' },
  to: { anyOf: [{ type: 'string', description: 'ref de destino.' }, screenPoint] }, key: { enum: ['home', 'back', 'apps', 'enter', 'delete', 'tab', 'escape', 'forward', 'reload'] }, url: text('Endereço http ou https.'),
  durationMs: { type: 'integer', minimum: 50, maximum: 5000 }, until: { type: 'object', required: ['text'], properties: { text: text('Texto a achar.'), gone: { type: 'boolean', description: 'Rola até o texto sumir.' } }, additionalProperties: false },
  maxScrolls: { type: 'integer', minimum: 1, maximum: 30 },
  target: text('Texto do elemento, no lugar de ref: o Runner lê a tela e acha o elemento pelo nome. Se mais de um combinar, pergunta qual.'),
  near: text('Com target: de vários iguais, o mais perto do elemento com este nome (ex.: target "Editar", near "Trabalho").'),
  inside: text('Com target: procura só dentro do elemento com este nome.'),
  expect: text('Texto que deve aparecer depois da ação: a resposta já diz se apareceu, sem device_wait.'),
  timeoutMs: { type: 'integer', minimum: 1, maximum: 60000, description: 'Quanto esperar pelo expect (padrão 8000).' },
};
const alternative = { text: text('Texto contido no nome ou valor.'), role: text('Papel exato.'), name: text('Texto contido no nome.') };
export const waitFields = { type: 'object', minProperties: 1, properties: { ...alternative, ref: elementRef, gone: { type: 'boolean', description: 'Espera o elemento sumir.' }, idle: { type: 'boolean' }, url: text('Trecho do endereço da página.'),
  any: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', minProperties: 1, properties: alternative, additionalProperties: false }, description: 'Alternativas: responde na primeira que aparecer e diz qual (ex.: a tela seguinte ou a mensagem de erro).' } }, additionalProperties: false };

const headText = (/** @type {any} */ facts) => `${facts.titulo ? ` Título: "${facts.titulo}".` : ''}${facts.dialogo ? ` Diálogo aberto: "${facts.dialogo}".` : ''}`;
const changeText = (/** @type {any} */ done) => done.confirmado === false ? ' Não consegui confirmar que a tela respondeu: a leitura da tela falhou ou veio incompleta. Leia a tela com device_observe antes de seguir.'
  : done.mudou === undefined ? '' : !done.mudou ? ' A tela não mudou.' : ` A tela mudou.${done.entrou ? ` Entrou: ${quoted(done.entrou)}.` : ''}${done.saiu ? ` Saiu: ${quoted(done.saiu)}.` : ''}`;
const expectText = (/** @type {any} */ done) => done.esperado === undefined ? '' : done.esperado ? ' O esperado apareceu.' : ` O esperado não apareceu.${done.parecido ? ` O mais parecido: ${done.parecido}.` : ''}`;

const noticeText = (/** @type {any} */ done) => done.avisos ? ` Fechei o aviso conhecido ${quoted(done.avisos)}.` : '';

/** @param {any} done */
export const actText = done => `${done.resumo}.${done.noPonto ? ` No ponto havia ${done.noPonto}.` : ''}${changeText(done)}${expectText(done)}${headText(done)}${noticeText(done)}${done.motivo ? ` Motivo: ${done.motivo}.` : ''} obs ${done.obs}${done.tela ? `\nTela agora:\n${done.tela}` : ''}`;

/** @param {any} done */
export const waitText = done => `${waited(done)}${noticeText(done)}`;

const waited = (/** @type {any} */ done) => done.ok ? `Pronto.${done.achado ? ` Achado: ${done.achado}.` : ''}${done.qual ? ` Apareceu a alternativa "${done.qual}".` : ''}${headText(done)}`
  : `TIMEOUT.${done.naoLido ? ` Não dá para dizer se o elemento sumiu, porque a tela do app não foi lida por inteiro (${done.naoLido}).` : ''}${headText(done)}${done.parecido ? ` O mais parecido: ${done.parecido}.` : ''}${done.mexendo?.length ? ` A tela não parou; está mexendo: ${done.mexendo.join(', ')}.` : ''} Última leitura:\n${done.resumo}`;

const STOPS = /** @type {Record<string, string>} */ ({ NOT_FOUND: 'o elemento não está na tela', AMBIGUOUS: 'mais de um elemento combina: use near, inside ou ref', EXPECT_NOT_MET: 'o texto esperado não apareceu', TIMEOUT: 'o tempo da espera acabou', FLOW_TIME_OVER: 'o tempo do lote acabou: mande os passos que faltaram em outra chamada', STEP_FAILED: 'o passo não funcionou' });

/** What a saved path has to say besides its steps: where it began, that it was kept, or that it no longer matches the app. @param {any} path */
function pathText(path) {
  if (!path) return [];
  if (path.salvo) return [`Caminho "${path.nome}" salvo: da próxima vez, use goTo.`];
  if (path.salvo === false) return [`Não salvei o caminho "${path.nome}". ${path.motivo}`];
  if (path.fora) return [`A tela de agora não faz parte do caminho "${path.nome}"${path.fora === true ? '' : `, que sai de "${path.fora}"`}. Volte até lá e repita.`];
  if (path.mudou) return [`O app mudou e o caminho "${path.nome}" não serve mais. Ache o lugar pela tela e mande os passos novos com saveAs "${path.nome}".`];
  return path.pulados ? [`Já estava no meio do caminho "${path.nome}": ${path.pulados === 1 ? 'pulei o primeiro passo' : `pulei os ${path.pulados} primeiros passos`}.`] : [];
}

/** @param {any} done @param {(code: string) => string | undefined} explain what an error code means, for a stop the set of steps has no words for */
export function flowText(done, explain) {
  if (done.caminho?.chegou) return `A tela "${done.titulo}" já está aberta: nada a fazer.`;
  const steps = done.passos.map((/** @type {any} */ step) => `${step.passo}. ${step.resumo ?? 'Não feito'}${step.resumo ? '.' : ''}${step.resumo ? `${changeText(step)}${expectText(step)}${headText(step)}` : ''}${noticeText(step)} (${(step.ms / 1000).toFixed(1).replace('.', ',')} s)`);
  const stop = done.parou && `Parou no passo ${done.parou.passo}: ${STOPS[done.parou.motivo] ?? explain(done.parou.motivo) ?? STOPS.STEP_FAILED} (${done.parou.motivo}).${done.parou.parecido ? ` O mais parecido: ${done.parou.parecido}.` : ''}${done.parou.options ? ` Opções: ${done.parou.options.map((/** @type {any} */ option) => `[${option.id}] ${option.name}`).join(', ')}.` : ''}${done.faltaram ? ` ${done.faltaram} ${done.faltaram === 1 ? 'passo não foi feito' : 'passos não foram feitos'}.` : ''}`;
  return [done.ok ? steps.length === 1 ? 'O passo deu certo.' : `Os ${steps.length} passos deram certo.` : stop, ...pathText(done.caminho), ...steps, 'Tela agora:', done.tela || 'Não consegui ler a tela agora: chame device_observe.'].join('\n');
}
