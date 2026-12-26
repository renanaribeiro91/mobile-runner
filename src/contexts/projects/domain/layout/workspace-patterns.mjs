import path from 'node:path';
import { MAX_PATTERNS, MAX_PATTERN_CHARS } from './workspace-patterns.constants.mjs';

const { posix } = path;

/** The patterns a workspace declares: a list, or an object with `packages`; null for any other shape. */
export function workspacePatterns(value) {
  if (!Array.isArray(value) && (value === null || typeof value !== 'object' || Object.keys(value).some(key => key !== 'packages'))) return null;
  const patterns = Array.isArray(value) ? value : value.packages;
  return Array.isArray(patterns) && patterns.length <= MAX_PATTERNS ? patterns : null;
}

/** Only the deterministic subset of workspaces: literal package roots and a single final '*' segment. Other globs require review. */
export function validPattern(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_PATTERN_CHARS || value.startsWith('/') || value.includes('\\') || /[\0!?[\]{}]/.test(value)) return false;
  const segments = value.split('/');
  return segments.every((segment, index) => segment && segment !== '.' && segment !== '..' &&
    (segment === '*' ? index === segments.length - 1 : !segment.includes('*')));
}

export function workspaceMatch(pattern, root) {
  if (pattern === root) return true;
  if (pattern === '*') return !root.includes('/');
  return pattern.endsWith('/*') && posix.dirname(root) === pattern.slice(0, -2);
}
