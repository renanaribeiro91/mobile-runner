export const escapePointer = key => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** Line of every property and array item of a valid JSON text, by JSON pointer. */
export function pointerLines(text) {
  const lines = new Map();
  let at = 0, line = 1;
  const skip = () => { for (; at < text.length && /\s/.test(text[at]); at++) if (text[at] === '\n') line++; };
  const string = () => { const start = at++; while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1; at++; return JSON.parse(text.slice(start, at)); };
  const value = pointer => {
    skip();
    if (text[at] === '{') {
      at++; skip();
      while (text[at] !== '}') {
        const keyLine = line, key = string(), child = `${pointer}/${escapePointer(key)}`;
        skip(); at++;
        lines.set(child, keyLine);
        value(child); skip();
        if (text[at] === ',') at++;
        skip();
      }
      at++;
    } else if (text[at] === '[') {
      at++; skip();
      for (let index = 0; text[at] !== ']'; index++) {
        const child = `${pointer}/${index}`;
        lines.set(child, line);
        value(child); skip();
        if (text[at] === ',') at++;
        skip();
      }
      at++;
    } else if (text[at] === '"') string();
    else while (at < text.length && !/[\s,}\]]/.test(text[at])) at++;
  };
  value('');
  return lines;
}

/** "environments.dsv.web.scripts[1]" for a JSON pointer; the file itself for the root. */
export const propertyPath = pointer => pointer.split('/').slice(1).map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
  .reduce((text, part) => /^\d+$/.test(part) ? `${text}[${part}]` : text ? `${text}.${part}` : part, '');

/** The sentence people read for a rejected contract: line, property, what is wrong and how to fix it. */
export function contractProblemText({ line, field, problem, fix } = {}) {
  return `${line ? `Linha ${line}` : ''}${line && field ? ', ' : ''}${field ? `"${field}"` : ''}${line || field ? ': ' : ''}${problem ?? 'arquivo inválido'}.${fix ? ` ${fix}` : ''}`;
}

const TYPES = { array: 'uma lista', object: 'um objeto', string: 'um texto', integer: 'um número inteiro', boolean: 'true ou false' };

/** The value rules in plain words; the rest of the sentence comes from the property's own description. */
const valueRule = error => ({
  type: () => `deve ser ${TYPES[error.params.type] ?? error.params.type}`,
  pattern: () => 'não segue o formato permitido',
  enum: () => `deve ser um destes: ${error.params.allowedValues?.join(', ')}`,
  minItems: () => `precisa de pelo menos ${error.params.limit} item(ns)`, maxItems: () => `aceita no máximo ${error.params.limit} itens`,
  minProperties: () => `precisa de pelo menos ${error.params.limit} entrada(s)`, maxProperties: () => `aceita no máximo ${error.params.limit} entradas`,
  minimum: () => `deve ser pelo menos ${error.params.limit}`, maximum: () => `deve ser no máximo ${error.params.limit}`,
  minLength: () => 'não pode ficar vazio', maxLength: () => `aceita no máximo ${error.params.limit} caracteres`,
  uniqueItems: () => 'não pode repetir itens', const: () => `deve ser ${JSON.stringify(error.params.allowedValue)}`,
}[error.keyword]?.() ?? `é inválido (${error.message})`);

/** Turns the first schema error into a precise problem: where it is and how to fix it. */
export function schemaProblem(error) {
  const parent = error.instancePath;
  const named = error.propertyName;
  if (named !== undefined) {
    const rule = error.parentSchema?.propertyNames?.pattern ?? error.params?.pattern;
    return { pointer: `${parent}/${escapePointer(named)}`, problem: `o nome "${named}" não é permitido`, fix: rule ? `Use um nome no formato ${rule}, sem reservar web, android, ios ou default.` : undefined };
  }
  if (error.keyword === 'additionalProperties') {
    const property = error.params.additionalProperty, known = Object.keys(error.parentSchema?.properties ?? {});
    return { pointer: `${parent}/${escapePointer(property)}`, problem: `a propriedade "${property}" não existe aqui`, fix: known.length ? `Remova-a ou use uma destas: ${known.join(', ')}.` : 'Remova-a.' };
  }
  if (error.keyword === 'required') {
    const property = error.params.missingProperty;
    return { pointer: parent, problem: `falta a propriedade "${property}"`, fix: error.parentSchema?.properties?.[property]?.description ?? 'Declare a propriedade.' };
  }
  if (!parent && error.keyword === 'type') return { pointer: '', problem: 'o arquivo deve ser um objeto JSON', fix: 'Comece com { "schemaVersion": 3, "environments": { ... } }.' };
  if (error.keyword === 'const') return { pointer: parent, problem: valueRule(error), fix: 'Este Runner lê só o formato 3.' };
  return { pointer: parent, problem: valueRule(error), fix: error.parentSchema?.description };
}

export function jsonErrorLine(text, error) {
  const direct = /line (\d+)/.exec(error?.message ?? '')?.[1];
  if (direct) return Number(direct);
  const position = /position (\d+)/.exec(error?.message ?? '')?.[1];
  return position === undefined ? undefined : text.slice(0, Number(position)).split('\n').length;
}
