import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink, access, readdir, readFile, utimes, rm, chmod } from 'node:fs/promises';
import path from 'node:path';
import { fixture, holdFolder } from '../../../../support/core/helpers.mjs';
import { autoClean } from '../../../../../src/contexts/housekeeping/application/cache/auto-clean.mjs';
import { pruneCache } from '../../../../../src/contexts/housekeeping/application/cache/cache-prune.mjs';
import { removeSessions } from '../../../../../src/contexts/housekeeping/application/sessions/remove-sessions.mjs';
import { sweepPrevious } from '../../../../../src/contexts/updates/application/updates.mjs';
import { execFileSync } from 'node:child_process';
import { sizeOf } from '../../../../../src/shared/files/disk/disk-size.mjs';

async function session(root, id, state, extra = {}) {
  const dir = path.join(root, 'sessions', id);
  await mkdir(path.join(dir, 'workspace'), { recursive: true }); await mkdir(path.join(dir, 'receipts'), { recursive: true });
  const value = { schemaVersion: 2, owner: 'mobile-runner', id, state, ...extra };
  await writeFile(path.join(dir, 'state.json'), JSON.stringify(value));
  await writeFile(path.join(dir, 'workspace', 'build.out'), 'x'.repeat(100)); await writeFile(path.join(dir, 'events.jsonl'), '{}\n');
  return dir;
}
const exists = file => access(file).then(() => true, () => false);

test('cache.prune frees stopped outputs and unreferenced deps but never live, uncertain or evidence data', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  const live = await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
  const uncertain = await session(root, '33333333-3333-4333-8333-333333333333', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  await holdFolder(t, uncertain);
  await mkdir(path.join(root, 'deps', 'livekey', 'node_modules'), { recursive: true }); await mkdir(path.join(root, 'deps', 'oldkey'), { recursive: true });
  await mkdir(path.join(root, 'deps', 'oldkey.tmp-1'), { recursive: true });
  await writeFile(path.join(root, 'deps', 'gonekey.install-error.log'), 'npm error');
  await symlink(path.join(root, 'deps', 'livekey', 'node_modules'), path.join(live, 'workspace', 'node_modules'));
  const first = await pruneCache({ root });
  assert.equal(await exists(path.join(root, 'deps', 'gonekey.install-error.log')), false, 'log de falha deixado por versão antiga é sobra');
  assert.equal(first.sessionsPruned, 1); assert.equal(first.skippedLive, 1); assert.equal(first.skippedUncertain, 1);
  assert.equal(await exists(path.join(stopped, 'workspace')), false); assert.equal(await exists(path.join(stopped, 'events.jsonl')), true);
  assert.equal(await exists(path.join(live, 'workspace')), true); assert.equal(await exists(path.join(uncertain, 'workspace')), true);
  assert.equal(await exists(path.join(root, 'deps', 'oldkey.tmp-1')), false); assert.equal(await exists(path.join(root, 'deps', 'oldkey')), true);
  await pruneCache({ root, groups: ['dependencies'] });
  assert.equal(await exists(path.join(root, 'deps', 'oldkey')), false); assert.equal(await exists(path.join(root, 'deps', 'livekey')), true);
});

test('trava de dependências deixada por processo que caiu não impede a limpeza; a de processo vivo, sim', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'deps', 'oldkey'), { recursive: true });
  const lock = path.join(root, 'deps', '.lock');
  await writeFile(lock, '999999');
  await pruneCache({ root, groups: ['dependencies'] });
  assert.equal(await exists(path.join(root, 'deps', 'oldkey')), false);
  await mkdir(path.join(root, 'deps', 'other'), { recursive: true });
  await writeFile(lock, JSON.stringify({ pid: process.pid }));
  await pruneCache({ root, groups: ['dependencies'] });
  assert.equal(await exists(path.join(root, 'deps', 'other')), true);
});

test('excluir sessões apaga só as encerradas escolhidas; viva e incerta ficam', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  const failed = await session(root, '44444444-4444-4444-8444-444444444444', 'FAILED');
  const other = await session(root, '55555555-5555-4555-8555-555555555555', 'STOPPED');
  const live = await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
  const uncertain = await session(root, '33333333-3333-4333-8333-333333333333', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  await holdFolder(t, uncertain);
  const ids = [stopped, failed, live, uncertain].map(dir => path.basename(dir));
  const result = await removeSessions({ root, sessionIds: [...ids, '66666666-6666-4666-8666-666666666666'] });
  assert.deepEqual(result.removed.sort(), [ids[0], ids[1]].sort());
  assert.deepEqual(result.kept.sort((a, b) => a.id.localeCompare(b.id)), [{ id: ids[2], reason: 'LIVE' }, { id: ids[3], reason: 'UNCERTAIN' }].sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual([await exists(stopped), await exists(failed), await exists(other), await exists(live), await exists(uncertain)], [false, false, true, true, true]);
});

test('retenção de artefatos mantém só o binário mais recente por projeto e todo recibo', async t => {
  const root = await fixture(t);
  const make = async (session, builtAt) => {
    const directory = path.join(root, 'artifacts', session);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'app.apk'), 'x'.repeat(10));
    await writeFile(path.join(directory, 'screen.png'), 'png');
    await writeFile(path.join(directory, 'receipt.json'), JSON.stringify({ file: path.join(directory, 'app.apk'), repositoryId: 'r', platform: 'android', builtAt }));
  };
  await make('old', '2026-01-01'); await make('reused', '2026-01-02'); await make('new', '2026-01-03');
  await mkdir(path.join(root, 'build-cache'));
  await writeFile(path.join(root, 'build-cache', 'k.json'), JSON.stringify({ receipt: { file: path.join(root, 'artifacts/reused/app.apk') } }));
  const result = await pruneCache({ root, groups: ['artifacts'] });
  assert.equal(result.artifactsPruned, 2, 'o registro de reaproveitamento de um binário antigo não o prende');
  for (const pruned of ['old', 'reused']) assert.deepEqual((await readdir(path.join(root, 'artifacts', pruned))).sort(), ['receipt.json', 'screen.png']);
  assert.ok((await readdir(path.join(root, 'artifacts/new'))).includes('app.apk'));
  assert.deepEqual(await readdir(path.join(root, 'build-cache')), []);
});

test('retenção por idade tira só cache de dependências sem uso recente e binário antigo; o mais novo e o em uso ficam', async t => {
  const root = await fixture(t), day = 86400000;
  const cache = async (key, ageDays) => {
    const directory = path.join(root, 'deps', key);
    await mkdir(directory, { recursive: true });
    const marker = path.join(directory, '.complete');
    await writeFile(marker, '');
    const when = new Date(Date.now() - ageDays * day);
    await utimes(marker, when, when);
  };
  await cache('stale', 40); await cache('recent', 2);
  const artifact = async (session, ageDays) => {
    const directory = path.join(root, 'artifacts', session);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'app.apk'), 'x');
    await writeFile(path.join(directory, 'receipt.json'), JSON.stringify({ file: path.join(directory, 'app.apk'), repositoryId: 'r', platform: 'android', builtAt: new Date(Date.now() - ageDays * day).toISOString() }));
  };
  await artifact('ancient', 60); await artifact('week', 7); await artifact('latest', 1);
  const result = await pruneCache({ root, maxAgeDays: 30 });
  assert.equal(result.dependencyCachesPruned, 1);
  assert.equal(await exists(path.join(root, 'deps', 'stale')), false); assert.equal(await exists(path.join(root, 'deps', 'recent')), true);
  assert.equal(result.artifactsPruned, 1);
  assert.equal(await exists(path.join(root, 'artifacts/ancient/app.apk')), false);
  assert.equal(await exists(path.join(root, 'artifacts/week/app.apk')), true); assert.equal(await exists(path.join(root, 'artifacts/latest/app.apk')), true);
  assert.equal((await pruneCache({ root })).dependencyCachesPruned, 0, 'sem política, cache completo não sai');
  await cache('stale2', 40);
  await session(root, '44444444-4444-4444-8444-444444444444', 'STARTING');
  assert.equal((await pruneCache({ root, maxAgeDays: 30 })).dependencyCachesPruned, 0, 'com sessão iniciando, nada sai por idade');
  await cache('stale2', 40);
  await session(root, '44444444-4444-4444-8444-444444444444', 'STARTING');
  assert.equal((await pruneCache({ root, maxAgeDays: 30 })).dependencyCachesPruned, 0, 'com sessão iniciando, nada sai por idade');
});

test('a poda não apaga o cache que uma instalação ou um reaproveitamento segura pelo deps/.lock', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'deps', 'taken'), { recursive: true });
  const marker = path.join(root, 'deps', 'taken', '.complete');
  await writeFile(marker, '');
  const old = new Date(Date.now() - 40 * 86400000);
  await utimes(marker, old, old);
  const lock = path.join(root, 'deps', '.lock');
  await writeFile(lock, '', { flag: 'wx' });
  const during = await pruneCache({ root, maxAgeDays: 30, groups: ['dependencies'] });
  assert.equal(during.dependencyCachesPruned, 0);
  assert.equal(await exists(path.join(root, 'deps', 'taken')), true);
  assert.equal(await exists(lock), true, 'o lock de quem estava usando continua com ele');
  await rm(lock);
  assert.equal((await pruneCache({ root, maxAgeDays: 30 })).dependencyCachesPruned, 1);
  assert.equal(await exists(lock), false, 'a poda solta o lock ao terminar');
});

test('um reaproveitamento que liga durante a poda é visto: o cache ligado a sessão viva fica', async t => {
  const root = await fixture(t);
  const live = await session(root, '55555555-5555-4555-8555-555555555555', 'RUNNING');
  await mkdir(path.join(root, 'deps', 'linked', 'node_modules'), { recursive: true });
  const marker = path.join(root, 'deps', 'linked', '.complete');
  await writeFile(marker, '');
  const old = new Date(Date.now() - 90 * 86400000);
  await utimes(marker, old, old);
  await symlink(path.join(root, 'deps', 'linked', 'node_modules'), path.join(live, 'workspace', 'node_modules'));
  assert.equal((await pruneCache({ root, maxAgeDays: 30 })).dependencyCachesPruned, 0);
  assert.equal(await exists(path.join(root, 'deps', 'linked')), true);
});

test('cache.estimate (dryRun) conta o que seria liberado e não apaga nada', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  await mkdir(path.join(root, 'deps', 'oldkey'), { recursive: true });
  await writeFile(path.join(root, 'deps', 'oldkey', 'pkg'), 'y'.repeat(50));
  const estimate = await pruneCache({ root, groups: ['sessions', 'dependencies'], dryRun: true });
  // Space on disk, not nominal bytes: what deleting actually gives back (block-rounded).
  assert.ok(estimate.bytesFreed >= 150); assert.equal(estimate.sessionsPruned, 1); assert.equal(estimate.dependencyCachesPruned, 1);
  assert.equal(await exists(path.join(stopped, 'workspace', 'build.out')), true);
  assert.equal(await exists(path.join(root, 'deps', 'oldkey', 'pkg')), true);
  assert.equal(await exists(path.join(root, 'deps', '.lock')), false);
  const real = await pruneCache({ root, groups: ['sessions', 'dependencies'] });
  assert.equal(real.bytesFreed, estimate.bytesFreed);
});

test('a estimativa separa o que seria apagado por grupo e a soma bate com o total', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  await writeFile(path.join(stopped, 'workspace', 'codigo.bin'), Buffer.alloc(3000));
  await mkdir(path.join(root, 'deps', 'oldkey'), { recursive: true });
  await writeFile(path.join(root, 'deps', 'oldkey', 'pacote.bin'), Buffer.alloc(5000));
  const sem = await pruneCache({ root, dryRun: true, groups: ['sessions', 'artifacts'] });
  assert.ok(sem.groups.sessions.freed >= 3000); assert.equal(sem.groups.dependencies, undefined); assert.equal(sem.bytesFreed, sem.groups.sessions.freed + sem.groups.artifacts.freed);
  const com = await pruneCache({ root, dryRun: true, groups: ['sessions', 'artifacts', 'dependencies'] });
  assert.ok(com.groups.dependencies.freed >= 5000); assert.equal(com.bytesFreed, com.groups.sessions.freed + com.groups.artifacts.freed + com.groups.dependencies.freed);
  assert.equal(await exists(path.join(stopped, 'workspace', 'codigo.bin')), true);
});

/** Gives an entry (and what it holds) an old modification time: a leftover is something nobody touched for a while. */
const agedAt = async (root, ...relatives) => { const old = new Date(Date.now() - 3 * 3600000); for (const relative of relatives) await utimes(path.join(root, relative), old, old); };

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' };
const gitIn = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe', env: gitEnv });
async function gitFixture(root) {
  const origin = path.join(root, 'origin');
  await mkdir(origin, { recursive: true }); gitIn(origin, 'init', '-b', 'main'); await writeFile(path.join(origin, 'a.txt'), 'a'); gitIn(origin, 'add', '.'); gitIn(origin, 'commit', '-m', 'um');
  return { git: gitIn, origin };
}
/** Clean Live Reload copies, registered in the catalog, one per id. */
async function copiesFixture(root, ids) {
  const { origin } = await gitFixture(root);
  const catalog = [];
  const copy = id => path.join(root, 'working-copies', id);
  for (const id of ids) {
    await mkdir(path.dirname(copy(id)), { recursive: true });
    execFileSync('git', ['clone', origin, copy(id)], { stdio: 'pipe' });
    catalog.push({ id, checkoutPath: origin, defaultBranch: 'main', addedAt: '2026-01-01T00:00:00.000Z', workingCopy: copy(id) });
  }
  return { copy, catalog, origin };
}

const folderOf = async (root, relative, bytes = 4000) => {
  await mkdir(path.join(root, relative), { recursive: true });
  await writeFile(path.join(root, relative, 'dado.bin'), Buffer.alloc(bytes));
};
const FOLDER_CASES = { installerCaches: ['npm-cache', 'pnpm-store'], gitCache: ['git-cache/repo'], nodeRuntimes: ['runtimes/v22.1.0'], androidSdk: ['toolchains/android-sdk'], jdks: ['toolchains/jdk-21'], iosTools: ['toolchains/cocoapods', 'toolchains/wda'] };

for (const [group, folders] of Object.entries(FOLDER_CASES)) {
  test(`grupo ${group}: dryRun mede sem apagar, a limpeza real apaga só as pastas do grupo e a sessão em andamento o segura`, async t => {
    const root = await fixture(t);
    for (const folder of folders) await folderOf(root, folder);
    await folderOf(root, 'evidence/dia'); await folderOf(root, 'toolchains/outra-coisa');
    await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
    const busy = await pruneCache({ root, groups: [group] });
    assert.equal(busy.groups[group].blocked, 'live-session'); assert.equal(busy.groups[group].freed, 0); assert.equal(busy.bytesFreed, 0);
    for (const folder of folders) assert.equal(await exists(path.join(root, folder)), true);
    await rm(path.join(root, 'sessions'), { recursive: true });
    const estimate = await pruneCache({ root, groups: [group], dryRun: true });
    assert.ok(estimate.groups[group].bytes >= 4000 * folders.length); assert.equal(estimate.groups[group].freed, estimate.groups[group].bytes);
    for (const folder of folders) assert.equal(await exists(path.join(root, folder)), true);
    const real = await pruneCache({ root, groups: [group] });
    assert.equal(real.groups[group].freed, estimate.groups[group].freed); assert.equal(real.bytesFreed, estimate.groups[group].freed); assert.deepEqual(real.failed, []);
    for (const folder of folders) assert.equal(await exists(path.join(root, folder)), false);
    assert.equal(await exists(path.join(root, 'evidence/dia/dado.bin')), true); assert.equal(await exists(path.join(root, 'toolchains/outra-coisa/dado.bin')), true);
  });
}

test('as sobras de atualização em previous/ saem na limpeza, sem sobrar pasta', async t => {
  const root = await fixture(t);
  await folderOf(root, 'previous/Runner.app.discard-1796145860517'); await folderOf(root, 'previous/Runner.app.swap');
  const old = new Date(Date.now() - 3600000);
  for (const name of ['Runner.app.discard-1796145860517', 'Runner.app.swap']) await utimes(path.join(root, 'previous', name), old, old);
  const estimate = await pruneCache({ root, groups: ['oldVersions'], dryRun: true });
  assert.ok(estimate.groups.oldVersions.freed >= 8000); assert.equal(await exists(path.join(root, 'previous/Runner.app.swap')), true);
  const real = await pruneCache({ root, groups: ['oldVersions'] });
  assert.equal(real.groups.oldVersions.freed, estimate.groups.oldVersions.freed); assert.deepEqual(real.failed, []);
  assert.deepEqual(await readdir(path.join(root, 'previous')), []);
});

test('uma sobra recente pode ser de uma atualização em andamento: a limpeza espera, a varredura da própria atualização não', async t => {
  const root = await fixture(t);
  await folderOf(root, 'previous/Runner.app.swap');
  assert.deepEqual((await pruneCache({ root, groups: ['oldVersions'] })).groups.oldVersions, { bytes: 0, freed: 0 });
  assert.equal(await exists(path.join(root, 'previous/Runner.app.swap')), true);
  assert.deepEqual((await sweepPrevious({ root })).left, []);
  assert.equal(await exists(path.join(root, 'previous/Runner.app.swap')), false);
});

test('sobra cuja remoção o sistema nega fica registrada com o código e é varrida na vez seguinte', async t => {
  const root = await fixture(t);
  await folderOf(root, 'previous/Runner.app.discard-1');
  const denied = async () => { throw Object.assign(new Error('negado'), { code: 'EPERM' }); };
  const first = await sweepPrevious({ root, remove: denied });
  assert.deepEqual(first.left, [{ name: 'Runner.app.discard-1', code: 'EPERM' }]); assert.equal(first.bytes, 0); assert.ok(first.leftBytes >= 4000);
  assert.equal(await exists(path.join(root, 'previous/Runner.app.discard-1')), true);
  const second = await sweepPrevious({ root });
  assert.deepEqual(second.left, []); assert.ok(second.bytes >= 4000);
  assert.deepEqual(await readdir(path.join(root, 'previous')), []);
});

test('pasta de um grupo que o sistema não deixa apagar volta em failed com o código e o que ficou', async t => {
  const root = await fixture(t);
  await folderOf(root, 'git-cache/repo', 5000);
  await chmod(path.join(root, 'git-cache/repo'), 0o500);
  const result = await pruneCache({ root, groups: ['gitCache'] });
  await chmod(path.join(root, 'git-cache/repo'), 0o700);
  if (process.getuid?.() === 0) return t.skip('root ignora permissões');
  assert.equal(result.failed.length, 1); assert.equal(result.failed[0].group, 'gitCache'); assert.equal(result.failed[0].name, 'git-cache'); assert.match(result.failed[0].code, /^E[A-Z]+$/);
  assert.ok(result.groups.gitCache.freed < result.groups.gitCache.bytes);
});

const appArtifact = async (root, id, builtAt) => {
  const directory = path.join(root, 'artifacts', id);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'app.apk'), 'x'.repeat(10));
  await writeFile(path.join(directory, 'receipt.json'), JSON.stringify({ file: path.join(directory, 'app.apk'), repositoryId: 'r', platform: 'android', builtAt }));
};
const leftover = async (root, name) => { await folderOf(root, `previous/${name}`); const old = new Date(Date.now() - 3600000); await utimes(path.join(root, 'previous', name), old, old); };

test('limpeza automática tira sobras de atualização, apps antigos e cópias de sessões paradas; fica o app mais recente e os registros', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  await leftover(root, 'Runner.app.discard-1'); await leftover(root, 'Runner.app.swap');
  await appArtifact(root, 'old', '2026-01-01'); await appArtifact(root, 'new', '2026-01-03');
  const failures = [];
  await autoClean({ root, onFailure: error => failures.push(error) });
  assert.deepEqual(failures, []);
  assert.deepEqual(await readdir(path.join(root, 'previous')), []);
  assert.equal(await exists(path.join(root, 'artifacts/old/app.apk')), false); assert.equal(await exists(path.join(root, 'artifacts/old/receipt.json')), true);
  assert.equal(await exists(path.join(root, 'artifacts/new/app.apk')), true);
  assert.equal(await exists(path.join(stopped, 'workspace')), false); assert.equal(await exists(path.join(stopped, 'events.jsonl')), true);
});

test('limpeza automática tira instalação interrompida e log de falha antigo, mas mantém todo cache de dependências completo, mesmo sem uso há meses', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'deps', 'oldkey', 'node_modules'), { recursive: true });
  await writeFile(path.join(root, 'deps', 'oldkey', '.complete'), '');
  const months = new Date(Date.now() - 120 * 86400000);
  await utimes(path.join(root, 'deps', 'oldkey', '.complete'), months, months);
  await mkdir(path.join(root, 'deps', 'oldkey.tmp-1'), { recursive: true });
  await writeFile(path.join(root, 'deps', 'gonekey.install-error.log'), 'npm error');
  const failures = [];
  await autoClean({ root, onFailure: error => failures.push(error) });
  assert.deepEqual(failures, []);
  assert.deepEqual(await readdir(path.join(root, 'deps')), ['oldkey']);
});

test('limpeza automática com sessão em andamento não toca a sessão nem os apps, e ainda limpa o que é seguro', async t => {
  const root = await fixture(t);
  const live = await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  await appArtifact(root, 'old', '2026-01-01'); await appArtifact(root, 'new', '2026-01-03');
  await appArtifact(root, '22222222-2222-4222-8222-222222222222', '2026-01-02'); await appArtifact(root, 'recent', new Date(Date.now() - 3600000).toISOString());
  await leftover(root, 'Runner.app.discard-1');
  await autoClean({ root, onFailure: () => {} });
  assert.equal(await exists(path.join(live, 'workspace', 'build.out')), true);
  assert.equal(await exists(path.join(root, 'artifacts/old/app.apk')), false, 'o app antigo de outra sessão sai mesmo com sessão rodando');
  assert.equal(await exists(path.join(root, 'artifacts/22222222-2222-4222-8222-222222222222/app.apk')), true, 'o app da sessão que roda fica');
  assert.equal(await exists(path.join(root, 'artifacts/recent/app.apk')), true, 'o app feito há pouco pode ser de uma instalação em andamento');
  assert.equal(await exists(path.join(stopped, 'workspace')), false);
  assert.deepEqual(await readdir(path.join(root, 'previous')), []);
});

test('falha na limpeza automática é registrada e não propaga', async t => {
  const root = await fixture(t);
  await folderOf(root, 'previous/Runner.app.swap/Contents'); await leftover(root, 'Runner.app.swap');
  await chmod(path.join(root, 'previous/Runner.app.swap/Contents'), 0o500);
  const failures = [];
  try { await assert.doesNotReject(autoClean({ root, onFailure: error => failures.push(error.code) })); }
  finally { await chmod(path.join(root, 'previous/Runner.app.swap/Contents'), 0o700); }
  assert.deepEqual(failures, ['EACCES']);
  await assert.doesNotReject(autoClean({ root: path.join(root, 'nao-existe', 'x'), onFailure: error => failures.push(error.code) }));
});

test('sessão sem identidade gravada e sem processo na pasta é lida de novo: a limpeza apaga a cópia; com processo na pasta, fica', async t => {
  const root = await fixture(t);
  const orphan = await session(root, '77777777-7777-4777-8777-777777777777', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  const running = await session(root, '88888888-8888-4888-8888-888888888888', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  await holdFolder(t, running);
  const estimate = await pruneCache({ root, dryRun: true });
  assert.deepEqual(estimate.blockedBy.map(item => item.id), ['88888888-8888-4888-8888-888888888888']);
  assert.equal(await exists(path.join(orphan, 'workspace')), true, 'a estimativa não apaga nem grava');
  const result = await pruneCache({ root });
  assert.equal(result.sessionsPruned, 1); assert.equal(result.skippedUncertain, 1);
  assert.equal(await exists(path.join(orphan, 'workspace')), false);
  assert.equal(await exists(path.join(running, 'workspace')), true);
  assert.equal(JSON.parse(await readFile(path.join(orphan, 'state.json'), 'utf8')).reason, 'PROCESS_EXITED');
});

test('Registros e gravações: a limpeza apaga as sessões encerradas pelo mesmo código de excluir e deixa a em andamento e a incerta', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  const failed = await session(root, '44444444-4444-4444-8444-444444444444', 'FAILED');
  const live = await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
  const uncertain = await session(root, '33333333-3333-4333-8333-333333333333', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  await holdFolder(t, uncertain);
  const estimate = await pruneCache({ root, groups: ['sessionRecords'], dryRun: true });
  assert.ok(estimate.groups.sessionRecords.freed > 0 && estimate.groups.sessionRecords.freed < estimate.groups.sessionRecords.bytes);
  assert.equal(await exists(stopped), true);
  const real = await pruneCache({ root, groups: ['sessionRecords'] });
  assert.equal(real.groups.sessionRecords.freed, estimate.groups.sessionRecords.freed); assert.equal(real.bytesFreed, estimate.groups.sessionRecords.freed);
  assert.equal(await exists(stopped), false); assert.equal(await exists(failed), false);
  assert.equal(await exists(live), true); assert.equal(await exists(uncertain), true);
});

test('Cópias do Live Reload: saem as sem alterações; ficam, nomeadas, as com alterações suas, sem push e as em uso por sessão', async t => {
  const root = await fixture(t);
  const { execFileSync } = await import('node:child_process');
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' } });
  const origin = path.join(root, 'origin');
  await mkdir(origin, { recursive: true }); git(origin, 'init', '-b', 'main'); await writeFile(path.join(origin, 'a.txt'), 'a'); git(origin, 'add', '.'); git(origin, 'commit', '-m', 'um');
  const catalog = [];
  for (const id of ['limpa', 'suja', 'sem-push', 'em-uso']) {
    const copy = path.join(root, 'working-copies', id);
    await mkdir(path.dirname(copy), { recursive: true });
    execFileSync('git', ['clone', origin, copy], { stdio: 'pipe' });
    catalog.push({ id, checkoutPath: origin, defaultBranch: 'main', addedAt: '2026-01-01T00:00:00.000Z', workingCopy: copy });
  }
  await writeFile(path.join(root, 'working-copies', 'suja', 'novo.txt'), 'meu');
  await writeFile(path.join(root, 'working-copies', 'sem-push', 'b.txt'), 'b'); git(path.join(root, 'working-copies', 'sem-push'), 'add', '.'); git(path.join(root, 'working-copies', 'sem-push'), 'commit', '-m', 'local');
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: catalog }));
  await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING', { repositoryId: 'em-uso' });
  const estimate = await pruneCache({ root, groups: ['workingCopies'], dryRun: true });
  assert.deepEqual(estimate.kept.map(item => [item.repositoryId, item.reason]).sort(), [['em-uso', 'LIVE'], ['sem-push', 'UNSAVED'], ['suja', 'UNSAVED']]);
  assert.equal(await exists(path.join(root, 'working-copies', 'limpa')), true);
  const real = await pruneCache({ root, groups: ['workingCopies'] });
  assert.equal(real.groups.workingCopies.freed, estimate.groups.workingCopies.freed); assert.ok(real.groups.workingCopies.freed > 0);
  assert.equal(await exists(path.join(root, 'working-copies', 'limpa')), false);
  for (const id of ['suja', 'sem-push', 'em-uso']) assert.equal(await exists(path.join(root, 'working-copies', id)), true, id);
  const after = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8')).repositories;
  assert.equal(after.find(item => item.id === 'limpa').workingCopy, undefined); assert.ok(after.find(item => item.id === 'suja').workingCopy);
});

test('a limpeza automática apaga cópias sem alterações de projetos que não estão mais cadastrados e pastas temporárias esquecidas, só as velhas e só sem sessão em andamento; cópia com alterações ou que o git não lê fica', async t => {
  const root = await fixture(t);
  const { copy, catalog } = await copiesFixture(root, ['cadastrado']);
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: catalog }));
  for (const folder of ['working-copies/removido', 'working-copies/recente', 'working-copies/sujo', 'tmp/mirror-velho', 'tmp/push-recente']) await folderOf(root, folder, 1000);
  execFileSync('git', ['clone', '-q', path.join(root, 'origin'), path.join(root, 'working-copies/removido-limpo')], { stdio: 'pipe' });
  gitIn(path.join(root, 'working-copies/sujo'), 'init', '-q');
  await agedAt(root, copy('cadastrado').slice(root.length + 1), 'working-copies/removido', 'working-copies/removido-limpo', 'working-copies/sujo', 'tmp/mirror-velho');
  const live = await session(root, '55555555-5555-4555-8555-555555555555', 'RUNNING', { repositoryId: 'cadastrado' });
  await holdFolder(t, live);
  await autoClean({ root, onFailure: () => {} });
  assert.equal(await exists(path.join(root, 'working-copies/removido-limpo')), true, 'com sessão em andamento nada é varrido');
  await rm(path.join(root, 'sessions'), { recursive: true, force: true });
  await autoClean({ root, onFailure: () => {} });
  assert.equal(await exists(path.join(root, 'working-copies/removido-limpo')), false);
  assert.equal(await exists(path.join(root, 'tmp/mirror-velho')), false);
  for (const kept of [copy('cadastrado'), path.join(root, 'working-copies/recente'), path.join(root, 'working-copies/sujo'), path.join(root, 'working-copies/removido'), path.join(root, 'tmp/push-recente')]) assert.equal(await exists(kept), true, kept);
});

test('a limpeza automática apaga sozinha o espelho Git de projeto que não está mais cadastrado, só o velho; o de projeto cadastrado, o recente e o de uma sessão em andamento ficam', async t => {
  const root = await fixture(t);
  const { catalog } = await copiesFixture(root, ['cadastrado']);
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: catalog }));
  for (const folder of ['git-cache/cadastrado', 'git-cache/removido', 'git-cache/removido-recente', 'git-cache/removido-em-uso']) await folderOf(root, folder, 1000);
  await agedAt(root, 'git-cache/cadastrado', 'git-cache/removido', 'git-cache/removido-em-uso');
  const live = await session(root, '66666666-6666-4666-8666-666666666666', 'RUNNING', { repositoryId: 'removido-em-uso' });
  await holdFolder(t, live);
  await autoClean({ root, onFailure: () => {} });
  assert.equal(await exists(path.join(root, 'git-cache/removido')), false, 'o espelho órfão sai mesmo com outra sessão em andamento');
  for (const kept of ['git-cache/cadastrado', 'git-cache/removido-recente', 'git-cache/removido-em-uso']) assert.equal(await exists(path.join(root, kept)), true, kept);
  await rm(path.join(root, 'catalog.json'));
  await agedAt(root, 'git-cache/cadastrado');
  await rm(path.join(root, 'sessions'), { recursive: true, force: true });
  await autoClean({ root, onFailure: () => {} });
  assert.equal(await exists(path.join(root, 'git-cache/cadastrado')), true, 'sem catálogo legível nada é julgado sobra');
});

test('instalação de app ou de ferramenta em andamento segura os grupos de toolchain, como uma sessão em andamento', async t => {
  const root = await fixture(t);
  for (const folder of ['toolchains/android-sdk', 'toolchains/jdk-21', 'toolchains/cocoapods', 'toolchains/wda']) await folderOf(root, folder, 4000);
  const groups = ['androidSdk', 'jdks', 'iosTools'];
  const held = await pruneCache({ root, groups, working: async () => true });
  assert.equal(held.installing, true); assert.equal(held.bytesFreed, 0);
  for (const id of groups) assert.equal(held.groups[id].blocked, 'live-session', id);
  assert.equal(await exists(path.join(root, 'toolchains/android-sdk')), true);
  const free = await pruneCache({ root, groups, working: async () => false });
  assert.equal(free.installing, false);
  assert.equal(await exists(path.join(root, 'toolchains/android-sdk')), false);
});

test('Cópia de Live Reload: sessão que falhou sem confirmar que parou (FAILED incerto) ainda segura a cópia; encerrada de verdade não', async t => {
  const root = await fixture(t);
  const { copy, catalog } = await copiesFixture(root, ['incerta', 'parada']);
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: catalog }));
  const uncertain = await session(root, '33333333-3333-4333-8333-333333333333', 'FAILED', { reason: 'PROCESS_STOP_FAILED', repositoryId: 'incerta' });
  await holdFolder(t, uncertain);
  await session(root, '44444444-4444-4444-8444-444444444444', 'STOPPED', { repositoryId: 'parada' });
  const estimate = await pruneCache({ root, groups: ['workingCopies'], dryRun: true });
  assert.deepEqual(estimate.kept.map(item => [item.repositoryId, item.reason]), [['incerta', 'LIVE']]);
  await pruneCache({ root, groups: ['workingCopies'] });
  assert.equal(await exists(copy('incerta')), true); assert.equal(await exists(copy('parada')), false);
});

test('hasUnsavedWork vê também o stash e o commit feito com o HEAD solto', async t => {
  const root = await fixture(t);
  const { git, origin } = await gitFixture(root);
  const clone = path.join(root, 'clone');
  execFileSync('git', ['clone', origin, clone], { stdio: 'pipe' });
  const inClone = (...args) => git(clone, ...args);
  const { hasUnsavedWork } = await import('../../../../../src/contexts/source/infrastructure/git/working-copy/git-checkout-state.mjs');
  assert.equal(await hasUnsavedWork(clone), false);
  await writeFile(path.join(clone, 'a.txt'), 'mudou'); inClone('stash');
  assert.equal(await hasUnsavedWork(clone), true, 'só o stash guarda o trabalho');
  inClone('stash', 'drop');
  assert.equal(await hasUnsavedWork(clone), false);
  inClone('checkout', '--detach');
  await writeFile(path.join(clone, 'solto.txt'), 'x'); inClone('add', '.'); inClone('commit', '-m', 'solto');
  inClone('branch', '-D', 'main');
  assert.equal(await hasUnsavedWork(clone), true, 'commit num HEAD solto que nenhum remoto tem');
});

test('cópia que o sistema não deixa remover vai para failed, as outras saem e o que foi liberado continua contado', { skip: process.getuid?.() === 0 ? 'root ignora permissões' : false }, async t => {
  const root = await fixture(t);
  const { catalog } = await copiesFixture(root, ['a', 'b']);
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: catalog }));
  await chmod(path.join(root, 'working-copies'), 0o555);
  let real;
  try { real = await pruneCache({ root, groups: ['workingCopies'] }); } finally { await chmod(path.join(root, 'working-copies'), 0o755); }
  assert.equal(real.failed.length, 2);
  assert.deepEqual(real.failed.map(item => item.group), ['workingCopies', 'workingCopies']);
  assert.ok(real.failed.every(item => ['EACCES', 'EPERM'].includes(item.code)));
  assert.equal(real.groups.workingCopies.freed, 0);
});

test('Registros e as cópias da mesma sessão juntos: sem contar bytes em dobro, e a limpeza das cópias vem antes da exclusão', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  await writeFile(path.join(stopped, 'workspace', 'codigo.bin'), Buffer.alloc(4000));
  const total = await sizeOf(stopped);
  const estimate = await pruneCache({ root, groups: ['sessions', 'sessionRecords'], dryRun: true });
  assert.equal(estimate.groups.sessions.freed + estimate.groups.sessionRecords.freed, total, 'cada byte conta uma vez');
  const real = await pruneCache({ root, groups: ['sessions', 'sessionRecords'] });
  assert.equal(real.groups.sessions.freed + real.groups.sessionRecords.freed, total);
  assert.equal(real.bytesFreed, total);
  assert.equal(await exists(stopped), false);
});

test('Registros usa a exclusão que o núcleo passa (a mesma de excluir sessão) para as encerradas e as incertas, e conta só o que ela removeu', async t => {
  const root = await fixture(t);
  const stopped = await session(root, '11111111-1111-4111-8111-111111111111', 'STOPPED');
  const uncertain = await session(root, '33333333-3333-4333-8333-333333333333', 'FAILED', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' });
  await holdFolder(t, uncertain);
  const live = await session(root, '22222222-2222-4222-8222-222222222222', 'RUNNING');
  const asked = [];
  const real = await pruneCache({ root, groups: ['sessionRecords'], removeRecords: async ids => { asked.push([...ids].sort()); return { removed: ['11111111-1111-4111-8111-111111111111'] }; } });
  assert.deepEqual(asked, [['11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333']]);
  assert.ok(real.groups.sessionRecords.freed > 0);
  assert.equal(await exists(live), true); assert.equal(await exists(stopped), true, 'a exclusão passada decide o que sai');
});

test('o emulador que o Runner criou entra no Android: é medido e apagado; o emulador da pessoa fica, e nada sai com um emulador ligado', async t => {
  const root = await fixture(t), avdHome = path.join(root, '..', `avd-${path.basename(root)}`);
  t.after(() => rm(avdHome, { recursive: true, force: true }));
  for (const name of ['mobile-runner-36', 'Pixel_da_pessoa']) {
    await mkdir(path.join(avdHome, `${name}.avd`), { recursive: true });
    await writeFile(path.join(avdHome, `${name}.avd`, 'userdata.img'), Buffer.alloc(4096));
    await writeFile(path.join(avdHome, `${name}.ini`), `path=${path.join(avdHome, `${name}.avd`)}\n`);
  }
  await mkdir(path.join(root, 'toolchains/android-sdk'), { recursive: true });
  await writeFile(path.join(root, 'toolchains/android-sdk/x'), Buffer.alloc(4096));
  const { runnerAvds } = await import('../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs');
  const avds = running => () => runnerAvds({ avdHome, isEmulator: async () => running, platform: 'darwin' });
  await writeFile(path.join(avdHome, 'mobile-runner-36.avd', 'hardware-qemu.ini.lock'), '4242');
  const held = await pruneCache({ root, groups: ['androidSdk', 'androidEmulator'], avds: avds(true) });
  assert.equal(held.groups.androidEmulator.blocked, 'in-use');
  assert.equal(held.groups.androidSdk.blocked, 'in-use', 'o SDK não sai de baixo de um emulador ligado');
  assert.ok(await exists(path.join(avdHome, 'mobile-runner-36.avd')));
  const estimate = await pruneCache({ root, groups: ['androidEmulator'], dryRun: true, avds: avds(false) });
  assert.ok(estimate.groups.androidEmulator.freed > 0);
  const done = await pruneCache({ root, groups: ['androidSdk', 'androidEmulator'], avds: avds(false) });
  assert.ok(done.groups.androidEmulator.freed > 0);
  assert.equal(await exists(path.join(avdHome, 'mobile-runner-36.avd')), false);
  assert.equal(await exists(path.join(avdHome, 'mobile-runner-36.ini')), false);
  assert.ok(await exists(path.join(avdHome, 'Pixel_da_pessoa.avd')), 'emulador da pessoa fica');
});

test('um ponteiro de emulador editado para fora da pasta de emuladores não é seguido', async t => {
  const root = await fixture(t), avdHome = path.join(root, 'avd'), outside = path.join(root, 'fora');
  await mkdir(avdHome, { recursive: true }); await mkdir(outside, { recursive: true });
  await writeFile(path.join(avdHome, 'mobile-runner-36.ini'), `path=${outside}\n`);
  const { runnerAvds } = await import('../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs');
  const [avd] = await runnerAvds({ avdHome, platform: 'darwin' });
  assert.deepEqual(avd.paths, [path.join(avdHome, 'mobile-runner-36.avd'), path.join(avdHome, 'mobile-runner-36.ini')]);
});
