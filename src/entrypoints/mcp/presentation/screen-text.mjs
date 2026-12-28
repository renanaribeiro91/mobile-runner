// @ts-check
import { logLine } from './log-text.mjs';
import { STOPS } from './screen-text.constants.mjs';

// How the screen tools speak: what an action, a wait and a set of steps answer to the agent, and the fields they share.
const quoted = (/** @type {string[]} */ names) => names.map(name => `"${name}"`).join(', ');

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
  : `${done.motivo ?? 'TIMEOUT'}.${done.motivo === 'DIALOG_OPEN' ? ' Parei antes do tempo: um diálogo pede resposta e a tela parou nele.' : ''}${done.naoLido ? ` Não dá para dizer se o elemento sumiu, porque a tela do app não foi lida por inteiro (${done.naoLido}).` : ''}${headText(done)}${done.parecido ? ` O mais parecido: ${done.parecido}.` : ''}${done.mexendo?.length ? ` A tela não parou; está mexendo: ${done.mexendo.join(', ')}.` : ''} Última leitura:\n${done.resumo}`;

/** What a saved path has to say besides its steps: where it began, that it was kept, or that it no longer matches the app. @param {any} path */
function pathText(path) {
  if (!path) return [];
  if (path.salvo) return [`Caminho "${path.nome}" salvo: da próxima vez, use goTo.`];
  if (path.salvo === false) return [`Não salvei o caminho "${path.nome}". ${path.motivo}`];
  if (path.fora) return [`A tela de agora não faz parte do caminho "${path.nome}"${path.fora === true ? '' : `, que sai de "${path.fora}"`}. Volte até lá e repita.`];
  if (path.mudou) return [`O app mudou e o caminho "${path.nome}" não serve mais. Ache o lugar pela tela e mande os passos novos com saveAs "${path.nome}".`];
  return path.pulados ? [`Já estava no meio do caminho "${path.nome}": ${path.pulados === 1 ? 'pulei o primeiro passo' : `pulei os ${path.pulados} primeiros passos`}.`] : [];
}

/** What the app itself told of going wrong while the steps ran: no other call is needed to know it. @param {any} problems */
const problemsText = problems => problems?.errors.length || problems?.requests.length ? ['O app registrou durante os passos:', ...problems.requests.map((/** @type {any} */ event) => logLine(event)), ...problems.errors.map((/** @type {any} */ event) => logLine(event))] : [];
const checkText = (/** @type {any} */ check) => check ? [`Conferência "${check.name}": ${check.ok ? 'aprovada' : check.ok === false ? 'reprovada' : 'sem nada a conferir (nenhum passo tinha expect ou wait)'}, já no relatório${check.proof ? ' com o print' : ''}.`] : [];

/** @param {any} done @param {(code: string) => string | undefined} explain what an error code means, for a stop the set of steps has no words for */
export function flowText(done, explain) {
  if (done.caminho?.chegou) return `A tela "${done.titulo}" já está aberta: nada a fazer.`;
  const steps = done.passos.map((/** @type {any} */ step) => `${step.passo}. ${step.resumo ?? 'Não feito'}${step.resumo ? '.' : ''}${step.resumo ? `${changeText(step)}${expectText(step)}${headText(step)}` : ''}${noticeText(step)} (${(step.ms / 1000).toFixed(1).replace('.', ',')} s)`);
  const stop = done.parou && `Parou no passo ${done.parou.passo}: ${STOPS[done.parou.motivo] ?? explain(done.parou.motivo) ?? STOPS.STEP_FAILED} (${done.parou.motivo}).${done.parou.apareceu ? ` Apareceu: "${done.parou.apareceu}".` : ''}${done.parou.parecido ? ` O mais parecido: ${done.parou.parecido}.` : ''}${done.parou.options ? ` Opções: ${done.parou.options.map((/** @type {any} */ option) => `[${option.id}] ${option.name}`).join(', ')}.` : ''}${done.faltaram ? ` ${done.faltaram} ${done.faltaram === 1 ? 'passo não foi feito' : 'passos não foram feitos'}.` : ''}`;
  return [done.ok ? steps.length === 1 ? 'O passo deu certo.' : `Os ${steps.length} passos deram certo.` : stop, ...checkText(done.conferencia), ...pathText(done.caminho), ...steps, ...problemsText(done.problemas), 'Tela agora:', done.tela || 'Não consegui ler a tela agora: chame device_observe.'].join('\n');
}
