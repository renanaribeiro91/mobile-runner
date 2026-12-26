import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const temp = await mkdtemp(path.join(os.tmpdir(), 'runner-branch-'));
process.env.MR_DATA_DIR = path.join(temp, 'data');
await mkdir(process.env.MR_DATA_DIR, { recursive: true });
const { resolveBranchSource, inspectGitSource } = await import('../../../../../../src/contexts/source/infrastructure/git/sources/git-sources.mjs');
const { listGitRefs, findCommit } = await import('../../../../../../src/contexts/source/infrastructure/git/sources/git-refs.mjs');
const { resolveBinary } = await import('../../../../../../src/shared/process/execution/binary/resolve-binary.mjs');
const gitBin = await resolveBinary('git');
const sh = (cwd, ...args) => execFileSync(gitBin, ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
let counter = 0;
async function commit(cwd, message) {
  await writeFile(path.join(cwd, 'f.txt'), `${message}${counter++}`);
  sh(cwd, 'add', '.'); sh(cwd, '-c', 'user.name=Fixture', '-c', 'user.email=f@example.invalid', 'commit', '-m', message);
  return sh(cwd, 'rev-parse', 'HEAD');
}
// bare remote + the person's checkout + a second clone that pushes behind the checkout's back
async function scenario(name) {
  const dir = path.join(temp, name); await mkdir(dir);
  const remote = path.join(dir, 'remote.git'); sh(dir, 'init', '--bare', '-b', 'main', remote);
  const checkout = path.join(dir, 'checkout'); sh(dir, 'clone', remote, checkout);
  sh(checkout, 'config', 'user.name', 'Fixture');
  await commit(checkout, 'base'); sh(checkout, 'push', '-u', 'origin', 'main');
  const other = path.join(dir, 'other'); sh(dir, 'clone', remote, other);
  return { checkout, other };
}
test.after(() => rm(temp, { recursive: true, force: true }));

test('o remoto à frente vence; o local que contém o remoto vence e conta como ainda não enviado', async () => {
  const { checkout, other } = await scenario('ahead');
  const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
  const behind = await resolveBranchSource('ahead', checkout, 'main', { fetch: true });
  assert.equal(behind.sha, pushed); assert.equal(behind.resolution, 'remote'); assert.equal(behind.offline, false);
  assert.equal(behind.lastCommit.subject, 'remoto');
  sh(checkout, 'pull', '-q', 'origin', 'main');
  const mine = await commit(checkout, 'minha');
  const ahead = await resolveBranchSource('ahead', checkout, 'main', { fetch: true });
  assert.equal(ahead.sha, mine); assert.equal(ahead.resolution, 'local'); assert.equal(ahead.unpushed, true);
  assert.equal((await inspectGitSource('ahead', checkout, { 'source-mode': 'ref', 'ahead-ref': 'main' })).sha, mine);
});

test('local e remoto divergentes pedem escolha; prefer decide', async () => {
  const { checkout, other } = await scenario('diverged');
  const theirs = await commit(other, 'deles'); sh(other, 'push', 'origin', 'main');
  const mine = await commit(checkout, 'meu');
  const result = await resolveBranchSource('diverged', checkout, 'main', { fetch: true });
  assert.equal(result.resolution, 'diverged'); assert.equal(result.sha, mine); assert.equal(result.remoteSha, theirs); assert.deepEqual(result.split, { ahead: 1, behind: 1 });
  assert.equal((await resolveBranchSource('diverged', checkout, 'main', { prefer: 'remote' })).sha, theirs);
  const chosen = await resolveBranchSource('diverged', checkout, 'main', { prefer: 'local' });
  assert.equal(chosen.sha, mine); assert.equal(chosen.resolution, 'local');
});

test('sem rede usa o local e avisa; o checkout nunca recebe objetos do remoto', async () => {
  const { checkout, other } = await scenario('offline');
  const theirs = await commit(other, 'deles'); sh(other, 'push', 'origin', 'main');
  sh(checkout, 'remote', 'set-url', 'origin', path.join(temp, 'nao-existe.git'));
  const local = sh(checkout, 'rev-parse', 'HEAD');
  const result = await resolveBranchSource('offline', checkout, 'main', { fetch: true });
  assert.equal(result.sha, local); assert.equal(result.offline, true);
  sh(checkout, 'remote', 'set-url', 'origin', path.join(temp, 'offline', 'remote.git'));
  await resolveBranchSource('offline', checkout, 'main', { fetch: true });
  assert.throws(() => sh(checkout, 'cat-file', '-e', theirs));
});

test('remoto com credenciais na URL é buscado sem a senha em argv nem no disco do cache', async () => {
  const { checkout, other } = await scenario('credenciais');
  const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
  const remote = path.join(temp, 'credenciais', 'remote.git');
  sh(checkout, 'remote', 'set-url', 'origin', `file://${remote}`);
  const reachable = await resolveBranchSource('credenciais', checkout, 'main', { fetch: true });
  assert.equal(reachable.offline, false); assert.equal(reachable.sha, pushed);
  sh(checkout, 'remote', 'set-url', 'origin', 'https://pessoa:segredo@127.0.0.1:9/nao-existe.git');
  const result = await resolveBranchSource('credenciais', checkout, 'main', { fetch: true });
  assert.equal(result.offline, true); assert.equal(result.sha, pushed);
  const cache = path.join(process.env.MR_DATA_DIR, 'git-cache', 'credenciais');
  assert.ok(!readFileSync(path.join(cache, 'config'), 'utf8').includes('segredo'));
  assert.ok(!execFileSync(gitBin, ['-C', cache, 'config', '--list']).toString().includes('segredo'));
});

test('o fetch usa a configuração Git da pessoa (HOME), como no terminal: credencial e reescrita de endereço valem', async () => {
  const { checkout, other } = await scenario('gitconfig');
  const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
  const home = path.join(temp, 'pessoa'); await mkdir(home);
  // O endereço do origin não existe; só a reescrita do ~/.gitconfig da pessoa leva ao remoto de verdade.
  await writeFile(path.join(home, '.gitconfig'), `[url "file://${path.join(temp, 'gitconfig', 'remote.git')}"]\n\tinsteadOf = https://remoto.invalido/r.git\n`);
  sh(checkout, 'remote', 'set-url', 'origin', 'https://remoto.invalido/r.git');
  const previous = process.env.HOME;
  try {
    delete process.env.HOME;
    assert.equal((await resolveBranchSource('gitconfig', checkout, 'main', { fetch: true })).offline, true);
    process.env.HOME = home;
    const result = await resolveBranchSource('gitconfig', checkout, 'main', { fetch: true });
    assert.equal(result.offline, false); assert.equal(result.sha, pushed);
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

// O Git da Apple carrega o osxkeychain de um arquivo do Xcode mesmo com GIT_CONFIG_SYSTEM apontando para outro: com um HOME de teste ele fica esperando o chaveiro. A lista de helpers recomeça vazia.
const SEM_CHAVEIRO = '[credential]\n\thelper =\n';

// Servidor HTTP de Git que exige login, no lugar de um repositório HTTPS privado: só quem apresenta usuário e senha lê.
async function privateServer(root) {
  const backend = path.join(execFileSync(gitBin, ['--exec-path']).toString().trim(), 'git-http-backend');
  const seen = [];
  const server = createServer((request, response) => {
    seen.push(Boolean(request.headers.authorization));
    if (request.headers.authorization !== `Basic ${Buffer.from('ana:segredo').toString('base64')}`) { response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end(); return; }
    const [pathname, query = ''] = request.url.split('?');
    const cgi = spawn(backend, { env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', REQUEST_METHOD: request.method, PATH_INFO: pathname, QUERY_STRING: query, CONTENT_TYPE: request.headers['content-type'] ?? '', REMOTE_USER: 'ana', GIT_HTTP_MAX_REQUEST_BUFFER: '100M' } });
    request.pipe(cgi.stdin);
    let output = Buffer.alloc(0);
    cgi.stdout.on('data', chunk => { output = Buffer.concat([output, chunk]); });
    cgi.on('close', () => {
      const split = output.indexOf('\r\n\r\n');
      const headers = Object.fromEntries(output.subarray(0, split).toString().split('\r\n').map(line => line.split(/:\s*/, 2)));
      response.writeHead(Number(/^\d+/.exec(headers.Status ?? '200')[0]), Object.fromEntries(Object.entries(headers).filter(([key]) => key !== 'Status')));
      response.end(output.subarray(split + 4));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, seen, close: () => server.close() };
}

test('repositório HTTPS privado: o fetch usa o login do Git do sistema (credential helper), como no terminal, e sem ele diz que o login falhou', async () => {
  const { checkout, other } = await scenario('privado');
  const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
  const server = await privateServer(path.join(temp, 'privado'));
  const home = path.join(temp, 'pessoa-privada'); await mkdir(home);
  await writeFile(path.join(home, '.gitconfig'), `[url "http://127.0.0.1:${server.port}/"]\n\tinsteadOf = https://git.exemplo.invalido/\n`);
  sh(checkout, 'remote', 'set-url', 'origin', 'https://git.exemplo.invalido/remote.git');
  const system = path.join(temp, 'gitconfig-do-sistema');
  const previous = { HOME: process.env.HOME, GIT_CONFIG_SYSTEM: process.env.GIT_CONFIG_SYSTEM };
  try {
    process.env.HOME = home;
    process.env.GIT_CONFIG_SYSTEM = system;
    await writeFile(system, SEM_CHAVEIRO);
    const refused = await resolveBranchSource('privado', checkout, 'main', { fetch: true });
    assert.equal(refused.remoteProblem, 'denied', 'sem credencial o servidor recusa e o Runner diz que foi o login');
    await writeFile(system, SEM_CHAVEIRO + '[credential]\n\thelper = "!f() { echo username=ana; echo password=segredo; }; f"\n');
    const result = await resolveBranchSource('privado', checkout, 'main', { fetch: true });
    assert.equal(result.offline, false); assert.equal(result.sha, pushed); assert.equal(result.resolution, 'remote');
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    server.close();
  }
});

test('login por pasta (includeIf gitdir) vale: o Git da pessoa o resolve na pasta do projeto, não no cache do Runner', async () => {
  const { checkout, other } = await scenario('porpasta');
  const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
  const server = await privateServer(path.join(temp, 'porpasta'));
  const home = path.join(temp, 'pessoa-porpasta'); await mkdir(home);
  await writeFile(path.join(home, '.gitconfig-trabalho'), '[credential]\n\thelper = "!f() { echo username=ana; echo password=segredo; }; f"\n');
  await writeFile(path.join(home, '.gitconfig'), `[url "http://127.0.0.1:${server.port}/"]\n\tinsteadOf = https://git.exemplo.invalido/\n[includeIf "gitdir:${realpathSync(checkout)}/"]\n\tpath = ${path.join(home, '.gitconfig-trabalho')}\n`);
  sh(checkout, 'remote', 'set-url', 'origin', 'https://git.exemplo.invalido/remote.git');
  const previous = { HOME: process.env.HOME, GIT_CONFIG_SYSTEM: process.env.GIT_CONFIG_SYSTEM };
  try {
    process.env.HOME = home; process.env.GIT_CONFIG_SYSTEM = path.join(temp, 'vazio');
    await writeFile(process.env.GIT_CONFIG_SYSTEM, SEM_CHAVEIRO);
    const result = await resolveBranchSource('porpasta', checkout, 'main', { fetch: true });
    assert.equal(result.offline, false); assert.equal(result.sha, pushed);
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    server.close();
  }
});

test('endereço SSH no estilo scp, com ou sem .git, é um remoto válido: busca pelo Git da pessoa em vez de contar como sem rede', async () => {
  for (const [name, address] of [['scp-com-git', 'git@git.exemplo.invalido:time/app.git'], ['scp-sem-git', 'git@git.exemplo.invalido:time/app'], ['scp-outro-usuario', 'deploy-bot@git.exemplo.invalido:time/app']]) {
    const { checkout, other } = await scenario(name);
    const pushed = await commit(other, 'remoto'); sh(other, 'push', 'origin', 'main');
    const home = path.join(temp, `pessoa-${name}`); await mkdir(home);
    await writeFile(path.join(home, '.gitconfig'), `[url "file://${path.join(temp, name, 'remote.git')}"]\n\tinsteadOf = ${address}\n`);
    sh(checkout, 'remote', 'set-url', 'origin', address);
    const previous = process.env.HOME;
    try {
      process.env.HOME = home;
      const result = await resolveBranchSource(name, checkout, 'main', { fetch: true });
      assert.equal(result.offline, false, address); assert.equal(result.sha, pushed);
    } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
  }
});

test('branch só local com o remoto respondendo não é "sem acesso": usa a local sem avisar', async () => {
  const { checkout } = await scenario('so-local');
  sh(checkout, 'checkout', '-q', '-b', 'feat/so-local'); const mine = await commit(checkout, 'minha');
  const result = await resolveBranchSource('so-local', checkout, 'feat/so-local', { fetch: true });
  assert.equal(result.offline, false); assert.equal(result.sha, mine); assert.equal(result.resolution, 'local');
});

test('lista branches e tags por data, a atual marcada, e acha um commit pelo código', async () => {
  const { checkout } = await scenario('list');
  sh(checkout, 'checkout', '-q', '-b', 'feat/nova'); const sha = await commit(checkout, 'nova');
  sh(checkout, 'tag', 'v1');
  const refs = await listGitRefs(checkout);
  assert.deepEqual(refs.branches.map(branch => branch.name), ['feat/nova', 'main']);
  assert.equal(refs.current.name, 'feat/nova'); assert.equal(refs.current.unpushed, true); assert.equal(refs.current.dirty, false);
  assert.equal(refs.branches[1].unpushed, false); assert.deepEqual(refs.tags.map(tag => tag.name), ['v1']);
  assert.equal((await findCommit(checkout, sha.slice(0, 8))).subject, 'nova');
  assert.equal(await findCommit(checkout, 'abcdef1'), null);
  assert.equal(await findCommit(checkout, 'main'), null);
});

test('a lista de branches ordena pelo instante do commit, não pelo texto com fuso', async () => {
  const { checkout } = await scenario('zones');
  const dated = (branch, date) => {
    sh(checkout, 'checkout', '-q', '-b', branch, 'main');
    writeFileSync(path.join(checkout, 'f.txt'), branch);
    sh(checkout, 'add', '.');
    execFileSync(gitBin, ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=f@example.invalid', 'commit', '-m', branch], { env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date }, stdio: 'ignore' });
  };
  dated('cedo-utc', '2026-01-01T10:00:00+00:00');
  dated('tarde-oeste', '2026-01-01T09:00:00-05:00');
  const names = (await listGitRefs(checkout)).branches.map(branch => branch.name);
  assert.ok(names.indexOf('tarde-oeste') < names.indexOf('cedo-utc'));
});

test('o que o checkout já tem da branch entra no cache do Runner pelo disco antes do servidor, para o servidor mandar só o que é novo', async () => {
  const { checkout } = await scenario('seed');
  sh(checkout, 'checkout', '-q', '-b', 'feat/seed');
  const mine = await commit(checkout, 'só no checkout');
  sh(checkout, 'remote', 'set-url', 'origin', path.join(temp, 'seed', 'gone.git'));
  await resolveBranchSource('seed', checkout, 'feat/seed', { fetch: true });
  const cache = path.join(process.env.MR_DATA_DIR, 'git-cache', 'seed');
  assert.equal(sh(cache, 'cat-file', '-t', mine), 'commit');
});
