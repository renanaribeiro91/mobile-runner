import { KINDS } from './privacy.constants.mjs';

/** Retorna [{ kind, match }] para tudo que não pode aparecer num vídeo. `literals` = textos exatos extras (ex.: HOME real). */
export function findSensitive(text, literals = []) {
  const found = [];
  for (const [kind, source] of Object.entries(KINDS))
    for (const match of String(text ?? '').matchAll(new RegExp(source, 'gi'))) found.push({ kind, match: match[0] });
  for (const literal of literals) if (literal && String(text ?? '').includes(literal)) found.push({ kind: 'literal', match: literal });
  return found;
}
