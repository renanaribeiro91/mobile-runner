import { createHash } from 'node:crypto';

// The repository stays agnostic: company, host and project names are kept here only as hashes, so the words themselves never appear in it.
const hash = word => createHash('sha256').update(word).digest('hex').slice(0, 12);
const NAMES = new Set(['064d1e677b99', 'f205b5f77792', 'a68a4ef372a9', '322f965a2919', 'f5cfcb570b7e', '490414ac86e4', 'cbe370481704', 'a81d4ec7b3cc', 'c9c4b2e47be1', '94361fe5191d', '528dc9e9eb82', '64245867e4cb']);
const CODES = new Set(['9a370ebd9513', '5f75057e98ee', '20e796c12809']);
// Not ours: the vendor's CI file name, read to learn the Node version of a project. The only place a forbidden host word may appear.
const VENDOR_FILE = /\b[a-z]+-pipelines\.yml\b/g;

const wordsOf = text => (text.replace(VENDOR_FILE, '').match(/[\p{L}\p{N}]+/gu) ?? [])
  .flatMap(word => [word, ...word.split(/(?<=[a-z0-9])(?=[A-Z])/)]).map(word => word.toLowerCase());

/** Company, hosting or project name in the text (whole words, camelCase parts included). */
export const usesName = text => wordsOf(text).some(word => NAMES.has(hash(word)));
/** Project short code (a whole word, any case). */
export const usesCode = text => wordsOf(text).some(word => CODES.has(hash(word)));
