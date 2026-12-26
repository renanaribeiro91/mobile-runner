// @ts-check
/**
 * The person's own words, in Portuguese or English, as the tools' arguments: "deixa sem internet", "o que tem no banco", "o que deu erro". Each reader returns what it
 * understood, or the real options when the words fit nothing or several things; it never fails mute.
 */

/** Lowercase without accents or extra marks, so "Notificação" and "notificacao" read the same. @param {string} text */
export const words = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9:/.,+\-@_ ]+/g, ' ').replace(/\s+/g, ' ').trim();
export const has = (/** @type {string} */ said, /** @type {RegExp} */ pattern) => pattern.test(said);

/** The reply that lists what can be asked when the words fit nothing. @param {string} said @param {string[]} options */
export const optionsText = (said, options) => `Não entendi (${said}). Dá para pedir, por exemplo:\n${options.map(option => `- ${option}`).join('\n')}`;
