/** "Linha N, coluna M" of a JSON.parse failure, from the position the engine reports. */
export function syntaxPosition(text: string, error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const explicit = /line (\d+) column (\d+)/.exec(message);
  if (explicit) return { line: Number(explicit[1]), column: Number(explicit[2]) };
  const position = Number(/position (\d+)/.exec(message)?.[1] ?? text.length);
  const before = text.slice(0, position).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1 };
}
/** The contract written in the text, or where the text stops being JSON. */
export function parseContract(text: string): { contract: unknown; problem?: string } {
  try { return { contract: JSON.parse(text) }; }
  catch (error) {
    const { line, column } = syntaxPosition(text, error);
    return { contract: undefined, problem: `Linha ${line}, coluna ${column}: o arquivo não é um JSON válido.` };
  }
}
