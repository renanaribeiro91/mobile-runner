// @ts-check
import { access, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { detectVpnClient } from '../../../../shared/network/corporate-network.mjs';
import { proxyCredentialsIgnored } from '../../../../shared/network/system-proxy.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { listRepositories } from '../../../projects/application/registration/catalog.mjs';
import { readRevisionFile } from '../../../projects/application/contract/reading/revision-files.mjs';
import { getSettings } from '../../../settings/infrastructure/settings.mjs';
import { pingRegistry } from '../../../source/infrastructure/dependencies/registry/registry-ping.mjs';
import { projectRegistryConfig, readUserNpmrc, resolveRegistryUrl } from '../../../source/infrastructure/dependencies/registry/registry.mjs';
import { isPublicRegistryHost, registryFailure, registryWhat } from '../../../toolchain/domain/check-copy.mjs';
import { caFile, missingAuthority } from '../../../toolchain/infrastructure/environment/certificates/corporate-ca.mjs';

/** @param {{ pings: { url: string, result: any }[], vpn: any, authority?: { name: string, expiredAt?: string } | null }} input */
export function registryNetworkItem({ pings, vpn, authority = null }) {
  if (!pings.length) return null;
  const host = ping => new URL(ping.url).host;
  const item = (status, message, action, id = 'project-network') => ({
    id, status, message, what: registryWhat([...new Set(pings.map(host))].join(', ')),
    fix: { darwin: action, linux: action, win32: action },
  });
  const failed = pings.find(ping => ping.result.status !== 'ok' && !['REGISTRY_AUTH_MISSING', 'PROBE_UNAVAILABLE', 'PREFLIGHT_CANCELLED'].includes(ping.result.code));
  if (failed) {
    const target = host(failed);
    if (failed.result.tlsChainError) {
      // Trusting a certificate is the computer's (installed by IT), not the Runner's: say exactly which one is missing and who installs it.
      const expired = authority?.expiredAt ? `: a cópia instalada venceu em ${new Date(authority.expiredAt).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}` : '';
      return authority
        ? item('warn', `${target} usa um certificado emitido por “${authority.name}”, que este computador não reconhece${expired}.`, `Instale o certificado “${authority.name}” neste computador (numa empresa, quem fornece é a TI) e verifique de novo.`, 'corporate-ca')
        : item('warn', `${target} usa um certificado que este computador não reconhece.`, 'Instale neste computador o certificado usado por esse servidor (numa empresa, quem fornece é a TI) e verifique de novo.', 'corporate-ca');
    }
    if (isPublicRegistryHost(target) || failed.result.httpStatus) { const { message, action } = registryFailure(target, failed.result); return item('warn', message, action); }
    if (vpn?.tunnelDefaultRoute === true) return item('warn', `${target} não respondeu com a VPN ativa.`, 'Confira se essa VPN dá acesso a esse servidor e se o proxy do sistema está certo, e verifique de novo.');
    const { message, action } = registryFailure(target);
    return item('warn', message, action);
  }
  const auth = pings.find(ping => ping.result.code === 'REGISTRY_AUTH_MISSING');
  if (auth) return item('warn', `${host(auth)} respondeu, mas exige autenticação.`, 'Informe o token em Ajustes e verifique de novo.');
  const unavailable = pings.find(ping => ping.result.code === 'PROBE_UNAVAILABLE' || ping.result.code === 'PREFLIGHT_CANCELLED');
  if (unavailable) return item('warn', `Não foi possível verificar ${host(unavailable)}.`, 'O npm não abriu para fazer a conferência. Verifique de novo; se repetir, confira a linha do Node.');
  const hosts = [...new Set(pings.map(host))];
  return item('ok', `${hosts.length === 1 ? 'Acessível' : 'Acessíveis'}: ${hosts.join(', ')}.`, 'Nenhuma ação necessária.');
}

/**
 * npm from PATH, else the newest Node the Runner installed for a project: an app opened from the Dock has no shell PATH,
 * and a missing npm must not read as a network problem.
 */
export async function npmRuntime({ runtimeDir = path.join(dataDir, 'runtimes'), platform = process.platform, find = resolveBinary } = {}) {
  try {
    const npmExecutable = await find('npm');
    const npmCliPath = platform === 'win32' ? path.join(path.dirname(npmExecutable), 'node_modules/npm/bin/npm-cli.js') : await realpath(npmExecutable);
    await access(npmCliPath);
    return { nodePath: await find('node'), npmCliPath };
  } catch {}
  const versions = (await readdir(runtimeDir).catch(() => /** @type {string[]} */ ([]))).filter(name => /^v\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => b.slice(1).split('.').map(Number).reduce((order, part, i) => order || part - Number(a.slice(1).split('.')[i]), 0));
  for (const version of versions) {
    const root = path.join(runtimeDir, version);
    const nodePath = platform === 'win32' ? path.join(root, 'node.exe') : path.join(root, 'bin/node');
    const npmCliPath = platform === 'win32' ? path.join(root, 'node_modules/npm/bin/npm-cli.js') : path.join(root, 'lib/node_modules/npm/bin/npm-cli.js');
    if (await Promise.all([access(nodePath), access(npmCliPath)]).then(() => true, () => false)) return { nodePath, npmCliPath };
  }
  return null;
}

async function projectNetworkCheck(signal) {
  const repositories = await listRepositories();
  if (!repositories.length) return null;
  const [npmrc, settings] = await Promise.all([readUserNpmrc(), getSettings()]);
  const registries = new Set();
  // Only the servers the registered projects download from: a server no project uses is not this computer's problem here.
  const used = new Set();
  const projects = await Promise.all(repositories.map(async repository => {
    const root = repository.manifest.packageRoot ?? '.';
    const pkg = await readRevisionFile(repository.checkoutPath, 'HEAD', path.posix.join(root, 'package.json'), true).then(text => JSON.parse(text ?? '{}'), () => ({}));
    for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) for (const name of Object.keys(pkg?.[group] ?? {})) if (name.startsWith('@')) used.add(name.slice(0, name.indexOf('/')));
    // An unusable registry in one project is reported by that project's plan; it must not hide the others here.
    try { return projectRegistryConfig(await readRevisionFile(repository.checkoutPath, 'HEAD', path.posix.join(root, '.npmrc'), true)); }
    catch (error) { if (error?.code === 'CONFIG_INVALID') return null; throw error; }
  }));
  for (const project of projects.filter(Boolean)) {
    registries.add(resolveRegistryUrl({ npmrc, project, configured: settings.registryUrl }));
    for (const url of Object.values(project.scopes)) registries.add(resolveRegistryUrl({ project: { registry: url }, env: {} }));
  }
  for (const [key, url] of Object.entries(npmrc)) {
    const scope = /^(@[a-z0-9][\w.-]*):registry$/i.exec(key)?.[1];
    if (scope && used.has(scope)) registries.add(resolveRegistryUrl({ project: { registry: url }, env: {} }));
  }
  const vpnProbe = detectVpnClient();
  const node = await npmRuntime();
  // Without any npm the check cannot say anything true; each project's plan checks its own server when it runs.
  if (!node) return null;
  const trusted = await caFile();
  const env = trusted ? { ...process.env, NODE_EXTRA_CA_CERTS: trusted, npm_config_cafile: trusted } : process.env;
  const urls = [...registries];
  const pings = new Array(urls.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, urls.length) }, async () => {
    while (next < urls.length && !signal.aborted) {
      const index = next++;
      let result;
      try { result = await pingRegistry({ registryUrl: urls[index], node, npmrc, env, timeoutMs: 2500, signal }); }
      catch (error) { result = { status: 'blocked', code: error.code === 'PREFLIGHT_CANCELLED' ? 'PREFLIGHT_CANCELLED' : 'PROBE_UNAVAILABLE' }; }
      pings[index] = { url: urls[index], result };
    }
  }));
  const results = urls.map((url, i) => pings[i] ?? { url, result: { status: 'blocked', code: 'PREFLIGHT_CANCELLED' } });
  const untrusted = results.find(ping => ping.result.tlsChainError);
  const authority = untrusted ? await missingAuthority(new URL(untrusted.url).hostname) : null;
  return registryNetworkItem({ pings: results, vpn: await vpnProbe, authority });
}

export async function projectNetworkCheckBounded() {
  const controller = new AbortController();
  let timeout;
  const fallback = new Promise(resolve => {
    timeout = setTimeout(() => { controller.abort(); resolve({ id: 'project-network', status: 'warn', message: 'O diagnóstico de rede excedeu o tempo limite.', fix: { darwin: 'Verifique a rede e execute o diagnóstico novamente.', linux: 'Verifique a rede e execute o diagnóstico novamente.', win32: 'Verifique a rede e execute o diagnóstico novamente.' } }); }, 5300);
  });
  try { return await Promise.race([projectNetworkCheck(controller.signal), fallback]); }
  catch { return { id: 'project-network', status: 'warn', message: 'Não foi possível verificar o acesso ao registro npm dos projetos.', what: registryWhat(), fix: { darwin: 'Confira o registro npm e execute o diagnóstico novamente.', linux: 'Confira o registro npm e execute o diagnóstico novamente.', win32: 'Confira o registro npm e execute o diagnóstico novamente.' } }; }
  finally { clearTimeout(timeout); }
}

/** The computer's proxy (environment or macOS Network settings); silent when the machine has none. */
export function corporateProxyItem({ source, proxy, pac }, env = process.env) {
  const item = (status, message, action) => ({ id: 'proxy', status, message, fix: { darwin: action, linux: action, win32: action } });
  if (pac) {
    let host = 'endereço ilegível'; try { host = new URL(pac).host; } catch { /* keep the generic name */ }
    return item('warn', `Este computador usa proxy por configuração automática (PAC em ${host}), que o Runner não lê.`,
      'Se os downloads falharem, defina HTTPS_PROXY com o endereço do proxy (ex.: http://proxy.empresa:8080) antes de abrir o Runner; numa empresa, a TI informa qual é.');
  }
  if (!proxy) return null;
  return item('ok', `Proxy detectado: ${proxy} (${source === 'system' ? 'Configurações de Rede do macOS' : 'variável de ambiente'}). ${proxyCredentialsIgnored(env) ? 'npm e downloads usam esse proxy; o Gradle e o Android SDK não, porque ele tem usuário e senha.' : 'npm, Gradle e downloads usam o mesmo proxy.'}`, 'Nenhuma ação necessária.');
}
