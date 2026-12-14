// Detecta caminhos absolutos, endereços de rede privada e segredos em texto.
// Usado no Node (testes/relatório) e serializado para dentro da página (page-guard.mjs).
export const PATH_PATTERN = String.raw`(?:/(?:Users|private|tmp|var|home|Volumes|opt|etc)/[^\s"'<>]+|[A-Za-z]:\\(?:Users|Windows)\\[^\s"'<>]+)`;
export const SECRET_PATTERN = String.raw`(?:npm_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/=-]{16,}|_authToken\s*=\s*\S+|(?:token|secret|password|senha)\s*[:=]\s*[^\s"']{6,})`;
export const NETWORK_PATTERN = String.raw`\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b`;
const KINDS = { path: PATH_PATTERN, secret: SECRET_PATTERN, network: NETWORK_PATTERN };

/** Retorna [{ kind, match }] para tudo que não pode aparecer num vídeo. `literals` = textos exatos extras (ex.: HOME real). */
export function findSensitive(text, literals = []) {
  const found = [];
  for (const [kind, source] of Object.entries(KINDS))
    for (const match of String(text ?? '').matchAll(new RegExp(source, 'gi'))) found.push({ kind, match: match[0] });
  for (const literal of literals) if (literal && String(text ?? '').includes(literal)) found.push({ kind: 'literal', match: literal });
  return found;
}
