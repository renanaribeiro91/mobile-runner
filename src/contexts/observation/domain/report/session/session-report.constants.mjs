// @ts-check
export const ANSI = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;
export const JSON_TEXT_MAX = 1_000_000;
export const HTTP = /^(\S+) (\d{3}|falhou|sem resposta) (.*?)(?: · (\d+) ms)?(?: · via service worker)?$/;
export const FAILED = ['error', 'fatal'];
export const PLATFORM_NAMES = Object.freeze({ web: 'Navegador', android: 'Android', ios: 'iPhone' });
