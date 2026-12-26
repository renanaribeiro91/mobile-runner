// @ts-check
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { typescript } from '../../../../shared/text/diagnostics/typescript.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');

export function gitBlobFact(content, repoSha, relativePath, consumer) {
  const lines = content.length ? content.split(/\r?\n/).length - (content.endsWith('\n') ? 1 : 0) : 0;
  return { repoSha, relativePath, range: lines ? [1, lines] : null, extractor: 'git-blob',
    observed: hash(content), confidence: 'source', consumer, impact: 'plan-invalidating' };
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
