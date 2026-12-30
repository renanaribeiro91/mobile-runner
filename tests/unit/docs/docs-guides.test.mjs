import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { errorMessages } from '../../../src/shared/domain/errors/error-messages.mjs';
import { CLI_HELP } from '../../../src/entrypoints/cli/arguments/help.constants.mjs';
import { channels } from '../../../electron/ipc/channels/ipc-channels.mjs';
import { parseProjectContract } from '../../../src/contexts/projects/application/contract/reading/project-contract.mjs';

import { tools } from '../../../src/mcp.mjs';
import { headingSlug } from '../../../ui/src/features/help/content/model/heading-slug.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const docs = path.join(root, 'docs');
const guidesDir = path.join(docs, 'guias');
const read = file => readFile(file, 'utf8');
const walk = async (dir, extension = /\.md$/) => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(entry => {
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? walk(full, extension) : extension.test(entry.name) ? [full] : [];
}))).flat();

const outsideFences = text => {
  let fenced = false;
  return text.split('\n').map(line => {
    if (/^```/.test(line)) { fenced = !fenced; return null; }
    return fenced ? null : line;
  }).filter(line => line !== null);
};

const helpSource = await read(path.join(root, 'ui/src/features/help/content/constants/guides.constants.ts'));
const helpGroups = [];
for (const match of helpSource.matchAll(/\{ title: '([^']+)', guides:|\{ file: '([^']+)', title: '([^']+)'/g)) {
  if (match[1]) helpGroups.push({ group: match[1], guides: [] });
  else helpGroups.at(-1).guides.push({ file: match[2], title: match[3] });
}
const helpGuides = helpGroups.flatMap(group => group.guides);
const guidePaths = new Map((await walk(guidesDir)).map(file => [path.basename(file), file]));
const guideFiles = [...guidePaths.keys()].sort();

test('os guias da Ajuda são exatamente os arquivos de docs/guias', () => {
  assert.ok(helpGuides.length > 10, 'a lista da Ajuda não foi lida');
  assert.deepEqual(helpGuides.map(guide => guide.file).sort(), guideFiles);
});

test('o índice docs/README.md espelha grupos, títulos e ordem da Ajuda', async () => {
  const groups = [];
  for (const line of (await read(path.join(docs, 'README.md'))).split('\n')) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) { groups.push({ group: heading[1], guides: [] }); continue; }
    const item = /^- \[([^\]]+)\]\(guias\/[a-z]+\/([^)]+)\)/.exec(line);
    if (item) groups.at(-1).guides.push({ file: item[2], title: item[1] });
  }
  assert.deepEqual(groups.filter(group => group.guides.length), helpGroups);
});

const sections = ['Para que serve', 'Antes de começar', 'Passos', 'Se der errado'];

for (const { file, title } of helpGuides) {
  test(`guia ${file} segue o padrão de títulos`, async () => {
    const lines = outsideFences(await read(guidePaths.get(file)));
    assert.deepEqual(lines.filter(line => /^# /.test(line)), [`# ${title}`]);
    assert.deepEqual(lines.filter(line => /^## /.test(line)).map(line => line.slice(3)), sections);
    assert.equal(lines.find(line => line.trim()), `# ${title}`);
  });

  test(`guia ${file}: cada passo numerado traz o resultado esperado`, async () => {
    const lines = outsideFences(await read(guidePaths.get(file)));
    const start = lines.indexOf('## Passos');
    const end = lines.indexOf('## Se der errado');
    const steps = lines.slice(start, end).filter(line => /^\d+\. /.test(line));
    assert.ok(steps.length > 0, 'sem passos numerados');
    for (const step of steps) assert.match(step, /Resultado esperado/, step.slice(0, 70));
  });
}

const linkTargets = text => outsideFences(text).flatMap(line => [...line.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1]))
  .filter(href => !/^(https?:|mailto:|#)/.test(href)).map(href => href.split('#')[0]);

test('links relativos dos documentos apontam para arquivos que existem', async () => {
  const files = [path.join(root, 'README.md'), path.join(root, 'AGENTS.md'), ...await walk(docs)];
  const broken = [];
  for (const file of files) {
    for (const href of linkTargets(await read(file))) {
      if (href && !await read(path.resolve(path.dirname(file), href)).then(() => true, () => false)) broken.push(`${path.relative(docs, file)} -> ${href}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('todo link para um trecho de um guia aponta para um título que existe', async () => {
  const titles = new Map(await Promise.all(guideFiles.map(async name => [name, outsideFences(await read(guidePaths.get(name))).flatMap(line => /^#{1,6} (.+)$/.exec(line)?.[1] ?? []).map(headingSlug)])));
  const broken = [];
  for (const name of guideFiles) for (const [, file, anchor] of (await read(guidePaths.get(name))).matchAll(/\]\((?:\.\.\/[a-z]+\/)?([\w-]+\.md)?#([^)\s]+)\)/g)) {
    if (!titles.get(file ?? name)?.includes(anchor)) broken.push(`${name} -> ${file ?? ''}#${anchor}`);
  }
  assert.deepEqual(broken, []);
});

test('guias e índice usam o vocabulário do produto', async () => {
  const banned = /registry|fluxo|recipe|corepack|registro de pacotes|verificar pré-requisitos/i;
  for (const file of [path.join(docs, 'README.md'), ...guideFiles.map(name => guidePaths.get(name))]) {
    const text = await read(file);
    assert.doesNotMatch(text, banned, path.relative(docs, file));
    assert.doesNotMatch(path.basename(file), banned);
  }
});

const bannedProductText = /registry|fluxo|recipe|corepack|registro de pacotes|registro privado|verificar pré-requisitos/i;
const shellInProduct = /npm login|npm --version|mobile-runner repos|\bANDROID_HOME\/|--auth-type|emulator -list-avds|xcrun simctl|xcode-select|xcodebuild -|brew install|gem install|sdkmanager|\bANDROID_HOME\b|\bJAVA_HOME\b/;

test('a referência usa o vocabulário do produto', async () => {
  for (const file of await walk(path.join(docs, 'referencia'))) {
    assert.doesNotMatch((await read(file)).replace(/\]\([^)]*\)/g, ']'), bannedProductText, path.relative(docs, file));
  }
});

test('a ajuda da CLI usa o vocabulário do produto', () => {
  assert.doesNotMatch(CLI_HELP, bannedProductText);
});

test('mensagens do produto não mostram comandos de terminal nem termos antigos', async () => {
  for (const [code, message] of Object.entries(errorMessages)) {
    assert.doesNotMatch(message, bannedProductText, code);
    assert.doesNotMatch(message, shellInProduct, code);
  }
  for (const file of ['src/contexts/prerequisites/application/checks/doctor.mjs', 'src/contexts/prerequisites/application/catalog/prerequisite-catalog.mjs', 'src/contexts/source/infrastructure/dependencies/registry/registry.mjs', ...(await walk(path.join(root, 'src/contexts/sessions'), /\.mjs$/)).map(file => path.relative(root, file))]) {
    const literals = [...(await read(path.join(root, file))).matchAll(/'([^'\n]{25,})'/g)].map(match => match[1])
      .filter(text => /[áéíóúãõç]| o | de | do |Confira |Instale /.test(text) && !/^(?:\/|--|[\w./-]+$)/.test(text));
    for (const text of literals) {
      assert.doesNotMatch(text, bannedProductText, `${file}: ${text}`);
      assert.doesNotMatch(text, shellInProduct, `${file}: ${text}`);
    }
  }
});

test('toda mensagem entre aspas nos guias existe no produto', async () => {
  const sources = [...await walk(path.join(root, 'ui/src'), /\.(tsx?|mjs)$/), ...await walk(path.join(root, 'src'), /\.mjs$/)];
  const corpus = [...Object.values(errorMessages), ...await Promise.all(sources.map(read))].join('\n');
  const missing = [];
  for (const name of guideFiles) {
    for (const match of (await read(guidePaths.get(name))).matchAll(/“([^”]{12,})”/g)) {
      const quoted = match[1].replace(/[.…]+$/, '');
      if (!corpus.includes(quoted)) missing.push(`${name}: ${quoted}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('a referência do MCP e o guia do Claude citam todas as ferramentas', async () => {
  const reference = await read(path.join(docs, 'referencia/mcp.md')), guide = await read(guidePaths.get('claude-ferramentas.md'));
  assert.ok(reference.includes(`Lista das ${tools.length} ferramentas`));
  for (const { name } of tools) for (const text of [reference, guide]) assert.ok(text.includes(`\`${name}\``), name);
});

const contractDocs = [guidePaths.get('arquivo-do-projeto.md'), guidePaths.get('propriedades-do-arquivo.md'), guidePaths.get('exemplos-de-projetos.md'), path.join(docs, 'referencia/contrato-do-projeto.md'), path.join(docs, 'arquitetura/contrato-do-projeto.md')];

for (const file of contractDocs) {
  test(`exemplos de contrato em ${path.relative(docs, file)} valem pelo contrato real`, async () => {
    const blocks = [...(await read(file)).matchAll(/```json\n([\s\S]*?)```/g)].map(match => match[1]);
    assert.ok(blocks.length > 0, 'sem exemplo JSON');
    for (const block of blocks.filter(text => text.includes('"schemaVersion"'))) assert.doesNotThrow(() => parseProjectContract(block), block.slice(0, 80));
  });
}

test('a referência da CLI cita todos os comandos da ajuda real', async () => {
  const commands = [...new Set(CLI_HELP.split('\n').map(line => /^ {2}([a-z]+(?: (?!--)[a-z][a-z-]*)?)(?= |$)/.exec(line)?.[1]).filter(Boolean))];
  assert.ok(commands.length >= 18, commands.join(', '));
  const reference = await read(path.join(docs, 'referencia/cli.md'));
  assert.deepEqual(commands.filter(command => !reference.includes(`\`${command}`)), []);
});

test('a referência IPC lista exatamente os canais permitidos', async () => {
  const documented = [...(await read(path.join(docs, 'referencia/ipc.md'))).matchAll(/`([a-z]+\.[a-zA-Z]+)`/g)].map(match => match[1]).filter(name => !/^(window|runner)\./.test(name));
  assert.deepEqual([...new Set(documented)].sort(), [...channels].sort());
});
