// @ts-check
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { COPY_PREFIX, DOCUMENTS, GALLERY } from './device-file.constants.mjs';

/** A file of the computer an app will be given as an attachment: where it really is, its type, the name its copy gets on the device and whether it belongs in the gallery. @param {string} file */
export async function deviceFile(file) {
  const real = await realpath(file).catch(() => '');
  if (!real || !(await stat(real)).isFile()) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Não achei esse arquivo no computador.' });
  const extension = path.extname(real).toLowerCase(), name = path.basename(real);
  const base = path.basename(real, path.extname(real)).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60);
  return { path: real, name, copy: `${COPY_PREFIX}${base}${extension}`, media: extension in GALLERY, type: /** @type {Record<string, string>} */ ({ ...GALLERY, ...DOCUMENTS })[extension] ?? '' };
}
