// @ts-check
export const START = /\b(roda|rode|rodar|sobe|subir|inicia|iniciar|executa|executar|testa|testar|run|start|launch|open|abre|abrir)\b/;
/** "meu android não aparece", "não reconhece o celular", "como pareio o telefone": the list says what each phone lacks. */
export const PHONE = '(?:celular|telefone|iphone|android)';
export const LOST = '(?:nao|n) (?:ta |esta )?(?:aparece|aparecendo|acha|achando|encontra|encontrando|conecta|conectando|reconhece|reconhecendo)';
export const PHONE_MISSING = new RegExp(`\\b${PHONE}\\b.*\\b${LOST}\\b|\\b${LOST}\\b.*\\b${PHONE}\\b|\\b(?:parear|pareia|pareio|pareamento|preparar|preparo)\\b.*\\b${PHONE}\\b`);
export const VIRTUAL = /\b(emulador|simulador|aparelho virtual|emulator|simulator|avd)\b/;
export const MAKE = /\b(apaga|apagar|exclui|excluir|remove|remover|delete|deleta|tira|tirar)\b/;
export const SESSION_WORD = /\b(sessao|sessoes|session|sessions)\b/;
export const CLEAN = /\b(limpa|limpar|libera|liberar|faxina|clean|free|prune)\b/;
export const CLEANUP_WORDS = /** @type {Record<string, RegExp>} */ ({ dependencies: /dependenc|pacotes|npm|\bgit\b/, node: /\bnode\b/, android: /android|\bsdk\b|\bjava\b|\bjdk\b/, iphone: /iphone|\bios\b|cocoapods/, records: /registros|gravac|evidenc|\blogs?\b/, copies: /copias?|live ?reload/, old: /antig|velh|\bold\b|obsolet|compilad/ });
/** What a phrase about switching a linked project says besides which project: the rest names it. */
export const LINK_FILLER = new Set(['usa', 'usar', 'use', 'volta', 'voltar', 'troca', 'trocar', 'muda', 'mudar', 'switch', 'o', 'a', 'os', 'as', 'do', 'da', 'de', 'no', 'na', 'para', 'pra', 'meu', 'minha', 'codigo', 'local', 'publicado', 'publicada', 'published', 'pasta', 'endereco', 'projeto', 'sessao', 'e', 'ai']);
export const CLAUSE = /\b(?:em|no|na|on|in)\s+(?:o |a |the )?(?:(?:campo|bot[aã]o|link|field|button)\s+)?([\p{L}\p{N}][\p{L}\p{N} ]{0,40})$/u;
export const TYPE_VERB = /\b(?:digita|digite|escreve|escreva|type|input)\b\s*(.*)$/iu;
export const ARTICLE = /^(?:o|a|os|as|um|uma|the)$/i;
/** "vai para Meus favoritos": a place of the app, reached by its saved path. */
export const GO_TO = /^(?:(?:agora|por favor|please)\s+)?(?:vai|va|ir|navega|navegue|go)\s+(?:para|pra|ate|to)\b(?!.*https?:)/;
export const PLACE = /\b(?:para|pra|at[eé]|to)\s+(?:(?:a|o|as|os|the)\s+)?(?:tela\s+(?:de\s+|do\s+|da\s+)?)?(.{2,60}?)[.!]?$/iu;
export const WAITS = /\b(?:espera|esperar|aguarda|aguardar|wait)\b/;
export const ACTS = /\b(?:toca|tocar|toque|clica|clicar|aperta|apertar|tap|click|press|digita|digite|digitar|escreve|escreva|type|rola|role|rolar|scroll|desliza|deslizar|swipe|segura|long ?press|navega|navigate|volta|voltar|back)\b/;
export const STEP_BREAK = /\s*(?:[,;]\s*(?:e\s+|and\s+)?(?:depois\s+|then\s+)?|\s(?:e\s+|and\s+)?(?:depois|then)\s+|\s(?:e|and)\s+(?=(?:toca|toque|clica|aperta|digita|digite|escreve|escreva|rola|role|desliza|segura|volta|espera|aguarda|tap|click|press|type|scroll|swipe|wait)\b))/iu;
/** Words a person says that make a phrase about a registered project, so "para a loja" and "abre o app da loja" are read as asking for that project. */
export const PROJECT_TAG = ' §projeto';
/** The phrases a person may use, to say what is understood when nothing is. */
export const EXAMPLES = ['roda a loja no android', 'mostra os erros de rede', 'toca em "Entrar"', 'deixa sem internet', 'para a sessão da loja', 'quanto espaço o runner ocupa', 'limpa o espaço dos apps antigos',
  'apaga a sessão parada', 'a porta 4200 está ocupada, libera', 'cadastra o projeto da pasta ~/projetos/loja', 'atualiza o runner'];
