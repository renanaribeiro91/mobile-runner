// @ts-check
import { CLEANUP_ITEMS, OLD_ITEM } from '../../../../shared/domain/values/size/disk-groups.constants.mjs';
import { words } from '../../../../shared/domain/values/text/phrases.mjs';
import { interpretRun } from '../../../../shared/domain/sessions/words/run-words.mjs';
import { CLEANUP_WORDS, CLAUSE, TYPE_VERB, ARTICLE, WAITS, ACTS, STEP_BREAK } from './intents.constants.mjs';

/**
 * The one home for what a person may say to the Runner: which tool a phrase asks for (`route`) and what the phrase gives that tool (`hear`).
 * Words only, no IO: the tools resolve names against the Runner's projects, sessions and devices, and ask when the words are not enough.
 */

/** @typedef {{ platform?: string, ref?: string, device?: string, environment?: string, port?: number, path?: string, url?: string, quoted?: string }} Slots */
/** @typedef {(said: string, text: string, slots: Slots) => Record<string, any>} Hears */
/** @typedef {{ tool: string, when: (RegExp | ((said: string, text: string) => boolean))[], weight: number, not?: RegExp, hears?: Hears }} Intent */

/** What the phrase says about where and how, whatever the tool. @param {string} text @returns {Slots} */
export function slotsOf(text) {
  const said = words(text);
  const heard = interpretRun(text);
  const port = Number(said.match(/\b(?:porta|port)\s+(\d{2,5})\b|:(\d{4,5})\b/)?.slice(1).find(Boolean));
  return { platform: heard.platform, ref: heard.ref, device: heard.device, environment: heard.environment, ...(port ? { port } : {}),
    path: text.match(/(?:^|\s)((?:~|\.{1,2})?\/[^\s"'`]+)/)?.[1], url: text.match(/https?:\/\/[^\s"'`]+/)?.[0], quoted: text.match(/["“«'‘]([^"”»'’]+)["”»'’]/)?.[1] };
}

/** The cleanup items a phrase names, all of them only when it says so ("tudo"); with none named, the question lists them. @param {string} said */
export const cleanupItems = said => [...CLEANUP_ITEMS, OLD_ITEM].filter(item => /\b(tudo|everything|todas as categorias)\b/.test(said) || CLEANUP_WORDS[item.id].test(said)).map(item => item.id);

/** What a typing phrase types and where: the quoted text, or the word that looks like a value (an address, a number, a path) when the phrase does not quote one, and the field it names; what is left of the value names the field. @param {string} text @param {string | undefined} quoted @param {string | undefined} named */
function typed(text, quoted, named) {
  if (quoted) return { text: quoted, ...(named ? { target: named } : {}) };
  const before = text.slice(0, text.match(CLAUSE)?.index ?? text.length);
  const rest = (before.match(TYPE_VERB)?.[1] ?? '').split(/\s+/).filter(word => word && !ARTICLE.test(word));
  const value = rest.find(word => /[@\d/]/.test(word));
  const field = rest.filter(word => word !== value).join(' ');
  if (value) return { text: value, ...((named ?? field) ? { target: named ?? field } : {}) };
  return { ...(rest.length ? { text: rest.join(' ') } : {}), ...(named ? { target: named } : {}) };
}

export const act = (/** @type {string} */ said, /** @type {string} */ text, /** @type {Slots} */ slots) => {
  const named = text.match(CLAUSE)?.[1]?.trim();
  if (/\b(digita|digite|escreve|escreva|type|input)\b/.test(said)) return { action: 'type', ...typed(text, slots.quoted, named) };
  const target = slots.quoted ?? named;
  if (/\b(rola|role|rolar|scroll|desce|sobe a tela)\b/.test(said)) return { action: 'scroll', direction: /\b(cima|up|sobe)\b/.test(said) ? 'up' : 'down' };
  if (/\b(desliza|deslizar|swipe)\b/.test(said)) return { action: 'swipe', direction: /\b(esquerda|left)\b/.test(said) ? 'left' : /\b(direita|right)\b/.test(said) ? 'right' : /\b(baixo|down)\b/.test(said) ? 'down' : 'up' };
  if (/\b(segura|long ?press)\b/.test(said)) return { action: 'long_press', ...(target ? { target } : {}) };
  if (/\b(volta|back|voltar)\b/.test(said)) return { action: 'press', key: 'back' };
  if (/\b(navega|navigate)\b/.test(said) && slots.url) return { action: 'navigate', url: slots.url };
  return { action: 'tap', ...(target ? { target } : {}) };
};

export const waits = (/** @type {string} */ said, /** @type {Slots} */ slots) => slots.quoted ? { text: slots.quoted, ...(/\b(sumir|desaparecer|gone|disappear)\b/.test(said) ? { gone: true } : {}) } : /\b(parada|parar|idle|estavel|carregar|loading|settle)\b/.test(said) ? { idle: true } : {};

/** The steps of a phrase that asks for more than one thing on the screen, in order; undefined when any part of it is not one. What is quoted is never split. @param {string} text */
export function stepsOf(text) {
  /** @type {string[]} */
  const kept = [];
  const parts = text.replace(/["“«][^"”»]*["”»]/g, quote => `\u0000${kept.push(quote) - 1}\u0000`).split(STEP_BREAK).filter(Boolean).map(part => part.replace(/\u0000(\d+)\u0000/g, (_all, at) => kept[Number(at)]));
  if (parts.length < 2 || !parts.every(part => ACTS.test(words(part)) || WAITS.test(words(part)))) return undefined;
  return parts.map(part => { const said = words(part), slots = slotsOf(part); return WAITS.test(said) ? { wait: waits(said, slots) } : act(said, part, slots); });
}
