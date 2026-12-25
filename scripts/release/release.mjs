#!/usr/bin/env node
// Publica uma versão: valida, gera notas, cria commit "release: vX.Y.Z" e tag anotada, e envia ao remoto.
// Uso: npm run release [-- --minor | --major] [-- --dry-run] [-- --skip-tests]
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compareVersions } from '../../src/contexts/updates/application/updates.mjs';
import { syncCopiloto } from '../build/sync-copiloto.mjs';
import { resolveBinary } from '../../src/shared/process/execution/resolve-binary.mjs';

export const NOTES_FILE = 'release-notes.md';
const SECTIONS = ['Novidades', 'Correções'];
const MAX_ITEM = 160;

/**
 * Release notes written for the people who use the Runner, from NOTES_FILE: only `### Novidades` / `### Correções` headings and short
 * `- ` items (one change each, product language). Commit subjects are for developers and never become notes. Returns the problems found.
 */
export function releaseNotes(version, text, date = new Date().toISOString().slice(0, 10)) {
  const problems = [], sections = [];
  for (const line of text.split('\n').map(value => value.trimEnd()).filter(Boolean)) {
    const heading = /^### (.+)$/.exec(line);
    if (heading) { if (!SECTIONS.includes(heading[1])) problems.push(`título "${heading[1]}": use ${SECTIONS.join(' ou ')}`); else sections.push({ title: heading[1], items: [] }); continue; }
    const item = /^- (.+)$/.exec(line);
    if (!item || !sections.length) { problems.push(`linha fora do formato: "${line.slice(0, 60)}"`); continue; }
    if (item[1].length > MAX_ITEM) problems.push(`item com mais de ${MAX_ITEM} caracteres: "${item[1].slice(0, 60)}…"`);
    sections.at(-1).items.push(item[1]);
  }
  if (!sections.some(section => section.items.length)) problems.push('nenhum item');
  const body = sections.filter(section => section.items.length).map(section => `### ${section.title}\n${section.items.map(item => `- ${item}`).join('\n')}`).join('\n\n');
  return { notes: `## v${version} — ${date}\n\n${body}\n`, problems };
}

export function bump(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number);
  return kind === 'major' ? `${major + 1}.0.0` : kind === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const say = message => console.log(`==> ${message}`);
const stop = message => { console.error(`\nNada foi publicado: ${message}`); process.exit(1); };

/** The branches this release moves. It lands on this branch and on main together: main always carries the latest version. */
function checkBranch(git) {
  if (git('status', '--porcelain')) stop('há alterações não commitadas. Faça commit ou descarte antes de publicar.');
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'HEAD') stop('o checkout não está em uma branch.');
  try { git('fetch', '--quiet', '--tags', 'origin'); } catch { stop('não foi possível falar com o remoto "origin" (VPN/credenciais Git).'); }
  const targets = [...new Set([branch, 'main'])];
  for (const target of targets) {
    let behind = 0;
    try { behind = Number(git('rev-list', '--count', `HEAD..origin/${target}`)); } catch { if (target === 'main') stop('o remoto não tem a branch main.'); }
    if (behind) stop(`a branch está ${behind} commit(s) atrás de origin/${target}: traga essas alterações antes (git pull origin ${target}).`);
  }
  return targets;
}

/** The last version published and how many commits came after it. */
function commitsSinceTag(git) {
  const tags = git('tag', '--list', 'v*', '--merged', 'HEAD').split('\n').map(tag => tag.slice(1)).filter(tag => /^\d+\.\d+\.\d+$/.test(tag)).sort(compareVersions);
  const lastTag = tags.at(-1);
  const subjects = git('log', '--format=%s', ...(lastTag ? [`v${lastTag}..HEAD`] : ['HEAD'])).split('\n').filter(Boolean);
  if (!subjects.filter(subject => !/^release:/.test(subject)).length) stop(`não há commits novos desde v${lastTag}.`);
  return { lastTag, commits: subjects.length };
}

function readNotes() {
  let text;
  try { text = readFileSync(path.join(root, NOTES_FILE), 'utf8'); } catch { stop(`escreva ${NOTES_FILE} com o que muda para quem usa (### Novidades / ### Correções e itens "- " curtos) e faça commit dele.`); }
  const { problems } = releaseNotes('0.0.0', text);
  if (problems.length) stop(`${NOTES_FILE}: ${problems.join('; ')}.`);
  return text;
}

/** `screens` builds, photographs every screen and refuses the release when one has something cut, squeezed or out of the window. */
function runGates(npmBin, gates) {
  for (const script of gates) {
    say(`npm run ${script}`);
    if (spawnSync(npmBin, ['run', script], { cwd: root, stdio: 'inherit', shell: false }).status !== 0) stop(`"npm run ${script}" falhou. Corrija e rode de novo.`);
  }
}

const readJson = name => JSON.parse(readFileSync(path.join(root, name), 'utf8'));
const writeJson = (name, value) => writeFileSync(path.join(root, name), `${JSON.stringify(value, null, 2)}\n`);

/** Every file that says the version. */
function writeVersion(version, notes) {
  writeJson('package.json', { ...readJson('package.json'), version });
  const lock = readJson('package-lock.json');
  lock.version = version;
  if (lock.packages?.['']) lock.packages[''].version = version;
  writeJson('package-lock.json', lock);
  syncCopiloto({ write: true, base: root });
  const changelogFile = path.join(root, 'CHANGELOG.md');
  let changelog = '';
  try { changelog = readFileSync(changelogFile, 'utf8').replace(/^# Novidades do Mobile Runner\n+/, ''); } catch { /* First release creates it. */ }
  writeFileSync(changelogFile, `# Novidades do Mobile Runner\n\n${notes}\n${changelog}`);
}

function publish(git, version, notes, targets) {
  // The notes now live in the CHANGELOG and the tag: the file goes with the release commit, ready for the next version's.
  git('rm', '--quiet', NOTES_FILE);
  git('add', 'package.json', 'package-lock.json', 'CHANGELOG.md', 'copiloto/.claude-plugin');
  git('commit', '--quiet', '-m', `release: v${version}`);
  // verbatim: the default cleanup would drop the "###" headings as comments.
  git('tag', '--annotate', '--cleanup=verbatim', '-m', notes, `v${version}`);
  say('Enviando commit e tag');
  const refs = targets.map(target => `HEAD:refs/heads/${target}`);
  try { git('push', '--atomic', 'origin', ...refs, `refs/tags/v${version}`); }
  catch (error) { stop(`o push falhou (${String(error.stderr ?? '').trim().split('\n').at(-1)}). O commit e a tag v${version} ficaram só nesta máquina: corrija e rode git push --atomic origin ${refs.join(' ')} refs/tags/v${version}.`); }
}

async function main(argv) {
  const [gitBin, npmBin] = [await resolveBinary('git'), await resolveBinary('npm')];
  const kind = argv.includes('--major') ? 'major' : argv.includes('--minor') ? 'minor' : 'patch';
  const git = (...args) => execFileSync(gitBin, ['-C', root, ...args], { encoding: 'utf8', shell: false, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  say('Conferindo a branch');
  const targets = checkBranch(git);
  const { lastTag, commits } = commitsSinceTag(git);
  const notesText = readNotes();
  runGates(npmBin, argv.includes('--skip-tests') ? ['typecheck', 'screens'] : ['typecheck', 'test', 'screens']);

  const current = readJson('package.json').version;
  const base = lastTag && compareVersions(lastTag, current) > 0 ? lastTag : current;
  const version = bump(base, kind);
  const { notes } = releaseNotes(version, notesText);
  say(`Versão ${base} -> ${version} (${kind}), ${commits} commit(s) desde ${lastTag ? `v${lastTag}` : 'o início'}`);
  console.log(`\n${notes}`);
  if (argv.includes('--dry-run')) {
    console.log(`[dry-run] Faria: package.json/package-lock.json -> ${version}; CHANGELOG.md; remove ${NOTES_FILE}; commit "release: v${version}"; tag anotada v${version}; git push --atomic origin ${targets.join(' ')} v${version}.`);
    return;
  }

  writeVersion(version, notes);
  publish(git, version, notes, targets);
  say(`Publicado v${version}. Quem tiver o app instalado verá a atualização ao abrir ou em até 1 dia.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
