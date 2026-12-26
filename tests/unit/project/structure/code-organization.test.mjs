import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { misplacedDeclarations } from '../../../support/scan/code-organization.mjs';
import { interfacePieces } from '../../../support/scan/interface-pieces.mjs';

const root = path.resolve(import.meta.dirname, '../../../..');
const CODE = /\.(mjs|cjs|ts|tsx)$/;
const COMPANION = /\.(constants|types)\.|\.d\.m?ts$/;
/** A folder past this has more than one subject: it asks for subfolders. */
const MAX_SUBJECTS = 6;
/** Folders that may keep files beside subfolders: the addresses other programs, other versions of the Runner and the build tools use. */
const ENTRY_FOLDERS = ['src', 'scripts', 'ui/src', 'copiloto/scripts'];
/** A component or hook past this keeps more than one thing: values that change together are one state, and the rest is another hook. */
const MAX_STATES = 4;
/** In the interface, what a file is says the folder it lives in. */
const KIND_FOLDERS = { components: /\.tsx$/, hooks: /^use-[^.]+\.ts$/, model: /\.ts$/, types: /\.types\.ts$/, constants: /\.constants\.ts$/, styles: /\.css$/ };
const kindOf = name => Object.keys(KIND_FOLDERS).toSorted((a, b) => ['types', 'constants'].includes(b) - ['types', 'constants'].includes(a)).find(kind => KIND_FOLDERS[kind].test(name));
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

const organized = (await Promise.all(['src', 'electron', 'ui/src', 'scripts', 'copiloto/scripts', 'tests/unit', 'tests/integration', 'tests/support', 'tests/ui'].map(listed))).flat()
  .filter(file => !file.startsWith('tests/ui/evidence/') && !path.basename(file).startsWith('.'));

test('uma pasta tem arquivos ou subpastas, nunca os dois', () => {
  const holdsFiles = new Set(organized.map(file => path.posix.dirname(file))), holdsFolders = new Set([...holdsFiles].map(folder => path.posix.dirname(folder)));
  assert.deepEqual([...holdsFiles].filter(folder => holdsFolders.has(folder) && !ENTRY_FOLDERS.includes(folder)), [], 'dê ao arquivo a pasta do assunto dele');
});

test(`nenhuma pasta passa de ${MAX_SUBJECTS} assuntos: constantes e tipos contam com o arquivo a que pertencem`, () => {
  const subjects = new Map();
  for (const file of organized) {
    const folder = path.posix.dirname(file);
    if (!subjects.has(folder)) subjects.set(folder, new Set());
    subjects.get(folder).add(path.basename(file).split('.')[0]);
  }
  assert.deepEqual([...subjects].filter(([, names]) => names.size > MAX_SUBJECTS).map(([folder, names]) => `${folder}: ${names.size}`), []);
});

test('na interface, cada arquivo mora na pasta do que ele é: componente, hook, regra, tipo, constante ou estilo', () => {
  const misplaced = organized.filter(file => /^ui\/src\/(features|shared|app)\//.test(file) && !file.startsWith('ui/src/app/styles/'))
    .filter(file => path.basename(path.dirname(file)) !== kindOf(path.basename(file)));
  assert.deepEqual(misplaced, []);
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

test(`na interface, cada componente e cada hook tem o seu arquivo, com o nome dele, sem regra junto e com até ${MAX_STATES} estados`, async () => {
  const mixed = [];
  for (const file of organized.filter(file => /^ui\/src\/.*\/(components|hooks)\//.test(file))) {
    const { functions, states } = interfacePieces(await readFile(path.join(root, file), 'utf8'), file);
    const name = path.basename(file).split('.')[0], expected = name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
    if (functions.length !== 1 || functions[0] !== expected) mixed.push(`${file}: ${functions.join(', ')}`);
    if (states > MAX_STATES) mixed.push(`${file}: ${states} estados`);
  }
  assert.deepEqual(mixed, []);
});

test('a conferência conta as peças e os estados de um arquivo da interface', () => {
  const found = interfacePieces("const label = text => text;\nexport function Row() { const [a, b] = useState(0); const [c, d] = useState<string>(''); return a + c; }\nconst LIMIT = 3;", 'Row.tsx');
  assert.deepEqual(found, { functions: ['label', 'Row'], states: 2 });
});

test('a conferência reconhece valor e tipo fora do lugar, e não confunde com código', () => {
  const found = misplacedDeclarations("const WAIT_MS = 5 * 1000;\nexport type Row = { id: string };\nconst open = () => 1;\nconst seen = new Map();\nlet count = 0;", 'example.ts');
  assert.deepEqual(found, { constants: ['WAIT_MS'], types: ['Row'] });
});
