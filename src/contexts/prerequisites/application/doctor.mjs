// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import { access, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveBinary, spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { readUserNpmrc, resolveRegistryUrl, registryAuthStatus, projectRegistryConfig, pingRegistry, vaultTokenApplies } from '../../source/infrastructure/registry.mjs';
import { detectVpnClient } from '../../../shared/network/corporate-network.mjs';
import { getSettings } from '../../settings/infrastructure/settings.mjs';
import { prerequisiteFor, prerequisiteLink } from './prerequisite-catalog.mjs';
import { checkAcceleration } from '../../toolchain/infrastructure/acceleration.mjs';
import { avdImageSdk, compatibleAvd } from '../../devices/infrastructure/android/avd.mjs';
import { androidSdks, hostAvdArchitecture } from '../../toolchain/infrastructure/android-sdk.mjs';
import { forgetToolProbes, javaProbe } from '../../toolchain/infrastructure/tool-probes.mjs';
import { XCODE_PROBLEMS, probeXcode } from '../../toolchain/infrastructure/xcode.mjs';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { installedJdk, javaHomeMajor } from '../../toolchain/infrastructure/jdk.mjs';
import { listRepositories } from '../../projects/application/catalog.mjs';
import { readRevisionFile } from '../../projects/application/revision-files.mjs';
import { nodeMirror } from '../../toolchain/infrastructure/node-runtime.mjs';
import { hasIosRuntime, javaBinary, refreshToolSearchDirs, toolSearchDirs } from '../../toolchain/infrastructure/toolchains.mjs';
import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { caFile, missingAuthority } from '../../toolchain/infrastructure/corporate-ca.mjs';
import { findSdkManager } from '../../toolchain/infrastructure/sdkmanager.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/login-env.mjs';
import { diskVerdict, isPublicRegistryHost, registryFailure, registryWhat, whatOf } from '../../toolchain/domain/check-copy.mjs';

const exec = promisify(execFile);
const fix = { darwin: 'Abra Ajustes no Mobile Runner.', win32: 'Abra Ajustes no Mobile Runner.', linux: 'Abra Ajustes no Mobile Runner.' };
const fixes = {
  git: { darwin: 'Use o botão desta linha: o Mac abre o instalador da Apple.', win32: 'Instale Git para Windows.', linux: 'Instale Git pelo gerenciador de pacotes.' },
  jdk: { darwin: 'Use o botão desta linha para instalar o Java.', win32: 'Use o botão desta linha para instalar o Java.', linux: 'Use o botão desta linha para instalar o Java.' },
  adb: { darwin: 'Use o botão desta linha para instalar o Android SDK.', win32: 'Use o botão desta linha para instalar o Android SDK.', linux: 'Use o botão desta linha para instalar o Android SDK.' },
  emulator: { darwin: 'Instale o emulador Android e crie um AVD.', win32: 'Instale o emulador Android e crie um AVD.', linux: 'Instale o emulador Android e crie um AVD.' },
  xcode: { darwin: 'Instale o Xcode e conclua a configuração inicial.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  cocoapods: { darwin: 'Use o botão desta linha para instalar o CocoaPods.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  simctl: { darwin: 'Instale um runtime iOS no Xcode.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  unzip: { darwin: 'Não aplicável.', win32: 'Não aplicável.', linux: 'Instale unzip pelo gerenciador de pacotes.' },
};

const macFixes = {
  git: 'Use o botão desta linha: o Mac abre o instalador da Apple e o Runner confere de novo ao terminar.',
  jdk: 'Use o botão desta linha: o Runner instala o Java que o projeto pede.',
  sdk: 'Use o botão desta linha: o Runner instala o Android SDK.',
  'sdk-tools': 'Use o botão Atualizar: o Runner adiciona as ferramentas de linha de comando ao seu Android SDK, sem mexer no resto.',
  adb: 'Use o botão desta linha: o Runner instala o Android SDK com a ferramenta de aparelhos.',
  emulator: 'Use o botão desta linha: o Runner instala o emulador e cria o aparelho virtual.',
  xcode: 'Instale o Xcode pela App Store, abra-o uma vez e aceite os termos.',
  cocoapods: 'Use o botão desta linha: o Runner instala o CocoaPods.',
  simctl: 'Use o botão desta linha para instalar o runtime do simulador.',
  node: 'O Runner usa a versão do Node que cada projeto pede; se faltar, use o botão Instalar que aparece na verificação.',
  registry: 'Confira a conexão (e a VPN, se o registro for de uma rede privada) e informe o token do registro npm em Ajustes. Depois, teste a conexão.',
  'corporate-ca': 'Peça à TI para instalar neste computador o certificado da empresa e verifique de novo.',
  firewall: 'Na primeira vez que um iPhone ou outro aparelho abrir o app pelo Runner, o macOS pergunta se o Mobile Runner pode aceitar conexões de entrada: clique em Permitir. Se já negou, libere em Ajustes do Sistema > Rede > Firewall > Opções.',
  disk: 'Em Ajustes, Liberar espaço remove o que pode ser refeito.',
};
const macFix = id => ({ ...(fixes[id] ?? fix), darwin: macFixes[id] ?? fix.darwin });

/** One criterion on every platform: the JDK the build would use (JAVA_HOME, else an installed or Runner-installed one, else `java` on PATH), checked by running it. */
export function javaItem({ javaHome, javaHomeMajor: homeMajor, installed, onPath, tooOld = 0, slow = false }) {
  if (slow) { const again = 'Use Verificar de novo em instantes.'; return { id: 'jdk', status: 'warn', code: 'JAVA_SLOW', message: errorMessages.JAVA_SLOW, fix: { darwin: again, win32: again, linux: again } }; }
  // Older projects still build with 8 or 11: it is a warning, with the install of a recent Java offered, not a missing piece.
  if (tooOld) return { id: 'jdk', status: 'warn', message: `O Java encontrado é a versão ${tooOld}. O instalador do Android SDK e os projetos recentes precisam da 17 ou mais; projetos antigos ainda rodam com ele. Instale o Java 17 ou mais novo pelo botão desta linha.`, fix: macFix('jdk') };
  const list = installed.length ? ` Versões instaladas: ${installed.join(', ')}.` : '';
  if (javaHome && homeMajor === undefined) return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', message: 'A pasta do Java configurada no ambiente não tem Java.', fix: macFix('jdk') };
  if (javaHome) return { id: 'jdk', status: 'ok', message: `Java definido no ambiente${homeMajor ? ` (versão ${homeMajor})` : ''}; o build avisa se o projeto pedir outra versão.${list}`, fix: macFix('jdk') };
  if (installed.length) return { id: 'jdk', status: 'ok', message: `Java instalado: versões ${installed.join(', ')}. Cada projeto Android usa a que ele pede.`, fix: macFix('jdk') };
  if (onPath) return { id: 'jdk', status: 'ok', message: 'Java encontrado no PATH; o build avisa se o projeto pedir outra versão.', fix: macFix('jdk') };
  return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', message: 'Java não encontrado.', fix: macFix('jdk') };
}

export async function detectJava(probe = javaProbe) {
  const javaHome = process.env.JAVA_HOME;
  // The same resolver the installer uses, asked once: it runs each Java and says its version; 17 or newer is what Android needs.
  forgetToolProbes();
  const [installed, homeWorks, best] = await Promise.all([
    Promise.all([21, 17, 11].map(async major => (await installedJdk(major)) ? major : null)).then(list => list.filter(Boolean)),
    javaHome ? access(javaBinary(javaHome)).then(() => true, () => false) : false,
    probe(),
  ]);
  const slow = Boolean(best && 'slow' in best && best.slow), found = best && 'major' in best ? best : null;
  return javaItem({ javaHome, javaHomeMajor: homeWorks ? (await javaHomeMajor(javaHome)) ?? null : undefined, installed, onPath: Boolean(found), slow,
    ...(found && found.major < 17 ? { tooOld: found.major } : {}) });
}

/** Hardware acceleration, as the emulator itself answers (`-accel-check`, exit 0 = usable: KVM, WHPX, AEHD, HAXM); on Linux, without an emulator to ask, /dev/kvm. */
export async function detectAcceleration(sdks, { check = checkAcceleration, resolve = resolveBinary, kvm = () => access('/dev/kvm', 6), platform = process.platform } = {}) {
  const emulator = await resolve('emulator', { extraDirs: toolSearchDirs(sdks.map(sdk => path.join(sdk, 'emulator'))) }).catch(() => null);
  let answer = emulator ? await check({ emulator }) : 'UNKNOWN';
  if (answer === 'UNKNOWN' && platform === 'linux') answer = await Promise.resolve(kvm()).then(() => 'READY', () => 'MISSING');
  if (answer === 'READY') return { id: 'acceleration', status: 'ok', message: 'Aceleração do emulador disponível.', fix };
  const how = platform === 'linux' ? 'Habilite KVM e conceda acesso ao dispositivo /dev/kvm.' : 'Ative a Plataforma de Hipervisor do Windows (ou instale o Android Emulator Hypervisor Driver) e a virtualização na BIOS.';
  return { id: 'acceleration', status: 'missing', code: 'PREREQ_MISSING', message: answer === 'MISSING' ? 'Aceleração do emulador indisponível: o emulador fica lento ou não abre.' : 'A aceleração do emulador ainda não pôde ser verificada: o emulador não foi encontrado.', fix: { ...fix, linux: how, win32: how } };
}

/** Acceleration only matters to the emulator: until it is installed (ready), a lack of it is a warning, not a missing piece. */
export async function accelerationItem(acceleration, emulator) {
  const [item, emulatorItem] = await Promise.all([acceleration, emulator]);
  return item.status !== 'ok' && emulatorItem.status !== 'ok'
    ? { ...item, status: 'warn', message: `${item.message} Ele só faz diferença depois que o emulador estiver instalado.` } : item;
}

/** The emulator counts when it lists a virtual device this computer can run and whose system image is on disk: the same rule that offers devices to a session. */
export async function emulatorVerdict(listing, { architecture = hostAvdArchitecture, compatible = compatibleAvd, imageSdk = avdImageSdk, sdks = androidSdks() } = {}) {
  const names = listing.split('\n').map(line => line.trim()).filter(name => /^[A-Za-z0-9._-]+$/.test(name));
  if (!names.length) return 'O emulador está instalado, mas falta criar o aparelho virtual.';
  const arch = await architecture();
  for (const name of names) if (await compatible(name, arch) && await imageSdk(name, sdks)) return true;
  return 'O emulador está instalado, mas nenhum aparelho virtual serve a este computador ou falta a imagem do sistema dele.';
}

/** The Xcode the Mac really has (selected, terms accepted), with what is missing said exactly. */
export async function detectXcode(probe = probeXcode) {
  const result = await probe();
  if (result.ok) return { id: 'xcode', status: 'ok', message: `Xcode ${result.version} disponível.`, fix: macFix('xcode') };
  return { id: 'xcode', status: 'missing', code: 'PREREQ_MISSING', message: errorMessages[XCODE_PROBLEMS[/** @type {{ reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }} */ (result).reason]], fix: macFix('xcode') };
}

/**
 * The Android SDK check from what each SDK the Runner uses (the person's own and the one it installs) has: adb and an sdkmanager of any kind. An SDK with adb
 * and no Command-line Tools (Android Studio does not always install them) is usable: it only gets a notice and an update, never a block.
 * @param {{ adb: boolean, manager: boolean, home: boolean }[]} sdks
 */
export function sdkItem(sdks) {
  if (sdks.some(sdk => sdk.adb && sdk.manager)) return { id: 'sdk', status: 'ok', message: 'Android SDK encontrado.', fix: macFix('sdk') };
  if (sdks.some(sdk => sdk.adb)) return { id: 'sdk', status: 'warn', code: 'SDK_TOOLS_OUTDATED', message: 'Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.', fix: macFix('sdk-tools') };
  return { id: 'sdk', status: 'missing', code: 'PREREQ_MISSING', message: sdks.some(sdk => sdk.home) ? 'O Android SDK está incompleto.' : 'O Android SDK não foi encontrado.', fix: macFix('sdk') };
}

async function macSdk() {
  const has = file => access(file).then(() => true, () => false);
  return sdkItem(await Promise.all(androidSdks(await withLoginEnv()).map(async home => ({ home: await has(home), adb: await has(path.join(home, 'platform-tools/adb')), manager: Boolean(await findSdkManager(home)) }))));
}

export function firewallItem({ state, blockAll = '', apps = '', execPath }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: macFix('firewall') });
  if (/State = 0|disabled/i.test(state)) return item('ok', 'Firewall do macOS desligado: aparelhos na rede alcançam o Runner.');
  if (!state) return item('warn', 'Não foi possível ler o estado do firewall do macOS.');
  if (/enabled/i.test(blockAll)) return item('warn', 'O firewall do macOS bloqueia todas as conexões de entrada: desligue "Bloquear todas as conexões de entrada" em Ajustes do Sistema > Rede > Firewall > Opções para o iPhone e o QR funcionarem.');
  const bundle = /^(.*?\.app)\//.exec(execPath)?.[1];
  const states = [...apps.matchAll(/^\d+ : (.+?)\s*\n\s*\((Allow|Block) incoming connections\)/gm)]
    .filter(([, file]) => bundle && (file === bundle || file.startsWith(`${bundle}/`))).map(([, , rule]) => rule);
  if (states.includes('Allow')) return item('ok', 'Firewall do macOS ligado e o Mobile Runner já aceita conexões dos aparelhos.');
  if (states.includes('Block')) return item('warn', 'O firewall do macOS bloqueia o Mobile Runner: libere em Ajustes do Sistema > Rede > Firewall > Opções para o iPhone e o QR funcionarem.');
  return item('warn', 'Na primeira vez que um iPhone ou outro aparelho abrir o app pelo Runner, o macOS vai perguntar se o Mobile Runner pode receber conexões: clique em Permitir.');
}

async function macFirewall() {
  const tool = '/usr/libexec/ApplicationFirewall/socketfilterfw';
  const read = args => exec(tool, args, { timeout: 5000 }).then(result => result.stdout, () => '');
  const [state, blockAll, apps] = await Promise.all([read(['--getglobalstate']), read(['--getblockall']), read(['--listapps'])]);
  return firewallItem({ state, blockAll, apps, execPath: process.execPath });
}

const firewallFix = { darwin: macFixes.firewall, win32: 'Na primeira vez que um aparelho abrir o app pelo Runner, o Windows pergunta se o Mobile Runner pode receber conexões: clique em Permitir. Se já negou, libere em Segurança do Windows > Firewall e proteção de rede > Permitir um aplicativo pelo firewall.', linux: 'Libere a porta do app para a rede local no firewall (por exemplo, ufw allow from 192.168.0.0/16 ou uma zona do firewalld).' };

/** Windows: a rule that allows the Runner is read from netsh; output is translated by Windows, so only the program path and the verbs Allow/Block in either language are matched. */
export function windowsFirewallItem({ state, rules = '', execPath }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: firewallFix });
  if (!state.trim()) return item('warn', 'Não foi possível ler o estado do firewall do Windows.');
  if (/\b(?:OFF|DESATIVAD[OA]|DESLIGAD[OA]|DISABLED)\b/i.test(state)) return item('ok', 'Firewall do Windows desligado: aparelhos na rede alcançam o Runner.');
  const own = rules.split(/\r?\n\s*\r?\n/).filter(block => block.toLowerCase().includes(execPath.toLowerCase())).map(block => /\b(?:Allow|Permitir)\b/i.test(block) ? 'allow' : /\b(?:Block|Bloquear)\b/i.test(block) ? 'block' : '');
  if (own.includes('allow')) return item('ok', 'Firewall do Windows ligado e o Mobile Runner já aceita conexões dos aparelhos.');
  if (own.includes('block')) return item('warn', 'O firewall do Windows bloqueia o Mobile Runner: o celular e o QR não alcançam o app. Libere o Mobile Runner no firewall.');
  return item('warn', 'Na primeira vez que um aparelho abrir o app pelo Runner, o Windows vai perguntar se o Mobile Runner pode receber conexões: clique em Permitir.');
}

/** Linux: only a firewall tool that answered says anything; without ufw or firewalld (or without permission to ask) nothing is claimed. */
export function linuxFirewallItem({ tool, output }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: firewallFix });
  const on = tool === 'ufw' ? /^Status:\s*active/im.test(output) : /^running\b/i.test(output.trim());
  const off = tool === 'ufw' ? /^Status:\s*inactive/im.test(output) : /^not running\b/i.test(output.trim());
  if (off) return item('ok', `Firewall (${tool}) desligado: aparelhos na rede alcançam o Runner.`);
  if (on) return item('warn', `O firewall (${tool}) está ligado e pode impedir o celular de abrir o app pelo Runner e o QR de funcionar: libere a porta do app para a rede local.`);
  return null;
}

const commandOutput = async (name, args) => (await exec(await resolveBinary(name), args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024, shell: false })).stdout;

export async function windowsFirewall(run = commandOutput) {
  const read = args => run('netsh', ['advfirewall', ...args]).catch(() => '');
  const [state, rules] = await Promise.all([read(['show', 'currentprofile', 'state']), read(['firewall', 'show', 'rule', 'name=all', 'dir=in', 'verbose'])]);
  return windowsFirewallItem({ state, rules, execPath: process.execPath });
}

export async function linuxFirewall(run = commandOutput) {
  for (const [tool, args] of [['ufw', ['status']], ['firewall-cmd', ['--state']]]) {
    const output = await run(tool, args).catch(error => error?.stdout ?? '');
    const item = linuxFirewallItem({ tool, output: String(output) });
    if (item) return item;
  }
  return null;
}

/** Node as the Runner uses it for projects: the ones it installed (runtimes/) and the one on this computer's PATH, never the Node bundled in the app. */
export function nodeItem({ runtimes, system, mirror = null, mirrorRejected = false }) {
  const found = [...runtimes.map(version => `${version} (instalado pelo Runner)`), ...(system ? [`${system} (do computador)`] : [])];
  const base = found.length
    ? `Node disponível para os projetos: ${found.join(', ')}. Cada projeto usa a versão que ele pede; se faltar, a verificação avisa e oferece instalar.`
    : 'Nenhum Node instalado ainda: o Runner instala a versão que cada projeto pedir.';
  if (mirrorRejected) return { id: 'node', status: 'warn', message: `${base} O espelho do Node configurado não é aceito (precisa ser https, sem usuário e senha).`, fix: macFix('node') };
  return { id: 'node', status: 'ok', message: mirror ? `${base} Espelho do Node em uso: ${mirror.host}${mirror.pathname}.` : base, fix: macFix('node') };
}

async function detectNode() {
  const [runtimes, system] = await Promise.all([
    readdir(path.join(dataDir, 'runtimes')).then(names => names.filter(name => /^v\d+\.\d+\.\d+$/.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })), () => /** @type {string[]} */ ([])),
    resolveBinary('node', { extraDirs: toolSearchDirs() }).then(file => exec(file, ['--version'], { timeout: 4500 }).then(result => result.stdout.trim(), () => null), () => null),
  ]);
  try { return nodeItem({ runtimes, system, mirror: nodeMirror() }); }
  catch { return nodeItem({ runtimes, system, mirrorRejected: true }); }
}

/** Environment of a version probe: what the tool needs to start, nothing from the user's secrets. */
export function probeEnv(platform = process.platform, source = process.env) {
  const env = Object.fromEntries(['PATH', 'HOME', 'JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'SystemRoot', 'WINDIR'].filter(key => source[key] !== undefined).map(key => [key, source[key]]));
  return { LANG: 'en_US.UTF-8', ...env, ...windowsChildEnv(platform, source) };
}

async function executable(id, label, name, args, options = {}) {
  const fixFor = options.fix ?? fixes[id] ?? fix;
  const missing = message => ({ id, status: 'missing', code: 'PREREQ_MISSING', message, fix: fixFor });
  let output;
  try {
    const binary = await resolveBinary(name, { extraDirs: toolSearchDirs(options.extraDirs) });
    const target = spawnTarget(binary, args);
    const result = await exec(target.file, target.args, { ...target.options, timeout: options.timeout ?? 4500, maxBuffer: 65536, env: probeEnv(), shell: false });
    output = result.stdout + result.stderr;
  } catch { return missing(`${label} não encontrado.`); }
  if (options.accept) {
    // `accept` says yes with true, or says why not with a text.
    const verdict = await options.accept(output);
    if (verdict !== true) return missing(typeof verdict === 'string' ? verdict : options.notAccepted ?? `${label} não encontrado.`);
  }
  return { id, status: 'ok', message: `${label} disponível.`, fix: fixFor };
}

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
        ? item('warn', `${target} usa um certificado emitido por “${authority.name}”, que este computador não reconhece${expired}.`, `Peça à TI para instalar o certificado “${authority.name}” neste computador e verifique de novo.`, 'corporate-ca')
        : item('warn', `${target} usa um certificado que este computador não reconhece.`, 'Peça à TI para instalar neste computador o certificado da empresa usado por esse servidor e verifique de novo.', 'corporate-ca');
    }
    if (isPublicRegistryHost(target)) { const { message, action } = registryFailure(target); return item('warn', message, action); }
    if (vpn?.tunnelDefaultRoute === true) return item('warn', `${target} não respondeu com a VPN ativa.`, 'Confira se a VPN está conectada e se o proxy da empresa está configurado no sistema, e verifique de novo.');
    if (vpn?.running === false || vpn?.tunnelDefaultRoute === false) return item('warn', `${target} não respondeu; a VPN pode estar desconectada.`, 'Conecte a VPN e verifique de novo.');
    const { message, action } = registryFailure(target);
    return item('warn', message, action);
  }
  const auth = pings.find(ping => ping.result.code === 'REGISTRY_AUTH_MISSING');
  if (auth) return item('warn', `${host(auth)} respondeu, mas exige autenticação.`, 'Informe o token em Ajustes e verifique de novo.');
  const unavailable = pings.find(ping => ping.result.code === 'PROBE_UNAVAILABLE' || ping.result.code === 'PREFLIGHT_CANCELLED');
  if (unavailable) return item('warn', `Não foi possível verificar ${host(unavailable)}.`, 'Verifique as permissões do Runner e execute o diagnóstico novamente.');
  const hosts = [...new Set(pings.map(host))];
  return item('ok', `${hosts.length === 1 ? 'Acessível' : 'Acessíveis'}: ${hosts.join(', ')}.`, 'Nenhuma ação necessária.');
}

/** The disk item: the same verdict as the plan's (`diskVerdict`), as the doctor words it. @param {number} freeBytes */
export function diskItem(freeBytes) {
  const { status, message } = diskVerdict(freeBytes);
  return { id: 'disk', status: status === 'blocked' ? 'missing' : status, ...(status === 'ok' ? {} : { code: status === 'blocked' ? 'DISK_SPACE_CRITICAL' : 'DISK_LOW' }), message, what: whatOf('disk'), fix: { darwin: macFixes.disk, linux: macFixes.disk, win32: macFixes.disk } };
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

async function projectNetworkCheckBounded() {
  const controller = new AbortController();
  let timeout;
  const fallback = new Promise(resolve => {
    timeout = setTimeout(() => { controller.abort(); resolve({ id: 'project-network', status: 'warn', message: 'O diagnóstico de rede excedeu o tempo limite.', fix: { darwin: 'Verifique a rede e execute o diagnóstico novamente.', linux: 'Verifique a rede e execute o diagnóstico novamente.', win32: 'Verifique a rede e execute o diagnóstico novamente.' } }); }, 5300);
  });
  try { return await Promise.race([projectNetworkCheck(controller.signal), fallback]); }
  catch { return { id: 'project-network', status: 'warn', message: 'Não foi possível verificar o acesso ao registro npm dos projetos.', what: registryWhat(), fix: { darwin: 'Confira o registro npm e execute o diagnóstico novamente.', linux: 'Confira o registro npm e execute o diagnóstico novamente.', win32: 'Confira o registro npm e execute o diagnóstico novamente.' } }; }
  finally { clearTimeout(timeout); }
}

/** Company proxy (environment or macOS Network settings); silent when the machine has none. */
export function corporateProxyItem({ source, proxy, pac }) {
  const item = (status, message, action) => ({ id: 'proxy', status, message, fix: { darwin: action, linux: action, win32: action } });
  if (pac) {
    let host = 'servidor da empresa'; try { host = new URL(pac).host; } catch { /* keep the generic name */ }
    return item('warn', `Proxy da empresa detectado por configuração automática (PAC em ${host}). O Runner não avalia PAC.`,
      'Peça à TI o endereço do proxy que o PAC indica e defina HTTPS_PROXY (ex.: http://proxy.empresa:8080) antes de abrir o Runner.');
  }
  if (!proxy) return null;
  return item('ok', `Proxy da empresa detectado: ${proxy} (${source === 'system' ? 'Configurações de Rede do macOS' : 'variável de ambiente'}). npm, Gradle e downloads usam o mesmo proxy.`, 'Nenhuma ação necessária.');
}

/** What the screen shows for one check: its install link (none for a Java that is only slow) and the action text of this system. */
export function presentItem(item) {
    // A Java that is only slow to answer is not missing: no install is offered for it, only checking again.
    const link = item.code === 'JAVA_SLOW' ? null : prerequisiteLink(prerequisiteFor(item.code === 'SDK_TOOLS_OUTDATED' ? 'sdk-tools' : item.id));
    const withLink = link ? { ...item, prerequisite: link } : item;
    if (process.platform !== 'darwin') return { ...withLink, action: item.fix?.[process.platform] ?? '' };
    const adjusted = { ...withLink, fix: (['registry', 'project-network', 'proxy'].includes(item.id) || ['JAVA_SLOW', 'SDK_TOOLS_OUTDATED'].includes(item.code)) && item.fix ? item.fix : macFix(item.id) };
    return { ...adjusted, action: adjusted.fix.darwin };
}

/** @param {{ secretBridge?: { get(scope: string, key: string): Promise<string | undefined> } }} [options] The Runner's vault, where the token saved in Ajustes lives. */
export async function doctorHost({ secretBridge } = {}) {
  await refreshToolSearchDirs();
  const sdks = androidSdks();
  const proxy = await detectSystemProxy().then(corporateProxyItem, () => null); // before the registry check reads the proxy variables
  const emulator = executable('emulator', 'Emulador Android', 'emulator', ['-list-avds'], { extraDirs: sdks.map(sdk => path.join(sdk, 'emulator')), accept: emulatorVerdict, fix: process.platform === 'darwin' ? macFix('emulator') : undefined });
  const checks = [
    executable('git', 'Git', 'git', ['--version'], { fix: process.platform === 'darwin' ? macFix('git') : undefined }),
    detectJava(),
    detectNode(),
    executable('adb', 'Ferramenta de aparelhos Android', 'adb', ['version'], { extraDirs: sdks.map(sdk => path.join(sdk, 'platform-tools')), fix: process.platform === 'darwin' ? macFix('adb') : undefined }),
    emulator,
    (async () => {
      try { return diskItem(await freeBytesOf(dataDir).catch(error => error.code === 'ENOENT' ? freeBytesOf(os.homedir()) : Promise.reject(error))); }
      catch { return { id: 'disk', status: 'warn', code: 'PREREQ_MISSING', message: 'Não foi possível verificar o espaço em disco.', fix }; }
    })(),
    proxy,
    projectNetworkCheckBounded(),
    (async () => {
      // The same token sources as a session: the one saved in Ajustes (the Runner's vault) or the user's ~/.npmrc; only presence is checked, never the value.
      const npmrc = await readUserNpmrc(); let registry;
      try { registry = resolveRegistryUrl({ npmrc, configured: (await getSettings()).registryUrl }); }
      catch { return { id: 'registry', status: 'missing', code: 'CONFIG_INVALID', message: 'O endereço do registro npm é inválido.', what: registryWhat(), fix }; }
      const saved = vaultTokenApplies(registry) && Boolean(await secretBridge?.get('registry/default', 'TOKEN').catch(() => undefined));
      const auth = saved ? { status: 'ok' } : registryAuthStatus(registry, npmrc);
      const what = registryWhat(new URL(registry).host);
      return auth.status === 'ok' ? { id: 'registry', status: 'ok', message: 'Token encontrado.', what, fix }
        : { id: 'registry', status: 'warn', message: 'Nenhum token salvo. Só é necessário se as dependências do projeto vêm de um endereço privado.', what, fix: { darwin: 'Se precisar, informe o token aqui.', win32: 'Se precisar, informe o token aqui.', linux: 'Se precisar, informe o token aqui.' } };
    })(),
  ];
  if (process.platform === 'darwin') checks.push(
    macSdk(), macFirewall(),
    detectXcode(),
    executable('cocoapods', 'CocoaPods', 'pod', ['--version'], { fix: macFix('cocoapods'), timeout: 20000 }),
    executable('simctl', 'Simulador do iPhone', 'xcrun', ['simctl', 'list', 'runtimes'], { accept: hasIosRuntime, fix: macFix('simctl') }),
  );
  if (process.platform === 'linux') {
    checks.push(linuxFirewall());
    checks.push(executable('unzip', 'unzip', 'unzip', ['-v']));
  }
  if (process.platform === 'win32') checks.push(windowsFirewall());
  if (process.platform === 'linux' || process.platform === 'win32') checks.push(accelerationItem(detectAcceleration(sdks), emulator));
  return (await Promise.all(checks)).filter(Boolean).map(presentItem);
}
