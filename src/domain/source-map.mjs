const DIGITS = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((char, at) => [char, at]));

/** The numbers of one base64 VLQ segment. @param {string} segment */
function decodeSegment(segment) {
  const values = [];
  let value = 0, shift = 0;
  for (const char of segment) {
    const digit = DIGITS[char];
    if (digit === undefined) return [];
    value += (digit & 31) << shift;
    if (digit & 32) { shift += 5; continue; }
    values.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0; shift = 0;
  }
  return values;
}

const cleanSource = (/** @type {string} */ source) => source.replace(/^[a-z-]+:\/\/[^/]*\//i, '').replace(/^(\.{1,2}\/)+/, '');

/**
 * A source map (version 3, one section) ready to look positions up, or null when the text is not one. Lines and columns are 0-based inside.
 * @param {string} text
 */
export function parseSourceMap(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || raw.version !== 3 || typeof raw.mappings !== 'string' || !Array.isArray(raw.sources)) return null;
  const root = typeof raw.sourceRoot === 'string' && raw.sourceRoot ? `${raw.sourceRoot.replace(/\/?$/, '/')}` : '';
  const sources = raw.sources.map((/** @type {unknown} */ source) => cleanSource(`${root}${source}`));
  let source = 0, line = 0, column = 0;
  const lines = raw.mappings.split(';').map((/** @type {string} */ part) => {
    let generated = 0;
    return part ? part.split(',').flatMap(segment => {
      const [shift, file, row, col] = decodeSegment(segment);
      generated += shift ?? 0;
      if (file === undefined || row === undefined || col === undefined) return [];
      source += file; line += row; column += col;
      return [[generated, source, line, column]];
    }) : [];
  });
  return { sources, lines };
}

/**
 * Where a position of the served file comes from: the last mapping at or before the column. Position as the console reports it (line and column from 1).
 * @param {NonNullable<ReturnType<typeof parseSourceMap>>} map @param {number} line @param {number} column
 * @returns {{ file: string, line: number, column: number } | null}
 */
export function originalPosition(map, line, column) {
  const segments = map.lines[line - 1];
  if (!segments?.length) return null;
  let low = 0, high = segments.length - 1, found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (segments[middle][0] <= column - 1) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  if (found < 0) return null;
  const [, file, row, col] = segments[found];
  return map.sources[file] === undefined ? null : { file: map.sources[file], line: row + 1, column: col + 1 };
}

/** The address of the map a served script announces in its last lines, or null. @param {string} script */
export function mapAddressOf(script) {
  const match = /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(script.slice(-2000));
  return match ? match[1] : null;
}
