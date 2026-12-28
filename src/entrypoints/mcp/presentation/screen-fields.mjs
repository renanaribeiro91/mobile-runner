// @ts-check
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
  any: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', minProperties: 1, properties: alternative, additionalProperties: false }, description: 'Alternativas: responde na primeira que aparecer e diz qual; a primeira é a esperada (ex.: a tela seguinte e, depois, a mensagem de erro).' } }, additionalProperties: false };
