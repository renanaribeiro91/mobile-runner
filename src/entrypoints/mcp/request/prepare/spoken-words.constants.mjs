// @ts-check
export const FIELD_WORDS = {
  project: ['projeto', 'proj', 'app', 'aplicativo', 'repo', 'repositorio', 'repositoryid', 'projectid'], platform: ['plataforma', 'plat', 'os', 'so', 'sistema'], environment: ['ambiente', 'env', 'stage', 'estagio'],
  session: ['sessao', 'id', 'sessionid', 'sessaoid', 'idsessao'], device: ['aparelho', 'dispositivo', 'celular', 'deviceid'], ref: ['branch', 'tag', 'sha', 'commit', 'ramo', 'versao'], variant: ['variante', 'marca', 'flavor', 'brand'],
  linkTo: ['ligado', 'ligados', 'links', 'link', 'linked', 'linkedprojects', 'ligacoes', 'projetosligados'], say: ['text', 'pedido', 'prompt', 'request', 'query', 'message', 'frase', 'mensagem', 'texto', 'instrucao', 'comando'],
  items: ['itens', 'categorias', 'o_que'], port: ['porta'], target: ['alvo', 'elemento'], sessions: ['sessoes', 'sessionids', 'ids'], stopped: ['paradas', 'parada'], action: ['acao'], waitSeconds: ['wait', 'espera', 'esperar', 'timeout', 'segundos', 'waitsec', 'timeoutseconds'], source: ['fonte', 'origem'], file: ['arquivo', 'caminho', 'path'], operation: ['operacao', 'instalacao'], planDigest: ['plan', 'digest', 'plandigest'],
};
export const ENUM_WORDS = {
  web: ['navegador', 'browser', 'chrome', 'safari', 'firefox', 'site', 'pagina'], android: ['emuladorandroid', 'androidemulator', 'celularandroid'], ios: ['iphone', 'ipad', 'simulador', 'simulator', 'apple', 'iosdevice', 'iphonefisico'],
  local: ['codigo', 'pasta', 'meucodigo', 'proprio'], published: ['publicado', 'publica', 'endereco', 'producao'], tap: ['click', 'clique', 'clicar', 'toque', 'tocar', 'press'], type: ['digitar', 'digite', 'escrever', 'escreva', 'input'], scroll: ['rolar', 'role', 'descer', 'subir'],
  swipe: ['deslizar', 'arrastar'], long_press: ['longpress', 'segurar', 'toquelongo'], clear: ['limpar', 'apagar'], navigate: ['abrir', 'ir', 'goto', 'open'], text: ['texto'], json: ['objeto'],
  http: ['network', 'rede', 'requisicoes', 'requests', 'fetch', 'xhr'], console: ['log', 'logs', 'browser'], build: ['compilacao', 'compilar'], activity: ['agente', 'atividade'], runner: ['sessao'],
};
/** The tools that read `say` themselves; every other tool takes what its fields lack from the words in `hear`. */
export const NATIVE_SAY = new Set(['runner_ask', 'session_run', 'session_logs', 'inspector_storage', 'inspector_sources', 'device_environment']);
/** Tools whose `device` is what they act on: its name is in the phrase, and "emulador" says only what kind it is. */
export const SUBJECT_DEVICE = new Set(['devices_boot', 'devices_delete', 'device_view', 'app_install']);
export const YES = new Set(['true', 'sim', 's', 'yes', 'y', '1', 'verdadeiro', 'ligado']);
export const NO = new Set(['false', 'nao', 'n', 'no', '0', 'falso', 'desligado']);

/** Quantities that a number out of range only makes bigger or smaller than the tool takes: they are brought into range. Every other number (a port, a line, a status, a number of an action) names one thing, and out of range it names nothing. */
export const CLAMPED = new Set(['waitSeconds', 'timeoutMs', 'intervalMs', 'durationMs', 'limit', 'maxScrolls', 'maxNodes', 'amount']);
