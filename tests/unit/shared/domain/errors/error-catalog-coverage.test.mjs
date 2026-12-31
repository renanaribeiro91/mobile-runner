import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';
import { scanSource, thrownCodes } from '../../../../support/scan/error-catalog-scan.mjs';
import { usesCode, usesName } from '../../../../support/scan/forbidden-names.mjs';

const root = fileURLToPath(new URL('../../../../..', import.meta.url));

// Linha de base: códigos lançados que ainda não têm frase. Meta: zero. Nunca cresce; um código
// novo precisa de frase no mesmo commit. Remova daqui ao escrever a frase (o teste cobra).
const BASELINE_WITHOUT_PHRASE = [];
// Frases sem origem conhecida: não pode crescer e deve ser reduzida quando corrigida.
const BASELINE_ORPHANS = [];
const FORBIDDEN = /\b(undefined|null|NaN|stack ?trace|RunnerError|TypeError|ENOENT|EACCES|EADDRINUSE|hash|digest|checksum|SHA|appId|adaptador|workspace|manifesto|exposes)\b|\b(?:engines\.node|exit-zero|http\.ready|artifact\.format|identificador\s+da\s+sessão)\b|\[object|\$\{|src\/|\.mjs\b/i;

// Frases cujo código chega ao usuário sem passar por RunnerError/requireCondition literal (mapas,
// tabelas, `reason`, códigos montados). O teste exige que cada um ainda exista no código de produção.
const INDIRECT_CODES = [
  'DEPENDENCY_CACHE_CORRUPT', 'DEPENDENCY_INSTALL_FAILED', 'DEPENDENCY_LOCK_OUT_OF_SYNC', 'DEPENDENCY_DISK_FULL', // src/contexts/source/infrastructure/dependencies/cache/deps-cache.mjs
  'DISK_FULL', // src/contexts/housekeeping/domain/save-room.mjs
  'DISK_LOW', 'PIPELINE_SCRIPT_MISSING', 'PROJECT_PLATFORM_NOT_CONFIGURED', 'LIVE_RELOAD_PROFILE_REQUIRED', 'ANDROID_FLAVOR_REQUIRED', 'IOS_SCHEME_REQUIRED', 'PLAN_CHECK_FAILED', // src/contexts/sessions/application/start/plan-session.mjs
  'NODE_CHECKSUM_MISMATCH', 'TOOLCHAIN_CHECKSUM_MISMATCH', // passados a downloadVerified em src/contexts/toolchain/infrastructure/node/download/node-download.mjs e toolchain-install.mjs
  'SESSION_START_FAILED', 'LINK_SWITCH_FAILED', // motivo de falha em src/contexts/sessions/application/start/start-session.mjs
  'PROCESS_EXITED', 'CLEANUP_UNVERIFIED', // motivo da recuperação em src/contexts/sessions/application/store/session-recovery.mjs
  'DEVICE_LAN_MISSING', 'DEVICE_LAN_SILENT', 'DEVICE_AWAY', 'LAN_ROUTE_VIA_TUNNEL', 'DEVICE_NO_REQUESTS', 'DEVICE_NO_REQUESTS_VPN', 'DEVICE_HOST_UNRESOLVED', 'DEVICE_HOST_LOST', 'APP_NEEDS_SECURE_ORIGIN', 'APP_PACKAGED_RESTART_FAILED', 'DEVICE_HOST_CHANGED', 'DEVICE_ROUTE_EXPIRED', 'IOS_REVERSE_UNAVAILABLE', 'IOS_REVERSE_DOWN', 'IOS_REVERSE_BACK', // aviso do plano e do log em src/contexts/sessions/application/start/start-session.mjs
  'NATIVE_BUILD_FAILED', 'NATIVE_SIGNING_FAILED', 'NATIVE_SIGNING_NO_TEAM', 'NATIVE_KEYSTORE_FAILED', 'NATIVE_SIGNING_APP_ID', 'NATIVE_UNRECOVERED_CAP_COPY', 'NATIVE_UNRECOVERED_INTERRUPTED', 'NATIVE_UNRECOVERED_DERIVED_DATA', 'NATIVE_UNRECOVERED_GRADLE',
  'NATIVE_UNRECOVERED_JDK', 'NATIVE_REPAIR_PODS_INCOMPLETE', 'NATIVE_REPAIR_PODS_DOWNLOAD', 'NATIVE_UNRECOVERED_PODS_DOWNLOAD', 'NATIVE_UNRECOVERED_PODS', 'NATIVE_UNRECOVERED_PODS_INCOMPLETE', 'NATIVE_UNRECOVERED_PODS_REPO', 'NATIVE_UNRECOVERED_SDK_LICENSES',
  'NATIVE_UNRECOVERED_SDK_PACKAGES', // domain/repair/native-repair.mjs
  'NATIVE_SDK_MISSING', // domain/repair/native-repair.mjs
  'REGISTRY_AUTH_MISSING', 'REGISTRY_UNREACHABLE', 'REGISTRY_CERTIFICATE_UNKNOWN', // src/contexts/source/infrastructure/dependencies/registry/registry.mjs
  'BRANCH_REMOTE_ACCESS_DENIED', 'BRANCH_REMOTE_ADDRESS_INVALID', 'BRANCH_REMOTE_NOT_ALLOWED', 'BRANCH_REMOTE_UNREACHABLE', // REMOTE_PROBLEMS em src/contexts/source/infrastructure/git/sources/git-sources.mjs
  'NODE_DOWNLOAD_BLOCKED', 'TOOLCHAIN_DOWNLOAD_BLOCKED', // DOWNLOAD_FAILURES em node-download.mjs e install-archive.mjs, por downloadVerified
  'TOOLCHAIN_PROXY_CREDENTIALS', // src/contexts/toolchain/infrastructure/install/common/installer/watched-installer.mjs
  'REGISTRATION_INVALID', // application/catalog.mjs
  'UPDATE_PREPARE_FAILED', // src/entrypoints/core/machine/runner-update.mjs
  'IOS_DEVICES_UNREADABLE', // infrastructure/native/devices.mjs (padrão de iosDeviceFailure)
  'XCODE_REQUIRED', 'XCODE_NOT_SELECTED', // escolhidos por XCODE_PROBLEMS em src/contexts/toolchain/infrastructure/apple/xcode.mjs, dito pelo plano, pelo doctor e pelo instalador do simulador
  'APP_CLOSED_ON_DEVICE', 'DEVICE_DISCONNECTED', 'APP_OPEN_AGAIN', 'APP_PAGE_STOPPED', 'PAGE_RELOAD_LOOP', // aviso do log de src/contexts/sessions/application/start/start-session.mjs quando o monitor vê o app fechar, o aparelho sumir ou o app voltar
  'INSTALL_PLATFORM_MISMATCH', 'INSTALL_ARCH_INCOMPATIBLE', 'INSTALL_OS_TOO_OLD', 'INSTALL_IPA_ON_SIMULATOR', 'INSTALL_SIMULATOR_BUILD_ON_DEVICE', 'INSTALL_DEVICE_BUILD_ON_SIMULATOR', 'INSTALL_DEVICE_NOT_IN_PROFILE', // src/contexts/installs/domain/install-compat.mjs (código devolvido por installProblem)
  'INSTALL_FAILED', 'INSTALL_UNKNOWN', 'INSTALL_OPENED_AND_CLOSED', 'INSTALL_NOT_OPENED', 'INSTALL_OPEN_CANCELLED', 'INSTALL_CLEANUP_FAILED', // src/contexts/installs/application/install-app.mjs e src/contexts/installs/domain/install-operation.mjs (código gravado na operação, não lançado)
  'SCREEN_STREAM_FAILED', // fim da tela em infrastructure/native/devices.mjs
  'CONTROL_NOT_READY', // estado do controle em src/contexts/devices/application/session/control/device-control.mjs e fim da tela em src/entrypoints/core/devices/screens/device-screens.mjs
  'LIVE_RELOAD_BRANCH_APP', 'LIVE_RELOAD_NO_ROUTE', 'APP_FIRST_SCREEN_TIMEOUT', 'APP_SCREEN_NOT_RENDERED', // estado do Live Reload em domain/live-reload.mjs
  'NATIVE_TRUST_REFUSED', // aviso do log em src/contexts/sessions/application/start/start-session.mjs quando o log nativo do aparelho mostra o app recusando o certificado
  'LIVE_RESTART_REQUIRED', 'LIVE_SYNC_FAILED', // src/contexts/source/infrastructure/live-sync/live-sync.mjs, dito no log por src/contexts/sessions/application/start/start-session.mjs
  'IPHONE_CABLE_PERMISSION', 'IPHONE_CABLE_SAME_NAME', // escolhidos por CAUSES em src/contexts/devices/infrastructure/ios/cable/cable-screen.mjs
  'IPHONE_WIFI_OLD_IOS', // escolhido por causeOf em src/contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs
  'WEB_COMMAND_DENIED', // respostas { code } de electron/web-sessions/control/web-control.mjs, repassadas por src/contexts/devices/infrastructure/web/operations/web-command-bridge.mjs
];

// Falhas que a própria janela descobre e responde ao agente.
const WINDOW_CODES = ['MIRROR_EMPTY', 'MIRROR_NOT_LIVE'];

async function productionSource() {
  const files = [];
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const name = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(name);
      else if (/\.(mjs|cjs|js)$/.test(entry.name) && !/\.test\.(mjs|cjs|js)$/.test(entry.name) && name !== path.join(root, 'src/shared/domain/errors/error-messages.mjs')) files.push(name);
    }
  };
  await walk(path.join(root, 'src'));
  await walk(path.join(root, 'electron'));
  const literals = new Set();
  for (const file of files) {
    for (const code of scanSource(await readFile(file, 'utf8'), path.relative(root, file)).literals) literals.add(code);
  }
  return literals;
}

test('todo código lançado tem frase no catálogo (linha de base só diminui)', async () => {
  const thrown = await thrownCodes(root);
  const withoutPhrase = [...thrown.keys()].filter((code) => !Object.hasOwn(errorMessages, code)).sort();
  assert.deepEqual(withoutPhrase, [...BASELINE_WITHOUT_PHRASE].sort(),
    'Código lançado sem frase em src/shared/domain/errors/error-messages.mjs (ou frase nova ainda listada na linha de base).');
});

test('toda frase do catálogo tem quem a lance; códigos indiretos existem no código', async () => {
  const thrown = await thrownCodes(root);
  const source = await productionSource();
  const orphans = Object.keys(errorMessages).filter((code) => !thrown.has(code) && !INDIRECT_CODES.includes(code) && !WINDOW_CODES.includes(code)).sort();
  assert.deepEqual(orphans, [...BASELINE_ORPHANS].sort(), 'Frase órfã nova ou já corrigida na linha de base.');
  const mirror = await readFile(path.join(root, 'ui/src/features/mirror/capture/hooks/use-mirror-capture.ts'), 'utf8');
  for (const code of WINDOW_CODES) assert.ok(mirror.includes(`'${code}'`), `${code} não aparece mais na janela`);
  for (const code of INDIRECT_CODES) {
    assert.ok(Object.hasOwn(errorMessages, code), `${code} está na lista de indiretos mas não tem frase`);
    assert.ok(!thrown.has(code), `${code} agora é lançado direto: tire-o de INDIRECT_CODES`);
    assert.ok(source.has(code), `${code} não aparece mais como literal no código de produção`);
  }
});

test('scanner considera valores de erro, não comentários, condições ou chamadas homônimas', () => {
  const source = `
    // new RunnerError('COMMENT_FAKE')
    const text = "new RunnerError('STRING_FAKE')";
    new RunnerError (flag === 'CONDITION_FAKE' ? 'FIRST_ERROR' : (other ?? 'SECOND_ERROR'));
    requireCondition(check('ARGUMENT_FAKE'), 'THIRD_ERROR');
    invalid('UNRELATED_ERROR');
    obj.requireCondition(false, 'METHOD_FAKE');
    failure = 'UNRELATED_FAILURE';
  `;
  const result = scanSource(source, 'src/example.mjs');
  assert.deepEqual([...result.thrown].sort(), ['FIRST_ERROR', 'SECOND_ERROR', 'THIRD_ERROR']);
  assert.ok(!result.literals.has('COMMENT_FAKE'));
  assert.deepEqual([...scanSource("failure = 'STEP_TIMEOUT'", 'src/shared/process/execution/child/supervised-command.mjs').thrown], ['STEP_TIMEOUT']);
  assert.throws(() => scanSource('new RunnerError(', 'broken.mjs'), /Não foi possível analisar/);
  assert.deepEqual([...scanSource("throw Object.assign(new Error(), { code: 'ASSIGNED_ERROR' }); throw ipcError(x ?? 'IPC_ERROR'); Object.assign(state, { code: 'STATE_FAKE' });", 'src/example.mjs').thrown].sort(), ['ASSIGNED_ERROR', 'IPC_ERROR']);
});

test('o scanner enxerga os lançadores (guarda contra um teste que passa sem varrer nada)', async () => {
  const thrown = await thrownCodes(root);
  assert.ok(thrown.size > 200, `esperava mais de 200 códigos lançados, achei ${thrown.size}`);
  for (const code of ['NATIVE_BUILD_TIMEOUT', 'GIT_ARCHIVE_UNSAFE', 'DEVICE_BOOT_FAILED', 'LIVE_HASH_MISMATCH', 'STEP_TIMEOUT']) {
    assert.ok(thrown.has(code), `${code} deveria ser detectado como lançado`);
  }
});

test('frases seguem o padrão do produto: PT-BR, frase completa, sem jargão interno nem nome de cliente', () => {
  for (const [code, message] of Object.entries(errorMessages)) {
    assert.match(code, /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/, `chave inválida: ${code}`);
    assert.equal(typeof message, 'string', code);
    assert.match(message, /^[A-ZÀ-Ý]/, `${code}: comece com maiúscula`);
    assert.match(message, /[.!]$/, `${code}: termine a frase com ponto`);
    assert.ok(message.split(/\s+/).length >= 6, `${code}: frase curta demais para dizer o que fazer`);
    assert.ok(message.length <= 360, `${code}: frase longa demais (${message.length})`);
    assert.doesNotMatch(message, FORBIDDEN, `${code}: jargão interno na frase`);
    assert.ok(!usesName(message) && !usesCode(message), `${code}: nome de cliente ou de projeto na frase`);
  }
});

test('guardião de voz detecta cada termo e valor de schema solicitado', () => {
  for (const term of ['hash', 'digest', 'checksum', 'SHA', 'appId', 'engines.node', 'adaptador', 'workspace', 'manifesto', 'exposes', 'identificador da sessão', 'exit-zero', 'http.ready', 'artifact.format']) {
    assert.match(`Confira ${term}.`, FORBIDDEN, term);
  }
  assert.doesNotMatch('Confira o aplicativo e inicie a sessão de novo.', FORBIDDEN);
});
