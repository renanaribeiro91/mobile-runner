// @ts-check
import { createHash } from 'node:crypto';
import { execFile } from '../../../shared/process/child.mjs';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { typescript } from '../../../shared/text/typescript.mjs';
import { windowsChildEnv } from '../../toolchain/infrastructure/toolchains.mjs';

const exec = promisify(execFile);
const hash = value => createHash('sha256').update(value).digest('hex');
const RUNNER_SOURCE_PATHS = ['electron', 'src', 'ui', 'package.json', 'package-lock.json'];

export function gitBlobFact(content, repoSha, relativePath, consumer) {
  const lines = content.length ? content.split(/\r?\n/).length - (content.endsWith('\n') ? 1 : 0) : 0;
  return { repoSha, relativePath, range: lines ? [1, lines] : null, extractor: 'git-blob',
    observed: hash(content), confidence: 'source', consumer, impact: 'plan-invalidating' };
}

async function git(root, args) {
  const result = await exec(await resolveBinary('git'), ['-C', root, ...args], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 20000,
    env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  });
  return result.stdout;
}

const archiveHashes = new Map();
const sourceHashes = new Map();
async function sourceKey(root) {
  const [head, files, gitPaths] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...RUNNER_SOURCE_PATHS]),
    git(root, ['rev-parse', '--git-path', 'index', '--git-path', 'config', '--git-path', 'info/attributes']),
  ]);
  const names = [...new Set([...files.split('\0'), ...gitPaths.trim().split('\n')].filter(Boolean))].sort();
  const entries = await Promise.all(names.map(async name => {
    try {
      const info = await lstat(path.join(root, name), { bigint: true });
      return [name, info.dev, info.ino, info.mode, info.size, info.mtimeNs, info.ctimeNs].join('\0');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return `${name}\0missing`;
      throw error;
    }
  }));
  return hash([head, ...entries].join('\0'));
}
export async function runnerSourceHash(root) {
  const archive = root.match(/^(.*?\.asar)(?:[\\/]|$)/)?.[1];
  let metadata;
  try {
    const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
    if(archive || pkg.name === '@mobile-runner/cli') {
      metadata=JSON.parse(await readFile(path.join(root,archive?'dist/provenance.json':'provenance.json'),'utf8'));
    }
  } catch(error) { if(error.code !== 'ENOENT' && !(archive && !process.versions.electron && error.code === 'ENOTDIR')) throw Object.assign(new Error(),{code:'PREFLIGHT_STALE'}); }
  if(metadata) {
    if(metadata.schemaVersion !== 1 || metadata.distributionType !== 'mobile-runner' || !/^[a-f0-9]{64}$/.test(metadata.runnerSourceHash??'')) throw Object.assign(new Error(),{code:'PREFLIGHT_STALE'});
    const digest=createHash('sha256').update(metadata.runnerSourceHash);
    const walk=async relative=>{
      const full=path.join(root,relative),info=await lstat(full);
      if(info.isSymbolicLink())throw Object.assign(new Error(),{code:'PREFLIGHT_STALE'});
      if(info.isDirectory()) { for(const name of (await readdir(full)).sort())await walk(path.posix.join(relative,name)); }
      else if(info.isFile())digest.update(relative).update('\0').update(hash(await readFile(full)));
      else throw Object.assign(new Error(),{code:'PREFLIGHT_STALE'});
    };
    for(const relative of ['src'])await walk(relative);
    return digest.digest('hex');
  }
  if (archive) {
    // In a packaged Electron app the source root is app.asar, not a Git checkout.
    // original-fs reads the physical archive rather than Electron's virtual directory.
    const fsImpl = process.versions.electron ? createRequire(import.meta.url)('original-fs') : null;
    try {
      // The installed archive does not change while the app runs: hash it once per size/mtime instead of on every plan.
      const info = fsImpl ? fsImpl.statSync(archive) : await stat(archive);
      const key = `${archive}\0${info.size}\0${info.mtimeMs}`;
      if (!archiveHashes.has(key)) {
        const digest = createHash('sha256');
        for await (const chunk of fsImpl ? fsImpl.createReadStream(archive) : createReadStream(archive)) digest.update(chunk);
        archiveHashes.set(key, digest.digest('hex'));
      }
      return archiveHashes.get(key);
    } catch { throw Object.assign(new Error(), { code: 'PREFLIGHT_STALE' }); }
  }
  try { await lstat(path.join(root, '.git')); }
  catch (error) { if (error.code === 'ENOENT') throw new RunnerError('RUNNER_SOURCE_UNVERIFIABLE'); throw error; }
  // Only the shipped sources (electron-builder files, ui/ instead of its dist/): tool state such as .omc/ is
  // rewritten by editors/agents and, without HOME, git does not apply the user's global excludes.
  const key = await sourceKey(root);
  const cached = sourceHashes.get(root);
  if (cached?.key === key) return cached.digest;
  const [headText, diff, untrackedText] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['diff', '--binary', 'HEAD', '--', ...RUNNER_SOURCE_PATHS]),
    git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...RUNNER_SOURCE_PATHS]),
  ]);
  const head = headText.trim();
  const untracked = untrackedText.split('\0').filter(Boolean).sort();
  const fingerprint = createHash('sha256').update(head).update('\0').update(diff);
  for (const name of untracked) {
    const file = path.join(root, name);
    if (!(await lstat(file)).isFile()) throw Object.assign(new Error(), { code: 'PREFLIGHT_STALE' });
    fingerprint.update('\0').update(name).update('\0').update(hash(await readFile(file)));
  }
  const digest = fingerprint.digest('hex');
  if (await sourceKey(root) === key) sourceHashes.set(root, { key, digest });
  return digest;
}

export async function runnerManifestEvidence(_root, manifest, dataRoot = dataDir) {
  if (manifest.kind === 'app') {
    const files = [`projects/${manifest.id}/manifest.json`, `projects/${manifest.id}/${manifest.configurationContractRef}`];
    return Promise.all(files.map(async relativePath => ({ relativePath,
      fileSha256: hash(await readFile(await ownedPath(dataRoot, relativePath, { existing: true }))) })));
  }
  // Only projects registered from inspection have a manifest to hash.
  throw Object.assign(new Error(), { code: 'MANIFEST_INVALID' });
}

export function packageEvidence(source, repoSha, relativePath = 'package.json') {
  const parsed = JSON.parse(source);
  const tree = typescript().parseJsonText(relativePath, source);
  const root = tree.statements[0]?.expression;
  const property = (object, key) => object?.properties?.find(entry => entry.name?.text === key);
  const scripts = property(root, 'scripts')?.initializer;
  const fact = (entry, observed, extractor) => ({
    repoSha, relativePath,
    range: entry ? [tree.getLineAndCharacterOfPosition(entry.getStart(tree)).line + 1,
      tree.getLineAndCharacterOfPosition(entry.getEnd()).line + 1] : null,
    extractor, observed, confidence: 'source', consumer: 'preflight', impact: 'plan-invalidating',
  });
  return {
    fileSha256: hash(source),
    // Names of npm scripts that call a script absent from the same commit.
    brokenScripts: Object.entries(parsed.scripts ?? {}).filter(([, command]) =>
      typeof command !== 'string' || [...command.matchAll(/\bnpm run ([A-Za-z0-9:_-]+)/g)]
        .some(match => !Object.hasOwn(parsed.scripts, match[1]))).map(([name]) => name),
    facts: [fact(property(root, 'name'), parsed.name, 'package-json:name'),
      ...Object.entries(parsed.scripts ?? {}).map(([name, command]) =>
        fact(property(scripts, name), hash(command), `package-json:scripts.${name}`))],
  };
}
