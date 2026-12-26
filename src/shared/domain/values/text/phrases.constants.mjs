// @ts-check
export const PLACES = [[/sao paulo|\bsp\b/, -23.5505, -46.6333, 'São Paulo'], [/nova york|new york|\bnyc\b/, 40.7128, -74.006, 'Nova York'], [/lisboa|lisbon/, 38.7223, -9.1393, 'Lisboa']];
export const PERMISSIONS = [[/camera|camara/, 'camera'], [/microfone|microphone|\bmic\b/, 'microphone'], [/localizacao|location/, 'location'], [/contatos|contacts/, 'contacts'], [/fotos|photos|galeria/, 'photos'], [/calendario|calendar/, 'calendar']];
/** The options a person can ask for on the device, for an answer that cannot pick one. */
export const ENVIRONMENT_EXAMPLES = ['deixa sem internet', 'internet lenta', 'volta a rede', 'fonte grande', 'fonte normal', 'gira a tela', 'deixa em pé',
  'mande uma notificação', 'biometria reconhecida', 'abre o link https://…', 'estou em São Paulo', 'tira a localização', 'dá permissão de câmera', 'reinicia o app', 'limpa os dados do app'];
export const SOURCES_EXAMPLES = ['lista os scripts', 'mostra o código do app.js', 'põe um breakpoint na linha 40 do app.js', 'tira o breakpoint do app.js', 'pausa', 'continua', 'próximo passo', 'roda isso no app: document.title'];
