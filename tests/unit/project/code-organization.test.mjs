import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { misplacedDeclarations } from '../../support/code-organization.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const CODE = /\.(mjs|cjs|ts|tsx)$/;
const COMPANION = /\.(constants|types)\.|\.d\.m?ts$/;
/** A folder past this has more than one subject: it asks for subfolders. */
const MAX_FILES = 14;
/** The only code outside a subject's folder: the addresses other programs and other versions of the Runner use. */
const ROOT_FILES = { scripts: ['install.sh'], src: ['cli.mjs', 'mcp.mjs'], electron: [], 'src/contexts': [], 'src/entrypoints': [], 'ui/src/features': [], 'src/shared': [], tests: [], 'tests/unit': [], 'tests/ui': [], 'tests/integration': [] };

const listed = async folder => (await readdir(path.join(root, folder), { withFileTypes: true, recursive: true }))
  .filter(entry => entry.isFile()).map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
const files = (await Promise.all(['src', 'electron', 'ui/src', 'scripts'].map(listed))).flat().filter(file => CODE.test(file));

test('nenhum arquivo fica solto na raiz de uma área: cada um mora na pasta do seu assunto', async () => {
  for (const [folder, allowed] of Object.entries(ROOT_FILES)) {
    const loose = (await readdir(path.join(root, folder), { withFileTypes: true })).filter(entry => entry.isFile() && !entry.name.startsWith('.')).map(entry => entry.name);
    assert.deepEqual(loose.sort(), [...allowed].sort(), `${folder}: mova para a pasta do assunto`);
  }
});

test('cada contexto só tem domain, application e infrastructure', async () => {
  for (const context of await readdir(path.join(root, 'src/contexts'))) {
    const inside = await readdir(path.join(root, 'src/contexts', context));
    assert.deepEqual(inside.filter(name => !['domain', 'application', 'infrastructure'].includes(name) && !name.startsWith('.')), [], context);
  }
});

test(`nenhuma pasta passa de ${MAX_FILES} arquivos de código, sem contar constantes e tipos`, () => {
  const count = new Map();
  for (const file of files) if (!COMPANION.test(file)) count.set(path.posix.dirname(file), (count.get(path.posix.dirname(file)) ?? 0) + 1);
  assert.deepEqual([...count].filter(([, total]) => total > MAX_FILES).map(([folder, total]) => `${folder}: ${total}`), []);
});

test('valor fixo mora em *.constants, e tipo da interface em *.types', async () => {
  const misplaced = [];
  for (const file of files.filter(file => !COMPANION.test(file) && file !== 'src/cli.mjs')) {
    const { constants, types } = misplacedDeclarations(await readFile(path.join(root, file), 'utf8'), file);
    if (constants.length) misplaced.push(`${file}: ${constants.join(', ')}`);
    if (types.length) misplaced.push(`${file}: tipo ${types.join(', ')}`);
  }
  assert.deepEqual(misplaced, []);
});

test('a conferência reconhece valor e tipo fora do lugar, e não confunde com código', () => {
  const found = misplacedDeclarations("const WAIT_MS = 5 * 1000;\nexport type Row = { id: string };\nconst open = () => 1;\nconst seen = new Map();\nlet count = 0;", 'example.ts');
  assert.deepEqual(found, { constants: ['WAIT_MS'], types: ['Row'] });
});
