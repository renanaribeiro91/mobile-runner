import { execFile } from './child.mjs';
import { promisify } from 'node:util';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../domain/errors.mjs';
import { resolveBinary } from './resolve-binary.mjs';

const exec = promisify(execFile);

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
  /** @type {{ name: string, type: string, size: number, target?: string }[]} */
  const entries = [];
  if (unzip) {
    const [listing, verbose] = await Promise.all([exec(unzip, ['-Z1', archivePath], opts), exec(unzip, ['-Z', '-l', archivePath], opts)]);
    const names = listing.stdout.split('\n').filter(Boolean);
    const details = verbose.stdout.split('\n').flatMap(line => { const match = /^([-dlbcps])[-rwxstST]{9}\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s(.+)$/.exec(line); return match ? [{ type: match[1], size: Number(match[2]), name: match[3] }] : []; });
    requireCondition(names.length > 0 && names.length === details.length && names.length < 100000, 'TOOLCHAIN_INSTALL_FAILED');
    names.forEach((name, index) => { requireCondition(details[index].name === name, 'TOOLCHAIN_INSTALL_FAILED'); entries.push({ name, type: details[index].type, size: details[index].size }); });
  } else {
    const [listing, verbose] = await Promise.all([exec(tar, ['-tf', archivePath], opts), exec(tar, ['-tvf', archivePath], opts)]);
    const names = listing.stdout.split('\n').filter(Boolean), details = verbose.stdout.split('\n').filter(Boolean);
    requireCondition(names.length > 0 && names.length === details.length && names.length < 100000, 'TOOLCHAIN_INSTALL_FAILED');
    for (let i = 0; i < names.length; i++) {
      const detail = details[i];
      const size = /\s(\d+)\s+(?:[A-Z][a-z]{2}\s+\d+|\d{4}-\d{2}-\d{2})\s/.exec(detail);
      requireCondition(size, 'TOOLCHAIN_INSTALL_FAILED');
      if (detail[0] === 'l') {
        const marker = ` ${names[i]} -> `, offset = detail.lastIndexOf(marker);
        requireCondition(offset >= 0, 'TOOLCHAIN_INSTALL_FAILED');
        entries.push({ name: names[i], type: 'l', size: Number(size[1]), target: detail.slice(offset + marker.length) });
      } else {
        requireCondition(detail.endsWith(` ${names[i]}`), 'TOOLCHAIN_INSTALL_FAILED');
        entries.push({ name: names[i], type: detail[0], size: Number(size[1]) });
      }
    }
  }
  const seen = new Set(), links = []; let extractedBytes = 0;
  for (const entry of entries) {
    const name = entry.name.replace(/\/$/, '');
    requireCondition(!name.includes('\\') && !path.posix.isAbsolute(name) && name.split('/').every(part => part && part !== '.' && part !== '..') && allowedName(name) && !seen.has(name), 'TOOLCHAIN_INSTALL_FAILED');
    seen.add(name);
    requireCondition(['-', 'd', 'l'].includes(entry.type), 'TOOLCHAIN_INSTALL_FAILED');
    extractedBytes += entry.size;
    requireCondition(Number.isSafeInteger(extractedBytes) && extractedBytes <= maxBytes, 'TOOLCHAIN_INSTALL_FAILED');
    if (entry.type === 'l') {
      const target = entry.target;
      // unzip does not say where a link points: it is refused, tar's links are checked below.
      requireCondition(target !== undefined, 'TOOLCHAIN_INSTALL_FAILED');
      const resolved = path.posix.resolve('/', path.posix.dirname(name), target).slice(1);
      requireCondition(target && !target.startsWith('/') && !target.includes('\\') && allowedName(resolved), 'TOOLCHAIN_INSTALL_FAILED');
      links.push(name);
    }
  }
  for (const link of links) requireCondition(![...seen].some(name => name.startsWith(`${link}/`)), 'TOOLCHAIN_INSTALL_FAILED');
  try { onProgress?.({ step: 'extract' }); } catch {}
  if (unzip) await exec(unzip, ['-q', '-o', archivePath, '-d', destination], { ...opts, encoding: undefined });
  else await exec(tar, ['-xf', archivePath, '-C', destination], { ...opts, encoding: undefined });
}
