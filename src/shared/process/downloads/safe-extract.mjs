import { exec } from '../execution/child/child.mjs';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../domain/errors/errors.mjs';
import { resolveBinary } from '../execution/binary/resolve-binary.mjs';
import { MAX_ENTRIES } from './safe-extract.constants.mjs';

/** @typedef {{ name: string, type: string, size: number, target?: string }} ArchiveEntry */

const check = condition => requireCondition(condition, 'TOOLCHAIN_INSTALL_FAILED');
const linesOf = text => text.split('\n').filter(Boolean);

/** @returns {Promise<ArchiveEntry[]>} */
async function listZip(unzip, archivePath, opts) {
  const [listing, verbose] = await Promise.all([exec(unzip, ['-Z1', archivePath], opts), exec(unzip, ['-Z', '-l', archivePath], opts)]);
  const names = linesOf(listing.stdout);
  const details = verbose.stdout.split('\n').flatMap(line => { const match = /^([-dlbcps])[-rwxstST]{9}\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s(.+)$/.exec(line); return match ? [{ type: match[1], size: Number(match[2]), name: match[3] }] : []; });
  check(names.length > 0 && names.length === details.length && names.length < MAX_ENTRIES);
  return names.map((name, index) => { check(details[index].name === name); return { name, type: details[index].type, size: details[index].size }; });
}

/** @returns {ArchiveEntry} */
function tarEntry(name, detail) {
  const size = /\s(\d+)\s+(?:[A-Z][a-z]{2}\s+\d+|\d{4}-\d{2}-\d{2})\s/.exec(detail);
  check(size);
  if (detail[0] !== 'l') { check(detail.endsWith(` ${name}`)); return { name, type: detail[0], size: Number(size[1]) }; }
  const marker = ` ${name} -> `, offset = detail.lastIndexOf(marker);
  check(offset >= 0);
  return { name, type: 'l', size: Number(size[1]), target: detail.slice(offset + marker.length) };
}

/** @returns {Promise<ArchiveEntry[]>} */
async function listTar(tar, archivePath, opts) {
  const [listing, verbose] = await Promise.all([exec(tar, ['-tf', archivePath], opts), exec(tar, ['-tvf', archivePath], opts)]);
  const names = linesOf(listing.stdout), details = linesOf(verbose.stdout);
  check(names.length > 0 && names.length === details.length && names.length < MAX_ENTRIES);
  return names.map((name, index) => tarEntry(name, details[index]));
}

/** Refuses the archive unless every entry is safe to write: see `extractArchive`. @param {ArchiveEntry[]} entries */
function checkEntries(entries, { allowedName, maxBytes }) {
  const seen = new Set(), links = []; let extractedBytes = 0;
  for (const entry of entries) {
    const name = entry.name.replace(/\/$/, '');
    check(!name.includes('\\') && !path.posix.isAbsolute(name) && name.split('/').every(part => part && part !== '.' && part !== '..') && allowedName(name) && !seen.has(name));
    seen.add(name);
    check(['-', 'd', 'l'].includes(entry.type));
    extractedBytes += entry.size;
    check(Number.isSafeInteger(extractedBytes) && extractedBytes <= maxBytes);
    if (entry.type !== 'l') continue;
    const target = entry.target;
    // unzip does not say where a link points: it is refused, tar's links are checked here.
    check(target && !target.startsWith('/') && !target.includes('\\') && allowedName(path.posix.resolve('/', path.posix.dirname(name), target).slice(1)));
    links.push(name);
  }
  for (const link of links) check(![...seen].some(name => name.startsWith(`${link}/`)));
}

/**
 * Lists a tar/zip archive and extracts it into `destination` only if every entry stays under `allowedName`:
 * relative, no `..`, no duplicates, no link leaving the allowed tree, no entry below a link, bounded size and count.
 */
export async function extractArchive(archivePath, destination, { allowedName, onProgress, signal, maxBytes = 2 * 1024 ** 3, timeout = 60000, platform = process.platform, resolve = resolveBinary }) {
  // Locale C: the parser below reads dates and sizes from `tar -tv`, whose month names depend on the locale (pt_BR: "out").
  const opts = { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout, signal, env: { ...process.env, LC_ALL: 'C', LANG: 'C' } };
  // GNU tar (Linux) cannot read zip; there `unzip` lists and extracts, under the same checks.
  const unzip = platform === 'linux' && /\.zip$/i.test(archivePath) ? await resolve('unzip').catch(() => { throw new RunnerError('UNZIP_REQUIRED'); }) : null;
  const tar = unzip ? null : await resolve('tar');
  checkEntries(await (unzip ? listZip(unzip, archivePath, opts) : listTar(tar, archivePath, opts)), { allowedName, maxBytes });
  try { onProgress?.({ step: 'extract' }); } catch {}
  if (unzip) await exec(unzip, ['-q', '-o', archivePath, '-d', destination], { ...opts, encoding: undefined });
  else await exec(tar, ['-xf', archivePath, '-C', destination], { ...opts, encoding: undefined });
}
