// @ts-check
/** @type {[RegExp, string][]} */
export const PLATFORMS = [[/\b(android|emulador android)\b/, 'android'], [/\b(iphone|ipad|ios|simulador|simulator)\b/, 'ios'], [/\b(web|navegador|browser|chrome|safari|firefox|site)\b/, 'web']];
export const ENVIRONMENT_WORDS = /\b(prod|producao|production|hml|homolog|homologacao|dev|desenvolvimento|development|staging|stage|qa|uat)\b/;
export const FILLER = new Set(['roda', 'rode', 'rodar', 'abre', 'abrir', 'sobe', 'subir', 'inicia', 'iniciar', 'executa', 'testa', 'testar', 'quero', 'preciso', 'por', 'favor', 'pra', 'para', 'o', 'a', 'os', 'as', 'um', 'uma', 'app', 'aplicativo', 'projeto', 'no', 'na', 'nos', 'nas', 'em', 'do', 'da', 'de', 'meu', 'minha', 'live', 'reload', 'liveload', 'local', 'pasta', 'codigo', 'fisico', 'physical', 'emulador', 'emulator', 'simulador', 'simulator', 'e', 'ai']);
export const NOT_A_REF = new Set([...FILLER, 'atual', 'essa', 'esta', 'este', 'esse', 'corrente', 'current', 'variante', 'variant', 'ambiente', 'com', 'ligado', 'ligada', 'junto', 'usando', 'ate', 'branch', 'tem', 'ha', 'existe', 'existem', 'que', 'qual', 'quais', 'foi', 'e', 'ou', 'is', 'are', 'of', 'in', 'on', 'from']);
export const CURRENT_WORDS = /\b(essa|esta|esse|este|atual|corrente|current|checkout)\b/;
export const NOT_BRANCH = new Set(['branco', 'branca', 'brancos', 'brancas', 'banco', 'bancos', 'brinca', 'brincar', 'blanch']);
export const LINK_CUE = /\b(ligad[oa]s?(?: (?:a|ao|com|na|no))?|junto com|usando|com)\b/;
