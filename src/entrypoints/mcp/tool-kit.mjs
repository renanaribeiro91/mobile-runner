// @ts-check

/** MCP tool annotations; every tool is closed-world (only the Runner). @param {string} title @param {boolean} readOnly */
export const hints = (title, readOnly, destructive = false, idempotent = readOnly) => ({ title, readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: false });
export const text = (/** @type {unknown} */ value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });
export const compact = (/** @type {Record<string, unknown>} */ object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));
export const string = (/** @type {string} */ description) => ({ type: 'string', description });
export const png = (/** @type {string} */ data) => ({ type: 'image', data, mimeType: 'image/png' });
export const CONFIRM = 'Código que a pessoa aprovou na janela do Runner: a primeira chamada devolve CONFIRMATION_REQUIRED e o pedido aparece na janela; depois do sim dela, repita com confirm igual ao código.';
export const sleep = (/** @type {number} */ ms) => new Promise(resolve => setTimeout(resolve, ms));
