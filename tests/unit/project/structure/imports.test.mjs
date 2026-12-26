import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const FOLDERS = ['src', 'electron', 'scripts'];
/** The three ways the code asks a module for a name: a static import, `const { a } = await import()`, `(await import()).a` and `import().then(({ a }) => …)`. */
const FORMS = [
  /(?:import|export)\s+(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*'(\.[^']+)'/g,
  /const\s*\{([^}]*)\}\s*=\s*await import\('(\.[^']+)'\)/g,
  /(?<reversed>)\(await import\('(\.[^']+)'\)\)\.(\w+)/g,
  /(?<reversed>)import\('(\.[^']+)'\)\.then\(\(\{([^}]*)\}\)/g,
];
const namesOf = list => list.split(',').map(name => name.trim().split(/\s+as\s+|:/)[0].trim()).filter(Boolean);

function exportsOf(text) {
  const names = new Set([...text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+(\w+)/gm)].map(match => match[1]));
  // `export const A = 1, B = 2;`: the names after the first.
  for (const [line] of text.matchAll(/^export\s+const\s+\w+ = [\w.]+,.*;$/gm)) for (const [, name] of line.matchAll(/, (\w+) = /g)) names.add(name);
  for (const [, list] of text.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const item of list.split(',')) names.add(item.trim().split(/\s+as\s+/).at(-1));
  for (const [, list] of text.matchAll(/^export\s+(?:const|let)\s+\{([^}]*)\}/gm)) for (const item of list.split(',')) names.add(item.trim().split(':').at(-1).trim());
  return names;
}

test('todo nome pedido a outro arquivo existe lá, também no que só carrega na hora de usar', async () => {
  const missing = [];
  const files = (await Promise.all(FOLDERS.map(async folder => (await readdir(path.join(root, folder), { recursive: true })).filter(name => name.endsWith('.mjs')).map(name => path.join(folder, name))))).flat();
  const read = new Map();
  const targetExports = file => read.get(file) ?? read.set(file, readFile(file, 'utf8').then(exportsOf, () => null)).get(file);
  let checked = 0;
  for (const file of files) {
    const text = await readFile(path.join(root, file), 'utf8');
    for (const form of FORMS) for (const match of text.matchAll(form)) {
      const [names, target] = match.groups ? [match[3], match[2]] : [match[1], match[2]];
      if (!target.endsWith('.mjs')) continue;
      const exported = await targetExports(path.resolve(root, path.dirname(file), target));
      for (const name of namesOf(names)) { checked += 1; if (!exported?.has(name)) missing.push(`${file}: ${name} de ${target}`); }
    }
    for (const [, name, target] of text.matchAll(/const (\w+) = await import\('(\.[^']+)'\)/g)) {
      const exported = await targetExports(path.resolve(root, path.dirname(file), target));
      for (const [, used] of text.matchAll(new RegExp(`(?<![./\\w])${name}\\.(?!mjs)(\\w+)`, 'g'))) if (!exported?.has(used)) missing.push(`${file}: ${used} de ${target}`);
    }
    for (const [, target] of text.matchAll(/import\('(\.[^']+\.mjs)'\)/g)) if (!await access(path.resolve(root, path.dirname(file), target)).then(() => true, () => false)) missing.push(`${file}: ${target} não existe`);
    for (const [, target] of text.matchAll(/new URL\('(\.[^'$]+\.\w+)', import\.meta\.url\)/g)) if (!await access(path.resolve(root, path.dirname(file), target)).then(() => true, () => false)) missing.push(`${file}: ${target} não existe`);
  }
  for (const file of (await readdir(path.join(root, 'tests'), { recursive: true })).filter(name => name.endsWith('.mjs'))) {
    const text = await readFile(path.join(root, 'tests', file), 'utf8');
    for (const [, target] of text.matchAll(/new URL\('(\.[^'$]+\.mjs)', import\.meta\.url\)/g)) if (!await access(path.resolve(root, 'tests', path.dirname(file), target)).then(() => true, () => false)) missing.push(`tests/${file}: ${target} não existe`);
    for (const [, target] of text.matchAll(/path\.resolve\('((?:src|electron|scripts)\/[^']+\.mjs)'\)/g)) if (!await access(path.join(root, target)).then(() => true, () => false)) missing.push(`tests/${file}: ${target} não existe`);
  }
  assert.ok(checked > 1500, `só ${checked} nomes conferidos: o teste deixou de ler o código`);
  assert.deepEqual([...new Set(missing)], []);
});
