// @ts-check
import { open } from 'node:fs/promises';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { FILE_FIELDS, PIECE } from './device-file.constants.mjs';

/**
 * Hands a file to the attachment field of the app's page, the same in a browser, on Android and on an iPhone: no picker of the system opens.
 * `attach` answers undefined when the screen has no field that takes the file.
 * @param {{ command: (method: string, params?: object) => Promise<any> }} deps
 */
export function createPageAttachment({ command }) {
  const evaluate = async (/** @type {string} */ expression) => (await command('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  /** @param {{ path: string, name: string, type: string }} file @param {number} [field] */
  return async function attach({ path, name, type }, field) {
    const fields = `${FILE_FIELDS}(${JSON.stringify(name)}, ${JSON.stringify(type)})`;
    /** @type {string[]} */
    const names = JSON.parse(await evaluate(`JSON.stringify(${fields}.map(el => (el.labels?.[0]?.innerText || el.ariaLabel || el.name || el.id || 'sem nome').trim().slice(0, 60)))`).catch(() => '[]') ?? '[]');
    if (!names.length) return undefined;
    if (names.length > 1 && !names[(field ?? 0) - 1]) throw new RunnerError('ARGUMENT_INVALID', { reason: `Esta tela tem ${names.length} campos de anexo: ${names.map((label, index) => `${index + 1} "${label}"`).join(', ')}. Repita com o número em field.` });
    const at = names.length > 1 ? Number(field) - 1 : 0;
    const source = await open(path, 'r');
    try {
      await evaluate('globalThis.__mrPieces = [], true');
      const piece = Buffer.alloc(PIECE);
      for (let read; (read = (await source.read(piece, 0, PIECE)).bytesRead);) await evaluate(`globalThis.__mrPieces.push(Uint8Array.from(atob('${piece.toString('base64', 0, read)}'), char => char.charCodeAt(0))), true`);
      const held = await evaluate(`(() => { const el = ${fields}[${at}], pieces = globalThis.__mrPieces; delete globalThis.__mrPieces; if (!el) return false;
        const given = new DataTransfer(); given.items.add(new File(pieces, ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); el.files = given.files;
        for (const event of ['input', 'change']) el.dispatchEvent(new Event(event, { bubbles: true, composed: true })); return true; })()`);
      if (!held) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'a tela mudou antes de o arquivo entrar no campo' });
    } finally { await source.close(); }
    return { place: `campo "${names[at]}" da tela, já anexado` };
  };
}
