import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chmod, lstat, mkdir, readlink, symlink, writeFile } from 'node:fs/promises';
import { fixture } from '../../../../support/core/helpers.mjs';
import { resolveBinary, spawnTarget } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { portOwner, portOwnership } from '../../../../../src/shared/process/ports/port-listeners.mjs';
import { WINDOWS_PROCESS_TABLE } from '../../../../../src/shared/process/ports/port-listeners.constants.mjs';
import { getPlanDigestKey } from '../../../../../src/contexts/sessions/infrastructure/plan-digest-key.mjs';
import { sdkToolEnv } from '../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { windowsChildEnv } from '../../../../../src/shared/process/execution/binary/windows-env.mjs';
import { linuxFirewall, linuxFirewallItem, windowsFirewall, windowsFirewallItem } from '../../../../../src/contexts/prerequisites/application/network/check-firewall.mjs';
import { probeEnv } from '../../../../../src/contexts/prerequisites/application/tools/check-program.mjs';
import { linkEntries } from '../../../../../src/contexts/source/infrastructure/dependencies/cache/link-dependencies.mjs';
import { lanInterface } from '../../../../../src/contexts/device-route/infrastructure/dns/endpoint-resolver.mjs';
import { nativeSteps } from '../../../../../src/contexts/build/infrastructure/native/compile/steps/native-steps.mjs';
import { repairNativeCause } from '../../../../../src/contexts/build/infrastructure/native/compile/repair/native-repair.mjs';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';

const COMSPEC = 'C:\\Windows\\System32\\cmd.exe';

test('.bat e .cmd no Windows vão pelo cmd.exe com a linha de comando entre aspas e sem reescrita; o resto é lançado direto', () => {
  const sdkmanager = 'C:\\Users\\ana\\.mobile-runner\\sdk\\cmdline-tools\\latest\\bin\\sdkmanager.bat';
  assert.deepEqual(spawnTarget(sdkmanager, ['--licenses', '--sdk_root=C:\\Android SDK'], { platform: 'win32', env: { COMSPEC } }), {
    file: COMSPEC,
    args: ['/d', '/s', '/c', `""${sdkmanager}" "--licenses" "--sdk_root=C:\\Android SDK""`],
    options: { windowsVerbatimArguments: true },
  });
  assert.equal(spawnTarget('yarn.CMD', [], { platform: 'win32', env: {} }).file, 'cmd.exe');
  assert.deepEqual(spawnTarget('C:\\node\\node.exe', ['-v'], { platform: 'win32' }), { file: 'C:\\node\\node.exe', args: ['-v'], options: {} });
  assert.deepEqual(spawnTarget('/sdk/sdkmanager.bat', ['x'], { platform: 'linux' }), { file: '/sdk/sdkmanager.bat', args: ['x'], options: {} });
  assert.throws(() => spawnTarget(sdkmanager, ['a" & calc "'], { platform: 'win32' }), { code: 'COMMAND_INVALID' });
});

test('yarn instalado como yarn.cmd é resolvido e lançado pelo cmd.exe no Windows', async t => {
  const bin = await fixture(t);
  await writeFile(path.join(bin, 'yarn.cmd'), '@echo off\r\n');
  const file = await resolveBinary('yarn', { platform: 'win32', env: { PATH: bin, PATHEXT: '.com;.exe;.bat;.cmd' } });
  assert.equal(file.toLowerCase(), path.join(bin, 'yarn.cmd').toLowerCase());
  assert.deepEqual(spawnTarget(file, ['install'], { platform: 'win32', env: { COMSPEC } }).args.slice(0, 3), ['/d', '/s', '/c']);
});

test('build Android no Windows usa o gradlew.bat do projeto; nos outros sistemas, bash', async () => {
  const gradle = async hostPlatform => (await nativeSteps({ work: '/nao-usado', platform: 'android', profile: { steps: [['npm', 'run', 'build']] }, hostPlatform })).find(step => step.gradle).argv;
  assert.deepEqual((await gradle('win32')).slice(0, 3), ['android/gradlew.bat', '-p', 'android']);
  assert.deepEqual((await gradle('darwin')).slice(0, 3), ['bash', 'android/gradlew', '-p']);
  const calls = [];
  const execute = async command => { calls.push(command); return { code: 0 }; };
  await repairNativeCause({ cause: 'gradle-cache-corrupt' }, { work: '/w', platform: 'android', argv: ['android/gradlew.bat', 'assembleDebug'], execute, childEnv: {}, hostPlatform: 'win32' });
  assert.deepEqual(calls, [['android/gradlew.bat', '-p', 'android', '--stop']]);
});

const NETSTAT = `
Conexões ativas

  Proto  Endereço local         Endereço externo       Estado           PID
  TCP    0.0.0.0:135            0.0.0.0:0              OUVINDO         1000
  TCP    127.0.0.1:4200         0.0.0.0:0              OUVINDO         999
  TCP    [::1]:4200             [::]:0                 OUVINDO         999
  TCP    127.0.0.1:4200         127.0.0.1:50000        ESTABELECIDA    999
  TCP    127.0.0.1:42001        0.0.0.0:0              OUVINDO         555
`;

test('Windows: o dono da porta vem do netstat, em qualquer idioma, e é comparado com o processo iniciado ou seus descendentes', async () => {
  const calls = [];
  const run = async (name, args) => { calls.push([name, args]); return name === 'netstat' ? NETSTAT : '999 4321\n4321 1\n555 1\n'; };
  assert.deepEqual(await portOwnership(4200, 999, { platform: 'win32', runCommand: run }), { listeners: [999], foreign: [] });
  assert.deepEqual(calls, [['netstat', ['-ano']]]);
  calls.length = 0;
  assert.deepEqual(await portOwnership(4200, 4321, { platform: 'win32', runCommand: run }), { listeners: [999], foreign: [] });
  assert.deepEqual(calls, [['netstat', ['-ano']], ['powershell', WINDOWS_PROCESS_TABLE]]);
  assert.deepEqual(await portOwnership(4200, 777, { platform: 'win32', runCommand: run }), { listeners: [999], foreign: [999] });
  assert.deepEqual(await portOwnership(4999, 1, { platform: 'win32', runCommand: run }), { listeners: [], foreign: [] });
});

test('Linux: o dono da porta vem de /proc, sem lsof nem ps', async t => {
  const proc = await fixture(t);
  await mkdir(path.join(proc, 'net'), { recursive: true });
  const header = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n';
  await writeFile(path.join(proc, 'net/tcp'), `${header}   0: 0100007F:1068 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 555 1 0 100 0 0\n   1: 0100007F:1068 0100007F:C350 01 00000000:00000000 00:00000000 00000000  1000        0 556 1 0 100 0 0\n`);
  await writeFile(path.join(proc, 'net/tcp6'), header);
  for (const [pid, inode, group] of [[123, 555, 4321], [124, 999, 1]]) {
    await mkdir(path.join(proc, String(pid), 'fd'), { recursive: true });
    await symlink(`socket:[${inode}]`, path.join(proc, String(pid), 'fd/3'));
    await writeFile(path.join(proc, String(pid), 'stat'), `${pid} (node (dev)) S 100 ${group} ${group} 0\n`);
  }
  assert.deepEqual(await portOwnership(4200, 4321, { platform: 'linux', procRoot: proc }), { listeners: [123], foreign: [] });
  assert.deepEqual(await portOwnership(4200, 55, { platform: 'linux', procRoot: proc }), { listeners: [123], foreign: [123] });
  assert.deepEqual(await portOwnership(4201, 55, { platform: 'linux', procRoot: proc }), { listeners: [], foreign: [] });
});

test('dono da porta com nome e de quem ele veio nos três sistemas; sem ouvinte ou sem permissão, ninguém', async t => {
  const windows = async (name, args) => ({ netstat: NETSTAT, tasklist: '"node.exe","999","Console","1","45.000 K"\r\n', powershell: '999 4321\r\n4321 1\r\n' })[name] ?? assert.fail(`${name} ${args}`);
  assert.deepEqual(await portOwner(4200, { platform: 'win32', runCommand: windows }), { pid: 999, name: 'node.exe', starters: [4321, 1] });
  assert.equal(await portOwner(4999, { platform: 'win32', runCommand: windows }), null);
  const slow = async name => { if (name !== 'netstat') throw new Error('negado'); return NETSTAT; };
  assert.deepEqual(await portOwner(4200, { platform: 'win32', runCommand: slow }), { pid: 999, name: 'outro programa', starters: [] });
  const proc = await fixture(t);
  await mkdir(path.join(proc, 'net'), { recursive: true });
  await mkdir(path.join(proc, '123/fd'), { recursive: true });
  await writeFile(path.join(proc, 'net/tcp6'), 'sl\n 0: 00000000000000000000000001000000:1068 0:0000 0A 0:0 00:0 0 1000 0 555 1\n');
  await symlink('socket:[555]', path.join(proc, '123/fd/3'));
  await writeFile(path.join(proc, '123/stat'), '123 (node (dev)) S 100 4321 4321 0\n');
  assert.deepEqual(await portOwner(4200, { platform: 'linux', procRoot: proc }), { pid: 123, name: 'node dev', starters: [4321] });
  const mac = async (name, args) => name === 'lsof' ? 'p42\n' : args[1] === 'comm=' ? '/usr/local/bin/node\n' : ' 4321\n';
  assert.deepEqual(await portOwner(4200, { platform: 'darwin', runCommand: mac }), { pid: 42, name: 'node', starters: [4321] });
  assert.equal(await portOwner(4200, { platform: 'darwin', runCommand: async () => { throw new Error('negado'); } }), null);
});

test('macOS: lsof e ps com os mesmos argumentos de sempre', async () => {
  const calls = [];
  const run = async (name, args) => { calls.push([name, ...args]); return name === 'lsof' ? 'p42\n' : ' 4321\n'; };
  assert.deepEqual(await portOwnership(4200, 4321, { platform: 'darwin', runCommand: run }), { listeners: [42], foreign: [] });
  assert.deepEqual(calls, [['lsof', '-nP', '-a', '-iTCP:4200', '-sTCP:LISTEN', '-Fp'], ['ps', '-o', 'pgid=', '-p', '42']]);
  await assert.rejects(portOwnership(4200, 1, { platform: 'freebsd', runCommand: run }));
});

test('chave do plano: no Windows não exige modo 0600 nem dono (o arquivo sai 0666); nos outros sistemas continua exigindo', async t => {
  const root = await fixture(t);
  const key = await getPlanDigestKey(root);
  await chmod(path.join(root, 'plan-digest-key.v1'), 0o644);
  await assert.rejects(getPlanDigestKey(root, { platform: 'linux' }), { code: 'CONFIG_INVALID' });
  assert.deepEqual(await getPlanDigestKey(root, { platform: 'win32' }), key);
});

test('as ferramentas do Android usam a pasta de aparelhos que a pessoa escolheu, a mesma em que o Runner os procura', () => {
  const source = { ANDROID_USER_HOME: '/dados/android', ANDROID_AVD_HOME: '/dados/avd' };
  const env = sdkToolEnv({ sdk: '/sdk', javaHome: '/jdk', platform: 'linux', source });
  assert.equal(env.ANDROID_USER_HOME, '/dados/android');
  assert.equal(env.ANDROID_AVD_HOME, '/dados/avd');
  assert.ok(!('ANDROID_USER_HOME' in sdkToolEnv({ sdk: '/sdk', javaHome: '/jdk', platform: 'linux', source: {} })));
});

test('programas filhos no Windows recebem o ambiente mínimo do perfil; nos outros sistemas, nada a mais', () => {
  const source = { PATH: 'C:\\bin', USERPROFILE: 'C:\\Users\\ana', TEMP: 'C:\\t', TMP: 'C:\\t', SystemRoot: 'C:\\Windows', COMSPEC, LOCALAPPDATA: 'L', APPDATA: 'A', PATHEXT: '.EXE;.BAT', SECRET_TOKEN: 'x' };
  const expected = { USERPROFILE: 'C:\\Users\\ana', TEMP: 'C:\\t', TMP: 'C:\\t', SystemRoot: 'C:\\Windows', COMSPEC, LOCALAPPDATA: 'L', APPDATA: 'A', PATHEXT: '.EXE;.BAT' };
  assert.deepEqual(windowsChildEnv('win32', source), expected);
  assert.deepEqual(windowsChildEnv('linux', source), {});
  const sdk = sdkToolEnv({ sdk: 'C:\\sdk', javaHome: 'C:\\jdk', platform: 'win32', source });
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key => [key, sdk[key]])), expected);
  assert.equal(sdk.SECRET_TOKEN, undefined);
  assert.equal(sdkToolEnv({ sdk: '/sdk', javaHome: '/jdk', platform: 'linux', source }).USERPROFILE, undefined);
  assert.equal(probeEnv('win32', source).COMSPEC, COMSPEC);
  assert.equal(probeEnv('win32', source).SECRET_TOKEN, undefined);
  assert.equal(probeEnv('darwin', source).USERPROFILE, undefined);
});

test('dependências ligadas: no Windows arquivo vira cópia (junção só vale para pasta)', async t => {
  const root = await fixture(t);
  const source = path.join(root, 'modules');
  await mkdir(path.join(source, 'pkg'), { recursive: true });
  await writeFile(path.join(source, '.package-lock.json'), '{}');
  await linkEntries(source, path.join(root, 'win'), [], 'win32');
  assert.equal((await lstat(path.join(root, 'win/.package-lock.json'))).isFile(), true);
  assert.equal((await lstat(path.join(root, 'win/pkg'))).isSymbolicLink(), true);
  await linkEntries(source, path.join(root, 'unix'), [], 'linux');
  assert.equal(await readlink(path.join(root, 'unix/.package-lock.json')), path.join(source, '.package-lock.json'));
});

const nic = (address, extra = {}) => [{ family: 'IPv4', internal: false, address, netmask: '255.255.255.0', ...extra }];

test('o IP do computador ignora redes virtuais (Windows, Linux, macOS) e aceita Wi-Fi e cabo', () => {
  const virtual = ['vEthernet (WSL)', 'vEthernet (Default Switch)', 'VirtualBox Host-Only Network', 'VMware Network Adapter VMnet8', 'Hyper-V Virtual Ethernet', 'Npcap Loopback Adapter',
    'Docker NAT', 'OpenVPN TAP-Windows', 'Tailscale', 'docker0', 'br-1a2b3c', 'veth9f', 'virbr0', 'tun0', 'wg0', 'tailscale0', 'zt5u4', 'utun3', 'bridge100', 'vmnet1'];
  for (const name of virtual) assert.equal(lanInterface({ [name]: nic('172.20.0.1'), real: nic('192.168.0.9') })?.name, 'real', name);
  for (const name of ['wlp3s0', 'wlan0', 'Wi-Fi', 'Ethernet', 'enp2s0', 'en0']) assert.equal(lanInterface({ [name]: nic('192.168.1.7') })?.address, '192.168.1.7', name);
  assert.equal(lanInterface({ docker0: nic('172.17.0.1'), tun0: nic('10.8.0.2') }), null);
});

const ON = 'Perfil Público\n-----\nEstado                                ATIVAR\n';

test('firewall do Windows: lê o estado e a regra do Runner com netsh; aviso com efeito e ação, nunca bloqueio', async () => {
  const exe = 'C:\\Program Files\\Mobile Runner\\Mobile Runner.exe';
  assert.equal(windowsFirewallItem({ state: 'State                                 OFF', rules: '', execPath: exe }).status, 'ok');
  const allowed = windowsFirewallItem({ state: ON, rules: `Nome da Regra: Mobile Runner\nPrograma: ${exe}\nAção: Permitir\n\nNome da Regra: Outra\nPrograma: C:\\x.exe\nAção: Bloquear\n`, execPath: exe });
  assert.equal(allowed.status, 'ok');
  const blocked = windowsFirewallItem({ state: ON, rules: `Programa: ${exe}\nAção: Bloquear\n`, execPath: exe });
  assert.equal(blocked.status, 'warn');
  assert.match(blocked.message, /pode não chegar ao app\. Libere o Mobile Runner no firewall/);
  const both = `Programa: ${exe}\nHabilitado: Sim\nAção: Permitir\n\nPrograma: ${exe}\nHabilitado: Sim\nAção: Bloquear\n`;
  assert.equal(windowsFirewallItem({ state: ON, rules: both, execPath: exe }).status, 'warn', 'no Windows a regra que bloqueia vence');
  assert.equal(windowsFirewallItem({ state: ON, rules: both.replace(/Sim(?=\nAção: Bloquear)/, 'Não'), execPath: exe }).status, 'ok', 'regra desligada não conta');
  const unknown = windowsFirewallItem({ state: ON, rules: '', execPath: exe });
  assert.equal(unknown.status, 'warn');
  assert.match(unknown.message, /pergunta.*Permitir/);
  assert.equal(windowsFirewallItem({ state: '', execPath: exe }).status, 'warn');
  const calls = [];
  await windowsFirewall(async (name, args) => { calls.push([name, ...args]); return ''; });
  assert.deepEqual(calls, [['netsh', 'advfirewall', 'show', 'currentprofile', 'state'], ['netsh', 'advfirewall', 'firewall', 'show', 'rule', 'name=all', 'dir=in', 'verbose']]);
});

test('firewall do Linux: só afirma o que ufw ou firewalld responderam; sem as ferramentas ou sem permissão, nada', async () => {
  assert.equal(linuxFirewallItem({ tool: 'ufw', output: 'Status: inactive\n' }).status, 'ok');
  const active = linuxFirewallItem({ tool: 'ufw', output: 'Status: active\n' });
  assert.equal(active.status, 'warn');
  assert.match(active.message, /pode impedir o celular.*libere a porta/);
  assert.equal(linuxFirewallItem({ tool: 'firewall-cmd', output: 'running\n' }).status, 'warn');
  assert.equal(linuxFirewallItem({ tool: 'firewall-cmd', output: 'not running\n' }).status, 'ok');
  assert.equal(linuxFirewallItem({ tool: 'ufw', output: 'ERROR: You need to be root to run this script\n' }), null);
  const calls = [];
  const missing = async (name, args) => { calls.push([name, ...args]); throw Object.assign(new Error('ENOENT'), { code: 'BINARY_NOT_FOUND' }); };
  assert.equal(await linuxFirewall(missing), null);
  assert.deepEqual(calls, [['ufw', 'status'], ['firewall-cmd', '--state']]);
  assert.equal((await linuxFirewall(async name => name === 'ufw' ? 'Status: active' : 'running')).id, 'firewall');
});

test('texto fora do macOS diz "computador"; "Mac" só aparece em mensagem de iPhone, Simulador ou Xcode', () => {
  for (const code of ['DEVICE_HOST_LOST', 'DEVICE_HOST_CHANGED', 'DEVICE_NO_REQUESTS']) assert.doesNotMatch(errorMessages[code], /\bMac\b/, code);
  for (const [code, message] of Object.entries(errorMessages)) {
    if (/\bMac\b/.test(message)) assert.match(message, /iPhone|Xcode|Simulador|Apple/, code);
  }
});

test('macOS: lsof sem ouvinte (código 1) é "ninguém ainda", não falha de verificação', async () => {
  const runCommand = async name => { if (name === 'lsof') throw Object.assign(new Error('exit 1'), { code: 1, stdout: '' }); return ''; };
  assert.deepEqual(await portOwnership(4200, 10, { platform: 'darwin', runCommand }), { listeners: [], foreign: [] });
  const broken = async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); };
  await assert.rejects(portOwnership(4200, 10, { platform: 'darwin', runCommand: broken }));
});
