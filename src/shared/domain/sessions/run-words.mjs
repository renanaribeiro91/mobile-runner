// @ts-check
import { distance, fold, words } from '../values/resolution.mjs';

/**
 * A request to run an app in the person's words ("sobe a loja com pagamentos ligado na branch feature/x no iphone físico") as the arguments of session_run.
 * The project terms are phrases to resolve against the registered projects; nothing here knows a project.
 */

/** @type {[RegExp, string][]} */
const PLATFORMS = [[/\b(android|emulador android)\b/, 'android'], [/\b(iphone|ipad|ios|simulador|simulator)\b/, 'ios'], [/\b(web|navegador|browser|chrome|safari|firefox|site)\b/, 'web']];
const ENVIRONMENT_WORDS = /\b(prod|producao|production|hml|homolog|homologacao|dev|desenvolvimento|development|staging|stage|qa|uat)\b/;
const FILLER = new Set(['roda', 'rode', 'rodar', 'abre', 'abrir', 'sobe', 'subir', 'inicia', 'iniciar', 'executa', 'testa', 'testar', 'quero', 'preciso', 'por', 'favor', 'pra', 'para', 'o', 'a', 'os', 'as', 'um', 'uma', 'app', 'aplicativo', 'projeto', 'no', 'na', 'nos', 'nas', 'em', 'do', 'da', 'de', 'meu', 'minha', 'live', 'reload', 'liveload', 'local', 'pasta', 'codigo', 'fisico', 'physical', 'emulador', 'emulator', 'simulador', 'simulator', 'e', 'ai']);
const NOT_A_REF = new Set([...FILLER, 'atual', 'essa', 'esta', 'este', 'esse', 'corrente', 'current', 'variante', 'variant', 'ambiente', 'com', 'ligado', 'ligada', 'junto', 'usando', 'ate', 'branch', 'tem', 'ha', 'existe', 'existem', 'que', 'qual', 'quais', 'foi', 'e', 'ou', 'is', 'are', 'of', 'in', 'on', 'from']);
const CURRENT_WORDS = /\b(essa|esta|esse|este|atual|corrente|current|checkout)\b/;
const NOT_BRANCH = new Set(['branco', 'branca', 'brancos', 'brancas', 'banco', 'bancos', 'brinca', 'brincar', 'blanch']);
const isBranchWord = (/** @type {string} */ word) => word === 'ramo' || word === 'branches' || word === 'branchs' || (word.length >= 5 && !NOT_BRANCH.has(word) && distance(word, 'branch') <= 1);
const LINK_CUE = /\b(ligad[oa]s?(?: (?:a|ao|com|na|no))?|junto com|usando|com)\b/;

/**
 * @param {string} text
 * @returns {{ mode?: 'branch' | 'install', current?: boolean, project?: string, linkTo: { project: string, ref?: string }[], platform?: string, environment?: string, device?: string, ref?: string, linkCue: boolean, rest: string[] }}
 */
export function interpretRun(text) {
  /** @type {ReturnType<typeof interpretRun>} */
  const heard = { linkTo: [], linkCue: false, rest: [] };
  const tokens0 = text.split(/\s+/);
  const at = tokens0.findIndex(token => isBranchWord(fold(token)));
  const after = at >= 0 ? tokens0[at + 1]?.replace(/^[^\p{L}\p{N}_./-]+|[^\p{L}\p{N}_./-]+$/gu, '') : undefined;
  // "branches" asks which ones there are; only one of them is a branch to run.
  const plural = at >= 0 && /^(?:branches|branchs|ramos)$/.test(fold(tokens0[at]));
  const named = after && (!plural || /[/\d]/.test(after)) && !NOT_A_REF.has(fold(after)) && !PLATFORMS.some(([pattern]) => pattern.test(fold(after))) && !ENVIRONMENT_WORDS.test(fold(after)) ? after : undefined;
  const tagged = text.match(/\btag\s+([\w./-]+)/i)?.[1];
  const slashed = text.match(/\b(?:na|no)\s+([\w.-]+\/[\w./-]+)/i);
  const refText = named ?? tagged ?? slashed?.[1];
  if (refText) heard.ref = refText;
  const said0 = words(text).join(' ');
  const mode = refText || at >= 0 ? 'branch' : /\binstal/.test(said0) ? 'install' : undefined;
  if (mode) heard.mode = mode;
  if (at >= 0 && !refText && CURRENT_WORDS.test(said0)) heard.current = true;
  const stripped = [at >= 0 ? tokens0[at] : '', named ?? '', slashed?.[0] ?? '', tagged ? `tag ${tagged}` : ''].filter(Boolean).reduce((rest, piece) => rest.replace(piece, ' '), text);
  const said = words(stripped).join(' ').replace(/\bao\b/g, 'a o');
  for (const [pattern, platform] of PLATFORMS) if (pattern.test(said)) { heard.platform = platform; break; }
  const device = said.match(/\b(fisico|physical)\b/)?.[1] ? 'físico' : said.match(/\b(emulador|emulator)\b/) ? 'emulador' : said.match(/\b(simulador|simulator)\b/) ? 'simulador' : undefined;
  if (device) heard.device = device;
  const environment = said.match(ENVIRONMENT_WORDS)?.[1];
  if (environment) heard.environment = environment;
  const tokens = said.split(' ').filter(word => word && !FILLER.has(word) && !PLATFORMS.some(([pattern]) => pattern.test(word)) && !(environment && word === environment) && !/^ligad[oa]s?$/.test(word));
  const cue = LINK_CUE.exec(said) && /\bligad|junto com|usando|\bcom\b.*\blocal\b/.test(said);
  const phrase = tokens.join(' ');
  if (cue) {
    const parts = said.split(/\b(?:junto com|usando|ligad[oa]s? (?:a o|a|com|na|no)|com)\b/);
    const clean = (/** @type {string} */ part) => part.split(' ').filter(word => word && !FILLER.has(word) && !PLATFORMS.some(([pattern]) => pattern.test(word)) && word !== environment && !/^ligad[oa]s?$/.test(word)).join(' ');
    const main = clean(parts[0] ?? '');
    const linked = parts.slice(1).flatMap(part => part.split(/ e /).map(clean)).filter(Boolean);
    if (main && linked.length) { heard.project = main; heard.linkTo = linked.map(project => ({ project })); heard.linkCue = true; heard.rest = [...main.split(' ')]; return heard; }
  }
  if (phrase) heard.project = phrase;
  heard.rest = tokens;
  return heard;
}

/** Which of the words said name a variant of the project. @param {string[]} tokens @param {{ id: string, name?: string }[]} variants */
export const variantsIn = (tokens, variants) => variants.filter(variant => tokens.some(token => fold(token) === fold(variant.id) || fold(token) === fold(variant.name)));
