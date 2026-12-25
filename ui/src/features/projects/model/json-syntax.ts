/** "Linha N, coluna M" of a JSON.parse failure, from the position the engine reports. */
export function syntaxPosition(text: string, error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const explicit = /line (\d+) column (\d+)/.exec(message);
  if (explicit) return { line: Number(explicit[1]), column: Number(explicit[2]) };
  const position = Number(/position (\d+)/.exec(message)?.[1] ?? text.length);
  const before = text.slice(0, position).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1 };
}
