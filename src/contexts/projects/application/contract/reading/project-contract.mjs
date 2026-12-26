import Ajv from 'ajv/dist/2020.js';
import { readFile } from 'node:fs/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { jsonErrorLine, pointerLines, propertyPath, schemaProblem } from '../../../domain/contract/contract-problems.mjs';
import { checkVariants, checkArguments, checkVariables, checkProvides, checkRequires } from './contract-checks.mjs';

const schema = JSON.parse(await readFile(new URL('../../../../../contracts/schemas/mobile-runner-project.schema.json', import.meta.url), 'utf8'));

const validate = new Ajv({ allErrors: false, verbose: true }).compile(schema);

/**
 * Parses and validates the file text; null when the project has no contract. Every rejection names the line and
 * the property, says what is wrong and how to fix it (details: field, line, problem, fix); never values.
 */
export function parseProjectContract(text) {
  if (text === null || text === undefined) return null;
  let document;
  try { document = JSON.parse(text); } catch (error) {
    throw new RunnerError('PROJECT_CONTRACT_INVALID', { field: '', line: jsonErrorLine(text, error), problem: 'o arquivo não é um JSON válido', fix: 'Confira vírgulas, aspas e chaves perto desta linha.' });
  }
  let lines;
  const invalid = (pointer, problem, fix) => {
    lines ??= pointerLines(text);
    let known = pointer;
    while (known && !lines.has(known)) known = known.slice(0, known.lastIndexOf('/'));
    return new RunnerError('PROJECT_CONTRACT_INVALID', { field: propertyPath(pointer), line: lines.get(known) ?? 1, problem, fix });
  };
  if (!validate(document)) {
    lines = pointerLines(text);
    const { pointer, problem, fix } = schemaProblem(validate.errors[0]);
    throw invalid(pointer, problem, fix);
  }
  for (const check of [checkVariants, checkArguments, checkVariables, checkProvides, checkRequires]) check(document, invalid);
  return document;
}

/** The file as the Runner writes it: stable order of properties, two spaces, final newline. */
export function formatProjectContract(document) {
  const order = ['$schema', 'schemaVersion', 'name', 'node', 'install', 'environments', 'variants', 'variables', 'provides', 'requires',
    'web', 'android', 'ios', 'scripts', 'port', 'args', 'flavor', 'scheme', 'path', 'variable', 'optional'];
  const rank = key => { const index = order.indexOf(key); return index < 0 ? order.length : index; };
  // Maps keyed by ids the project chose (environments, variants) keep their order; the rest follow the list above.
  const arrange = (value, free = false) => Array.isArray(value) ? value.map(item => arrange(item))
    : value && typeof value === 'object' ? Object.fromEntries((free ? Object.entries(value) : Object.entries(value).sort(([a], [b]) => rank(a) - rank(b)))
      .map(([key, item]) => [key, arrange(item, !free && ['environments', 'variants'].includes(key))])) : value;
  return `${JSON.stringify(arrange(document), null, 2)}\n`;
}
