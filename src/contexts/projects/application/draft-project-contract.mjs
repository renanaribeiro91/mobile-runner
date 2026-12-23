import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { discoverNodeVersion } from './discover-node-version.mjs';
import { PROJECT_CONTRACT_FILE, formatProjectContract, parseProjectContract, reservedProblem } from './project-contract.mjs';

const FEDERATION_FILES = ['webpack.config.js', 'webpack.config.cjs', 'webpack.config.mjs', 'webpack.config.ts', 'federation.config.js', 'federation.config.mjs', 'federation.config.json'];
const FEDERATION = /ModuleFederationPlugin|withModuleFederationPlugin|withNativeFederation|withFederation/;
const DRAFT_FILE_LIMIT = 256 * 1024;
const environmentId = name => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 31) || null;
const MANIFEST_FILES = ['federation.manifest.json', 'src/assets/federation.manifest.json', 'public/federation.manifest.json', 'public/assets/federation.manifest.json'];
const MAX_REMOTE_INPUTS = 16;

/** Names of the remotes the app loads: a `remotes` map, `loadRemoteModule` calls, or a federation manifest. */
async function consumedRemoteNames(config, readText) {
  const names = new Set();
  for (const [, body] of config.matchAll(/\bremotes\s*:\s*\{([^}]*)\}/g)) for (const [, key] of body.matchAll(/(?:^|,)\s*['"]?([A-Za-z_$][\w$-]*)['"]?\s*:/g)) names.add(key);
  for (const [, name] of config.matchAll(/loadRemoteModule\(\s*(?:\{[^}]*?remoteName\s*:\s*)?['"]([\w$-]+)['"]/g)) names.add(name);
  for (const file of MANIFEST_FILES) {
    try { for (const key of Object.keys(JSON.parse(await readText(file) ?? 'null') ?? {})) if (/^[A-Za-z_$][\w$-]*$/.test(key)) names.add(key); } catch { /* not a manifest */ }
  }
  return [...names].slice(0, MAX_REMOTE_INPUTS);
}

/**
 * Suggests a .mobile-runner.json from what inspection found, for the person to review and save.
 * Never written by this function. Returns the contract and notes on what still needs a human decision.
 */
export async function draftProjectContract(checkoutPath, { inspect, app: appName } = {}) {
  const { inspectRepositoryPath } = await import('./inspect-projects.mjs');
  const report = await (inspect ?? inspectRepositoryPath)(checkoutPath, 'HEAD');
  const app = (appName ? report.apps?.find(item => item.name === appName) : null) ?? report.apps?.[0];
  if (!app) throw new RunnerError('ADAPTER_NOT_INSTALLED');
  const checkout = await realpath(checkoutPath);
  const root = path.join(checkout, app.packageRoot ?? '.');
  // The draft reads the working tree: only regular files inside the checkout, small, never through a symlink or FIFO.
  const readText = async (name, base = root) => {
    try {
      const file = path.join(base, name), info = await lstat(file);
      if (!info.isFile() || info.size > DRAFT_FILE_LIMIT) return null;
      const real = await realpath(file);
      return real.startsWith(checkout + path.sep) ? await readFile(real, 'utf8') : null;
    } catch { return null; }
  };
  let scripts = {};
  try { scripts = JSON.parse(await readText('package.json') ?? '{}').scripts ?? {}; } catch { /* invalid package.json: no script to suggest */ }
  const notes = [];
  if (!appName && report.apps.length > 1) notes.push(`O repositório tem ${report.apps.length} apps; o rascunho é de "${app.name}". Use o app certo e gere de novo se for outro.`);

  const start = ['start:local', 'runner:start', 'start', 'serve', 'dev'].find(name => Object.hasOwn(scripts, name));
  const port = Number(/(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/.exec(scripts[start] ?? '')?.[1]);
  const web = start ? { scripts: [start], ...(port >= 1024 && port <= 65535 ? { port } : {}) } : null;
  if (!start) notes.push('O package.json não tem script de início: crie um (start, serve ou dev) e escolha-o em cada ambiente.');
  else if (!web.port) notes.push('Se o script de início usa uma porta fixa, declare "port"; para o Runner escolher a porta, passe ${PORT} em "args".');
  const native = platform => app.capabilities?.[platform] === 'STRUCTURE_VERIFIED' && Object.hasOwn(scripts, 'build') ? { scripts: ['build'] } : null;
  const [android, ios] = [native('android'), native('ios')];
  if ((android || ios)) notes.push('Os ambientes nativos rodam o script "build" antes do build do Runner: troque pelo script de cada ambiente, se houver.');

  // Environments: exact Android flavors when there are any, else the app's own Angular configurations.
  const flavors = (app.native?.android?.flavors ?? []).map(flavor => flavor.name ?? flavor);
  const sources = flavors.length ? flavors : (app.angularConfigurations ?? []);
  const environments = {};
  for (const name of sources) {
    const id = environmentId(name);
    if (!id || ['web', 'android', 'ios', 'default'].includes(id) || environments[id]) continue;
    if (Object.keys(environments).length >= 32) { notes.push('Há mais de 32 ambientes possíveis: só os 32 primeiros foram incluídos.'); break; }
    environments[id] = { name: name.slice(0, 60), ...(web ? { web } : {}), ...(android ? { android } : {}), ...(ios ? { ios } : {}) };
  }
  if (!Object.keys(environments).length) { environments.dev = { name: 'Desenvolvimento', ...(web ? { web } : {}), ...(android ? { android } : {}), ...(ios ? { ios } : {}) }; notes.push('Nenhum ambiente encontrado: revise "environments".'); }
  if (environments.ci) notes.push('O ambiente "ci" veio das configurações do Angular; remova-o se não for um ambiente que se roda no Runner.');

  const contract = { schemaVersion: 3, environments };
  const federation = (await Promise.all(FEDERATION_FILES.map(name => readText(name)))).find(text => text && FEDERATION.test(text));
  if (federation) {
    const label = `remote:${environmentId(app.packageName ?? app.name) ?? 'app'}`;
    if (/\bexposes\s*:/.test(federation)) {
      contract.provides = { name: label, path: '/remoteEntry.js' };
      notes.push(`Expõe módulos (federation): confira o nome e o caminho do remoteEntry em provides.`);
    }
    const consumed = await consumedRemoteNames(federation, readText);
    if (consumed.length || /\bremotes\s*:|loadRemoteModule\(/.test(federation) || !/\bexposes\s*:/.test(federation)) {
      contract.requires = (consumed.length ? consumed : [null]).map(name => name
        ? { name: `remote:${environmentId(name) ?? 'nome'}`, variable: `MFE_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL` }
        : { name: 'remote:nome', variable: 'REMOTE_URL' })
        .filter((item, index, all) => all.findIndex(other => other.name === item.name) === index);
      notes.push('Consome remotes (federation): confira o nome de cada item de requires com o provides do remote e faça o app ler a variável (o nome pode ser o que o projeto já usa).');
    }
  }
  const names = [...new Set([...(await readText('.env.example') ?? '').matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]{1,80})[ \t]*=/gm)].map(match => match[1]))]
    .filter(name => !reservedProblem(name) && !(contract.requires ?? []).some(item => item.variable === name)).slice(0, 256);
  if (names.length) {
    contract.variables = names.map(name => ({ name }));
    notes.push('Variáveis vieram do .env.example: marque "optional" e limite "environments" onde couber.');
  }
  const declaresNode = app.nodeEngine || (app.evidence ?? []).some(fact => ['.nvmrc', '.node-version'].some(name => fact.relativePath === path.posix.join(app.packageRoot ?? '.', name)));
  if (!declaresNode) {
    // Without a declaration in the project itself, the best hint is the Node its own tool files, CI or Dockerfile already use.
    const workflowNames = (await readdir(path.join(checkout, '.github/workflows')).catch(() => [])).map(name => `.github/workflows/${name}`);
    const found = await discoverNodeVersion(name => readText(name, checkout), { packageRoot: app.packageRoot ?? '.', files: workflowNames });
    if (found) { contract.node = found.version; notes.push(`"node" veio de ${found.source}: confira se é a versão que o app usa.`); }
    if (!contract.node) {
      contract.node = process.versions.node.split('.')[0];
      notes.push(`O projeto não declara Node e nenhuma imagem node foi achada no CI: "node" é o major usado pelo Runner (${contract.node}). Revise.`);
    }
  }
  parseProjectContract(JSON.stringify(contract));
  return { contract: JSON.parse(formatProjectContract(contract)), notes, file: path.posix.join(app.packageRoot ?? '.', PROJECT_CONTRACT_FILE) };
}
