import { angularCliPath } from './angular-cli.mjs';
import { spawn, execFile } from '../../../shared/process/child.mjs';
import { createWriteStream } from 'node:fs';
import { promisify } from 'node:util';
import { access, appendFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { DISK_FULL_OUTPUT, freeBytesOf as freeBytesProbe } from '../../../shared/files/disk-free.mjs';
import { homedir } from 'node:os';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { NATIVE_CAUSES, buildFailureCause, createRepairPolicy, nativeFailureCode } from '../domain/native-repair.mjs';
import { sessionLogStore } from '../../observation/infrastructure/logs/log-store.mjs';
import { propertyCredentialValues, redactValues } from '../../../shared/text/sanitize.mjs';
import { openDownload } from '../../../shared/process/http-download.mjs';
import { childRegistry } from '../../../shared/process/child-registry.mjs';
import { gradleDaemonPids } from './native/gradle-daemons.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { stepActivity } from '../../observation/infrastructure/logs/step-activity.mjs';
import { resolveBinary, spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { androidSdkPath } from '../../devices/infrastructure/devices.mjs';
import { findSdkManager } from '../../toolchain/infrastructure/sdkmanager.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/login-env.mjs';
import { adoptSdkDir, carryLocalFiles, carryNativeProject } from './native/local-files.mjs';
import { patchAdvancedHttpHeaders } from './native/ios-compat.mjs';
import { javaProxyOptions } from '../../../shared/network/system-proxy.mjs';
import { javaBinary, managedJdkHome } from '../../toolchain/infrastructure/toolchains.mjs';
import { createBuildPresenter } from '../../observation/domain/build-log.mjs';
import { createOutputBlocks } from '../../../shared/process/output-blocks.mjs';
import { createIdleDeadline, LONG_OPERATION_CEILING_MS } from '../../../shared/process/idle-deadline.mjs';
import { createDiagnosticLineReader, GUI_PATH_DIRS, redactableValues, resolveCommand, sessionWorkspace } from './angular-mfe-web.mjs';
import { commandText, defaultNativeSteps } from '../../../shared/domain/pipeline.mjs';

const exists = file => access(file).then(() => true, () => false);
/** Loaded when needed: the installer imports this module too. */
const defaultInstallBeautifier = async options => (await import('../../toolchain/infrastructure/toolchain-install.mjs')).installXcbeautify(options);
const defaultInstallTools = async options => (await import('../../toolchain/infrastructure/toolchain-install.mjs')).installCommandLineTools(options);
const execFileAsync = promisify(execFile);
export const DERIVED_DATA = '.runner-derived'; // session-scoped Xcode derived data inside the workspace

/** Detects a known native cause (domain/native-repair.mjs) from the tool's own output; null when unknown. */
export function detectNativeCause(output, step = {}) {
  // CocoaPods gave up on a download (any step that runs `pod install`, even through a project script): the same step runs again.
  const download = /\[!\] Failed to download '([\w.-]+)'/.exec(output);
  if (download) {
    const url = /curl\b[^\n]*?\s(https:\/\/[^\s'"]+)/.exec(output.slice(download.index))?.[1];
    return { cause: 'pods-download', pod: download[1], ...(url ? { url } : {}) };
  }
  if (step.xcode || step.podInstall) {
    if (/xcodebuild -runFirstLaunch|Install(?:ing)? (?:the )?(?:required|additional) components|plug-?in.*failed to load/i.test(output)) return { cause: 'xcode-first-launch' };
    if (/The sandbox is not in sync with the Podfile\.lock|Pods\/Manifest\.lock: No such file|run 'pod install'/i.test(output)) return { cause: 'pods-out-of-sync' };
    if (/Unable to find a specification for|could not find compatible versions for pod|out-of-date source repos|pod repo update/i.test(output)) return { cause: 'pods-specs-outdated' };
    const pod = /framework '([\w.-]+)' not found|Pods\/([\w.-]+)\/[^\s]*\.(?:xc)?framework[^\s]*: (?:\(l\)stat: )?No such file/.exec(output);
    if (pod && !/^\.+$/.test(pod[1] ?? pod[2])) return { cause: 'pods-incomplete', pod: pod[1] ?? pod[2] };
    if (/unable to attach DB|database is locked|accessing build database/i.test(output)) return { cause: 'derived-data-stale' };
  }
  if (step.gradle) {
    // No SDK at all: installing one asks the person to accept its terms, so this is told, not repaired.
    if (/SDK location not found|sdk\.dir.*(?:does not exist|not (?:set|found))/i.test(output)) return { cause: 'sdk-location' };
    const licenses = /You have not accepted the license agreements of the following SDK components:\s*\[([^\]]+)\]/.exec(output);
    if (licenses || /licen[cs]es? (?:for|have) not been accepted|License for package .+ not accepted/i.test(output)) {
      // AGP lists the packages it wanted installed ("platforms;android-35 Android SDK Platform 35"): the same repair installs them once the terms are applied.
      const wanted = [...output.matchAll(/^\s+((?:platforms|build-tools|platform-tools|cmake|ndk)(?:;[\w.-]+)?)\s+\S/gm)].map(match => match[1]);
      return { cause: 'sdk-licenses', components: (licenses?.[1] ?? '').split(',').map(item => item.trim()).filter(Boolean), packages: [...new Set(wanted)] };
    }
    const packages = [...output.matchAll(/Failed to find (?:target with hash string '(android-\d+(?:-ext\d+)?)'|Build Tools revision ([\d.]+(?:-rc\d+)?)|Platform SDK with path: platforms;(android-\d+))/gi)]
      .map(match => match[1] ? `platforms;${match[1]}` : match[2] ? `build-tools;${match[2]}` : `platforms;${match[3]}`);
    if (packages.length) return { cause: 'sdk-packages', packages: [...new Set(packages)] };
    const java = /Android Gradle plugin requires Java (\d+) to run|requires Java (\d+)|Unsupported class file major version (\d+)/.exec(output);
    if (java) return { cause: 'jdk-incompatible', javaMajor: Number(java[1] ?? java[2] ?? Number(java[3]) - 44) };
    if (/Could not read workspace metadata|Corrupted .*cache|Timeout waiting to lock|The daemon .* disappeared unexpectedly|Could not create service of type .*Cache|Could not open .* cache/i.test(output)) return { cause: 'gradle-cache-corrupt' };
  }
  // Signing is the person's account or the project's keystore: no repair, the message says where to look on each system.
  if (step.xcode && /requires a development team|No Account for Team/i.test(output)) return { cause: 'signing-team' };
  if (step.xcode && /Failed Registering Bundle Identifier|cannot be registered to your development team/i.test(output)) return { cause: 'signing-app-id' };
  if (step.xcode && /No signing certificate|No Account for Team|requires a development team|No profiles for|provisioning profile|certificate.*(?:revoked|expired|not valid|not trusted)|errSecInternalComponent/i.test(output)) return { cause: 'signing' };
  if (step.gradle && /Keystore was tampered|keystore password was incorrect|Failed to read key .* from store|SigningConfig .* is missing required property|Keystore file .* not found/i.test(output)) return { cause: 'keystore' };
  if ((step.gradle || step.xcode) && /Could not find the web assets directory|capacitor\.config\.json.*not found|public\/index\.html.*(?:not found|No such file)|cordova\.variables\.gradle.*(?:not found|does not exist)/i.test(output)) return { cause: 'web-assets-stale' };
  return null;
}

// macOS ships java_home to pick an installed JDK by major version; the JDK the Runner installed comes after the user's own.
export async function installedJdk(major, { platform = process.platform, ask = args => execFileAsync('/usr/libexec/java_home', args, { timeout: 5000 }) } = {}) {
  if (!Number.isInteger(major)) return null;
  if (platform === 'darwin') {
    // Without --failfast, java_home answers the default JDK when this major is absent: the home's own release file has the last word.
    try {
      const home = (await ask(['--failfast', '-v', String(major)])).stdout.trim();
      if (home && await javaHomeMajor(home) === major) return home;
    } catch { /* Try the Runner's JDK. */ }
  }
  const home = managedJdkHome(major);
  return access(javaBinary(home)).then(() => home, () => null);
}
const capitalize = text => text[0].toUpperCase() + text.slice(1);

/** Java major an Android Gradle Plugin version needs (Appflow's mapping); unknown versions get the newest. */
export function javaMajorForAgp(version) {
  const [major, minor = 0, patch = 0] = String(version ?? '').match(/^\d+(?:\.\d+){0,2}/)?.[0].split('.').map(Number) ?? [];
  if (!Number.isInteger(major)) return 21;
  if (major <= 6) return 8;
  if (major === 7) return 11;
  if (major === 8 && (minor < 7 || (minor === 7 && patch < 2))) return 17;
  return 21;
}

/** AGP version declared by the project (build.gradle[.kts], settings plugins block or version catalog); null when not found. */
async function androidAgpVersion(work) {
  const read = async file => readFile(path.join(work, 'android', file), 'utf8').catch(() => '');
  const [build, buildKts, settings, settingsKts, catalog] = await Promise.all(['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'gradle/libs.versions.toml'].map(read));
  for (const text of [build, buildKts]) {
    const dep = text.match(/com\.android\.tools\.build:gradle:(\$?\{?)([\w.-]+)\}?/);
    if (dep && !dep[1]) return dep[2];
    const variable = dep && text.match(new RegExp(`\\b${dep[2]}\\s*=\\s*['"]([^'"]+)['"]`));
    if (variable) return variable[1];
  }
  for (const text of [build, buildKts, settings, settingsKts]) {
    const plugin = text.match(/['"]com\.android\.(?:application|library)['"]\)?\s+version\s+\(?['"]([^'"]+)['"]/);
    if (plugin) return plugin[1];
  }
  return catalog.match(/^\s*(?:agp|androidGradlePlugin)\s*=\s*"([^"]+)"/m)?.[1] ?? null;
}

export async function androidJavaMajor(work) {
  return javaMajorForAgp(await androidAgpVersion(work));
}

/** OVERRIDE_JAVA_VERSION from the linked environment wins over the AGP-derived major (Appflow cookbook). */
export async function requiredJavaMajor(work, env = {}) {
  const override = String(env.OVERRIDE_JAVA_VERSION ?? '').trim();
  return /^\d{1,2}$/.test(override) ? Number(override) : androidJavaMajor(work);
}

const jdkChoices = new Map();
/** Forgets the chosen JDKs: called when the Runner installs one, which may be the very version a project needs. */
export const forgetJdkChoices = () => jdkChoices.clear();

/**
 * The JDK the Android build runs with: JAVA_HOME as given, else the project's major, else the newest installed fallback.
 * Asked twice per build (the native digest and the build itself), so a found JDK is kept while its folder is still there.
 */
export async function chooseJdk(work, env, installed = installedJdk) {
  const needed = await requiredJavaMajor(work, env);
  const key = `${work}\0${env.JAVA_HOME ?? ''}\0${needed}`;
  const kept = jdkChoices.get(key);
  // A fallback (not the major the project needs) is looked for again: the right JDK may have been installed by hand since.
  if (kept && (kept.given || kept.major === needed) && await access(javaBinary(kept.home)).then(() => true, () => false)) return kept;
  const choice = await pickJdk(needed, env, installed);
  if (choice.home) jdkChoices.set(key, choice); else jdkChoices.delete(key);
  return choice;
}

async function pickJdk(needed, env, installed) {
  if (env.JAVA_HOME) return { home: env.JAVA_HOME, needed, major: await javaHomeMajor(env.JAVA_HOME), given: true };
  for (const major of [needed, ...[21, 17, 11].filter(candidate => candidate !== needed)]) {
    const home = await installed(major);
    if (home) return { home, needed, major, given: false };
  }
  return { home: null, needed, major: null, given: false };
}

/** What compiles the Android app besides its own files: the JDK actually picked and the SDK's build tools and platforms. Null when no JDK is found. */
export async function androidToolchain(work, env = {}) {
  const childEnv = { ...await withLoginEnv(), ...env };
  const { home } = await chooseJdk(work, childEnv);
  if (!home) return null;
  const sdk = androidSdkPath(childEnv);
  const listed = folder => readdir(path.join(sdk, folder)).then(names => names.sort(), () => []);
  return { jdk: home, release: await readFile(path.join(home, 'release'), 'utf8').catch(() => null), sdk, buildTools: await listed('build-tools'), platforms: await listed('platforms') };
}

export async function javaHomeMajor(home) {
  const version = (await readFile(path.join(home, 'release'), 'utf8').catch(() => '')).match(/^JAVA_VERSION="(?:1\.)?(\d+)/m);
  return version ? Number(version[1]) : null;
}

/** The names of the flavors declared in `productFlavors { ... }` (brace-balanced, whatever the indentation); null when the file declares none. */
export function flavorNames(source) {
  const open = source.search(/productFlavors\s*\{/);
  if (open < 0) return null;
  const names = [];
  let depth = 0, head = '';
  for (let index = source.indexOf('{', open) + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '{') { if (depth++ === 0) { const name = /([A-Za-z][A-Za-z0-9_]*)"?\)?\s*$/.exec(head)?.[1]; if (name) names.push(name); } head = ''; }
    else if (char === '}') { if (depth-- === 0) break; head = ''; }
    else if (depth === 0) head += char;
  }
  return names;
}

// Gradle task for this environment: the flavor the manifest maps to it, else a flavor with its name; no flavors → plain build type.
export async function gradleTask(work, stage, flavorChoice, flavorByStage = {}) {
  let source = '';
  for (const name of ['build.gradle', 'build.gradle.kts']) source ||= await readFile(path.join(work, 'android/app', name), 'utf8').catch(() => '');
  const flavors = flavorNames(source);
  if (!flavors) return 'assembleDebug';
  const chosen = flavorChoice ?? flavorByStage?.[stage];
  const flavor = chosen ? flavors.find(name => name === chosen) : flavors.find(name => name.toLowerCase() === stage);
  requireCondition(flavor, 'STAGE_UNSUPPORTED', { flavors });
  return `assemble${capitalize(flavor)}Debug`;
}

/**
 * The Xcode container to build: a CocoaPods workspace when present, otherwise the project itself
 * (Capacitor 8 with Swift Package Manager ships only App.xcodeproj).
 */
export async function xcodeContainer(work) {
  for (const extension of ['.xcworkspace', '.xcodeproj']) {
    for (const dir of ['ios/App', 'ios']) {
      const found = (await readdir(path.join(work, dir)).catch(() => [])).find(name => name.endsWith(extension) && !name.startsWith('Pods'));
      if (found) return { flag: extension === '.xcworkspace' ? '-workspace' : '-project', path: `${dir}/${found}` };
    }
  }
  throw new RunnerError('NATIVE_PROJECT_MISSING', { platform: 'ios' });
}

/** The Simulator slice to compile: the host's, unless a pod excludes it from the Simulator (e.g. OpenTok ships no arm64 Simulator slice), then x86_64 under Rosetta, as the team builds. */
export async function simulatorArch(podsRoot, hostArch = process.arch) {
  if (hostArch !== 'arm64') return 'x86_64';
  const support = path.join(podsRoot, 'Target Support Files');
  for (const pod of await readdir(support).catch(() => [])) {
    for (const file of (await readdir(path.join(support, pod)).catch(() => [])).filter(name => name.endsWith('.debug.xcconfig'))) {
      if (/^EXCLUDED_ARCHS\[sdk=iphonesimulator\*\]\s*=.*\barm64\b/m.test(await readFile(path.join(support, pod, file), 'utf8').catch(() => ''))) return 'x86_64';
    }
  }
  return 'arm64';
}

/** The app target's final bundle id and team, read from Xcode itself: the project's scripts, variables and xcconfig files are already applied. {} when Xcode cannot answer. */
export async function appSigningSettings(work, argv, { env, run = execFileAsync } = {}) {
  const option = name => { const at = argv.indexOf(name); return at < 0 ? [] : [name, argv[at + 1]]; };
  const args = [argv[1], argv[2], ...option('-scheme'), ...option('-configuration'), ...option('-sdk'), '-showBuildSettings', '-json'];
  try {
    const { stdout } = await run('xcodebuild', args, { cwd: work, env, timeout: 120000, maxBuffer: 64 * 1024 ** 2 });
    const apps = JSON.parse(stdout.slice(stdout.indexOf('['))).filter(item => item.buildSettings?.PRODUCT_TYPE === 'com.apple.product-type.application');
    const settings = (apps.find(item => item.target === argv[argv.indexOf('-scheme') + 1]) ?? apps[0])?.buildSettings ?? {};
    return { appId: settings.PRODUCT_BUNDLE_IDENTIFIER, team: settings.DEVELOPMENT_TEAM };
  } catch { return {}; }
}

/**
 * The team of an installed, unexpired development profile for exactly this app id; null when the project already
 * names its team (kept as is) or no profile covers the id: Xcode then creates one with -allowProvisioningUpdates.
 * A wildcard profile is never used, because it may belong to another team.
 */
export async function developmentTeamFor({ appId, team }, profileDirectories = [path.join(homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles'), path.join(homedir(), 'Library/MobileDevice/Provisioning Profiles')], now = Date.now()) {
  if (team || !/^[\w.-]+$/.test(appId ?? '')) return null;
  const identifier = new RegExp(`<key>application-identifier</key>\\s*<string>\\w+\\.${appId.replaceAll('.', '\\.')}</string>`);
  for (const directory of profileDirectories) {
    for (const name of await readdir(directory).catch(() => [])) {
      if (!name.endsWith('.mobileprovision')) continue;
      // A profile is a CMS envelope around a plain-text plist, so its fields are readable without decoding.
      const text = (await readFile(path.join(directory, name)).catch(() => Buffer.alloc(0))).toString('latin1');
      const expires = /<key>ExpirationDate<\/key>\s*<date>([^<]+)<\/date>/.exec(text)?.[1];
      if (identifier.test(text) && /<key>get-task-allow<\/key>\s*<true\/>/.test(text) && !(expires && Date.parse(expires) <= now)) {
        const found = /<key>TeamIdentifier<\/key>\s*<array>\s*<string>(\w+)<\/string>/.exec(text)?.[1];
        if (found) return found;
      }
    }
  }
  return null;
}

// Windows runs only the wrapper's .bat; elsewhere bash runs the script whatever its mode.
const gradleLauncher = hostPlatform => hostPlatform === 'win32' ? ['android/gradlew.bat'] : ['bash', 'android/gradlew'];

/**
 * Steps of a native build. The team's own commands (profile.steps) prepare the web bundle and
 * native project; without them the Runner uses the Capacitor default (build + `cap copy`, never
 * `cap sync`). The native compile is always the Runner's.
 */
export async function nativeSteps({ work, platform, profile = {}, physicalDevice = false, hostPlatform = process.platform }) {
  const steps = [];
  const declared = profile.steps?.length ? profile.steps : defaultNativeSteps(platform, JSON.parse(await readFile(path.join(work, 'package.json'), 'utf8')).scripts);
  steps.push(...declared.map(argv => ({ argv })));
  if (platform === 'android') {
    // Gradle's own cache keys tasks by content, so unchanged work is reused across session folders.
    // A warm daemon speeds the next build, but an idle one holds gigabytes of memory: it exits after 10 minutes.
    steps.push({ argv: [...gradleLauncher(hostPlatform), '-p', 'android', '--console=plain', '--build-cache', '--parallel', '-Dorg.gradle.daemon.idletimeout=600000'], gradle: true });
  } else {
    steps.push({ podInstall: true });
    steps.push({ argv: ['xcodebuild', '-scheme', profile.scheme ?? 'App', '-configuration', 'Debug', '-sdk', physicalDevice ? 'iphoneos' : 'iphonesimulator',
      '-destination', physicalDevice ? 'generic/platform=iOS' : 'generic/platform=iOS Simulator', '-derivedDataPath', DERIVED_DATA,
      // A generic Simulator destination otherwise compiles every architecture, doubling the build.
      // The Simulator signs ad hoc ("Sign to Run Locally", no team or profile), as Xcode does: unsigned, the app loses its entitlements and the Keychain fails with -34018.
      ...(physicalDevice ? ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'] : ['CODE_SIGN_IDENTITY=-', 'ONLY_ACTIVE_ARCH=YES']),
      'build'], xcode: true });
  }
  return steps;
}

/** The name an environment gives its search path: Windows spells it `Path`, and writing `PATH` beside it would hide the system's. */
export const pathKeyOf = env => Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';

// Native toolchains read the user's own configuration (~/.gradle, CocoaPods, Xcode), like the team does.
export function nativeEnv({ nodePath, env = {}, source = process.env }) {
  const sdk = androidSdkPath({ ...source, ...env });
  const base = Object.fromEntries(Object.entries(source).filter(([key]) =>
    !/^(ELECTRON_|NODE_OPTIONS$|NODE_PATH$|MR_|(?:npm|yarn|pnpm)_)/i.test(key)));
  // Gradle's JVM ignores HTTPS_PROXY; hand it the same proxy unless the user already set one.
  const pathKey = pathKeyOf(base);
  const javaProxy = /proxyHost/.test(base.JAVA_TOOL_OPTIONS ?? '') ? '' : javaProxyOptions(base);
  return {
    ...base, ...(javaProxy ? { JAVA_TOOL_OPTIONS: [base.JAVA_TOOL_OPTIONS, javaProxy].filter(Boolean).join(' ') } : {}),
    LANG: base.LANG ?? 'en_US.UTF-8', CI: 'true', NG_CLI_ANALYTICS: 'false',
    [pathKey]: [path.dirname(nodePath), path.join(sdk, 'platform-tools'), base[pathKey] ?? '', ...GUI_PATH_DIRS].join(path.delimiter),
    ...env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk,
  };
}

/** The build tools run as in the person's terminal, which sets no CI: a project that reads it (signing, services, flavors) must not change behavior under the Runner. Its own steps keep it. */
const withoutCi = (env, given) => { if (given) return env; const { CI, ...rest } = env; return rest; };

/** Points a build environment at another SDK: its variables and the platform-tools folder on the path. */
function pointAtSdk(env, sdk) {
  const pathKey = pathKeyOf(env);
  const old = path.join(env.ANDROID_HOME, 'platform-tools');
  env[pathKey] = [path.join(sdk, 'platform-tools'), ...(env[pathKey] ?? '').split(path.delimiter).filter(dir => dir !== old)].join(path.delimiter);
  env.ANDROID_HOME = sdk; env.ANDROID_SDK_ROOT = sdk;
}

/** A package download or license prompt that prints nothing for this long is stuck. */
const SDKMANAGER_IDLE_MS = 10 * 60 * 1000;
const OUTPUT_SLICE_MS = 8;
const OUTPUT_BACKLOG_BYTES = 1024 * 1024;
const CAUSE_LINE = /error|No such file|not found|failed|unable|out of sync|sandbox/i;
const RAW_LOG_LIMIT_BYTES = 64 * 1024 * 1024;
const BEAUTIFIER_EXIT_MS = 5000;

/** `beautifier` ({ file, args }) only changes what is shown: the output the causes are read from, and the file `rawPath`, stay the tool's own. */
export function runStep({ file, args, cwd, env, logStore, secretValues, workspaceRoot, signal, idleMs = 45 * 60000, ceilingMs = LONG_OPERATION_CEILING_MS, beautifier = null, rawPath = null, quietMs = STEP_QUIET_MS, activity = stepActivity }) {
  return new Promise((resolve, reject) => {
    const target = spawnTarget(file, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let writes = Promise.resolve(); let settled = false; let timedOut = false; let tail = ''; let causes = '';
    const blocks = createOutputBlocks({ secretValues, workspace: workspaceRoot, emit: block => {
      writes = writes.then(() => logStore.append({ channel: 'build', code: 'NATIVE_BUILD_DIAGNOSTIC', source: 'Compilação do app', ts: new Date().toISOString(), ...block })).catch(() => {});
    } });
    const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    // Compilers can run for a long time: silence for `idleMs` stops the step, and so does the generous total ceiling.
    const expire = () => { timedOut = true; kill(); };
    const idle = createIdleDeadline(idleMs, expire, { ceilingMs, onCeiling: expire });
    const onAbort = () => kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    // A tool that downloads or compiles without printing looks frozen: past `quietMs` of silence, say what it is doing now.
    let lastOutput = Date.now();
    const working = setInterval(() => {
      const quiet = Date.now() - lastOutput;
      if (quiet < quietMs || !child.pid) return;
      void activity(child.pid).catch(() => '').then(doing => {
        if (settled || Date.now() - lastOutput < quietMs) return;
        const minutes = Math.floor(quiet / 60000);
        const message = redactValues(`Ainda em andamento${doing ? `: ${doing}` : ''}. Sem novas linhas há ${minutes ? `${minutes} min` : `${Math.round(quiet / 1000)} s`}.`, secretValues);
        writes = writes.then(() => logStore.append({ channel: 'runner', severity: 'info', code: 'NATIVE_STEP_WORKING', message, ts: new Date().toISOString() })).catch(() => {});
      });
    }, quietMs);
    working.unref();
    // Classify whole lines: a cause split across two reads (e.g. "> Could no" | "t GET …") would match no rule.
    const readers = { stdout: createDiagnosticLineReader(), stderr: createDiagnosticLineReader() };
    // Gradle's "* What went wrong:" body, up to "* Try:", is the cause whatever its wording.
    let gradleCause = false;
    const presenter = createBuildPresenter();
    const show = (stream, items, fallback) => { for (const item of items) blocks.push(item.block ?? stream, item.text, item.severity ?? fallback); };
    const record = (stream, text) => {
      if (/^\s*\* What went wrong:/.test(text)) gradleCause = true;
      else if (/^\s*(?:\* (?:Try|Exception is|Get more help)|BUILD FAILED)/.test(text)) gradleCause = false;
      show(stream, presenter.push(text), gradleCause ? 'error' : undefined);
    };
    // The whole raw output, redacted, for the person who needs more than what is shown; bounded so a runaway build cannot fill the disk.
    let raw = null, rawBytes = 0;
    if (rawPath) { raw = createWriteStream(rawPath, { mode: 0o600 }); raw.on('error', () => { raw = null; }); }
    const keepRaw = line => {
      if (!raw || rawBytes > RAW_LOG_LIMIT_BYTES) return;
      let text = redactValues(line.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''), secretValues);
      if (workspaceRoot) text = text.split(workspaceRoot + path.sep).join('<workspace>/');
      rawBytes += text.length + 1;
      raw.write(rawBytes > RAW_LOG_LIMIT_BYTES ? '... saída cortada aqui (limite de tamanho)\n' : `${text}\n`);
    };
    // The beautifier is a courtesy: if it cannot start or dies, the lines go on unformatted.
    let beautify = null; let beautifyDone = Promise.resolve();
    if (beautifier) {
      try {
        const formatter = spawn(beautifier.file, beautifier.args ?? [], { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
        const formatted = createDiagnosticLineReader();
        beautify = formatter;
        formatter.stdin.on('error', () => {});
        formatter.stdout.on('data', chunk => { for (const line of formatted.push(chunk)) record('stdout', line); });
        beautifyDone = new Promise(done => {
          const end = () => { if (beautify === formatter) beautify = null; const last = formatted.finish(); if (last) record('stdout', last); done(); };
          formatter.once('error', end); formatter.once('close', end);
        });
      } catch { beautify = null; }
    }
    const handle = (stream, chunk) => {
      tail = (tail + chunk.toString('utf8')).slice(-65536); // classification only; never logged raw
      // One line per call: buildDiagnostics keeps at most 100 lines per call, and a failure's cause comes last.
      const lines = readers[stream].push(chunk);
      // A failing build can print its environment after the cause, pushing it out of the tail: keep the lines that name a failure.
      for (const line of lines) if (causes.length < 65536 && CAUSE_LINE.test(line)) causes += `${line}\n`;
      for (const line of lines) { keepRaw(line); if (beautify) beautify.stdin.write(`${line}\n`); else record(stream, line); }
    };
    // A compiler can print hundreds of megabytes: lines are read in short slices between event loop turns, and the pipes pause while the backlog is large.
    const backlog = []; let backlogBytes = 0; let draining = null;
    const drain = () => draining ??= new Promise(resolve => setImmediate(function slice() {
      for (const started = performance.now(); backlog.length && performance.now() - started < OUTPUT_SLICE_MS;) { const [stream, chunk] = backlog.shift(); backlogBytes -= chunk.length; handle(stream, chunk); }
      if (backlog.length) return setImmediate(slice);
      draining = null; child.stdout.resume(); child.stderr.resume(); resolve();
    }));
    const onOutput = stream => chunk => {
      idle.touch(); lastOutput = Date.now();
      backlog.push([stream, chunk]); backlogBytes += chunk.length;
      if (backlogBytes > OUTPUT_BACKLOG_BYTES) { child.stdout.pause(); child.stderr.pause(); }
      void drain();
    };
    child.stdout.on('data', onOutput('stdout'));
    child.stderr.on('data', onOutput('stderr'));
    child.once('error', error => { clearInterval(working); if (!settled) { settled = true; idle.clear(); reject(new RunnerError('COMMAND_NOT_STARTED', { reason: error.code })); } });
    child.once('close', async code => {
      clearInterval(working); idle.clear(); signal?.removeEventListener('abort', onAbort);
      await drain();
      for (const reader of Object.values(readers)) { const last = reader.finish(); if (last) { keepRaw(last); if (beautify) beautify.stdin.write(`${last}\n`); else record('stdout', last); } }
      if (beautify) {
        const formatter = beautify;
        formatter.stdin.end();
        const limit = setTimeout(() => formatter.kill(), BEAUTIFIER_EXIT_MS);
        await beautifyDone; clearTimeout(limit);
      }
      show('stdout', presenter.finish());
      blocks.flush();
      if (raw) await new Promise(done => raw.end(done));
      await writes;
      if (settled) return;
      settled = true;
      if (signal?.aborted) return reject(signal.reason ?? new RunnerError('SESSION_STOPPED'));
      if (timedOut) return reject(new RunnerError('NATIVE_BUILD_TIMEOUT'));
      resolve({ code, output: `${causes}${tail}` });
    });
  });
}

/** Guarda o fim da saída crua do passo que falhou (segredos redigidos, caminho do workspace encurtado). */
async function saveStepOutput(sessionRoot, step, output, secretValues, workspaceRoot) {
  if (!sessionRoot || typeof output !== 'string' || !output) return null;
  let text = redactValues(output, secretValues);
  if (workspaceRoot) text = text.split(workspaceRoot + path.sep).join('<workspace>/');
  try {
    const file = await ownedPath(sessionRoot, `native-step-${step}.log`);
    await writeFile(file, text.slice(-65536), { mode: 0o600 });
    return file;
  } catch { return null; }
}

/** curl (which CocoaPods uses to download pods) waits forever on a stalled connection: drop one that crawls so the download is retried. */
export async function curlStallGuard(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(path.join(directory, '.curlrc'), 'connect-timeout = 20\nspeed-time = 30\nspeed-limit = 20000\n', { mode: 0o600 });
  return { CURL_HOME: directory };
}

/** Runs every step in the isolated workspace; the first non-zero exit fails the build with its step. */
const freeBytesOf = directory => freeBytesProbe(directory).catch(() => Infinity);
export const NATIVE_MIN_FREE_BYTES = 3 * 1024 ** 3;
/** Silence after which a step says what it is doing, and how often it says it again. */
export const STEP_QUIET_MS = 30000;

export async function runNativeBuild({ freeBytes = freeBytesOf, sessionRoot, sessionId, work, platform, stage, flavorByStage = {}, profile, nodePath, npmCliPath, env = {}, signal, onStep, beforeCompile, physicalDevice = false, signingTeam = async () => null, idleMs = 45 * 60000, localSource, loginEnv = withLoginEnv, installBeautifier = defaultInstallBeautifier }) {
  const steps = await nativeSteps({ work, platform, profile, physicalDevice });
  const source = await loginEnv();
  const childEnv = nativeEnv({ nodePath, env, source });
  const ciGiven = source.CI !== undefined || env.CI !== undefined;
  if (platform === 'ios') Object.assign(childEnv, await curlStallGuard(path.join(sessionRoot, 'curl-home')));
  // O gradle.properties chega íntegro ao workspace; o que o app versionou como credencial não pode escapar por log, evento ou dump.
  const secretValues = [];
  const learnSecrets = async () => {
    const texts = await Promise.all(['gradle.properties', 'local.properties', 'keystore.properties', 'key.properties'].map(name => readFile(path.join(work, 'android', name), 'utf8').catch(() => '')));
    secretValues.splice(0, secretValues.length, ...new Set([...redactableValues(env), ...texts.flatMap(propertyCredentialValues)].sort((a, b) => b.length - a.length)));
  };
  await learnSecrets();
  const logStore = sessionLogStore({ sessionRoot, sessionId });
  // xcbeautify only formats what is shown. It is fetched while the earlier steps run; when it is not there by the time xcodebuild starts (no network, blocked), the log is shown as xcodebuild prints it.
  let beautifier = null;
  if (platform === 'ios') installBeautifier({ signal }).then(file => { beautifier = file ? { file, args: ['--disable-colored-output', '--disable-logging', '--preserve-unbeautified'] } : null; }, () => {});
  const cliPath = () => angularCliPath(work, sessionRoot);
  const repairs = [], policy = createRepairPolicy();
  /** The Gradle variant the compile built (`brandDebug`), so the artifact collected is that one's. */
  let variant;
  const log = (severity, code, message) => logStore.append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() });
  if (platform === 'android') {
    const { home, needed, major, given } = await chooseJdk(work, childEnv);
    if (given) {
      if (major && major !== needed) await log('warn', 'JAVA_HOME_MISMATCH', `O JAVA_HOME aponta para o Java ${major}, mas este projeto precisa do Java ${needed}. Se o build falhar, aponte JAVA_HOME para um JDK ${needed} ou defina OVERRIDE_JAVA_VERSION.`);
    } else if (home) {
      childEnv.JAVA_HOME = home;
      if (major !== needed) await log('warn', 'JDK_FALLBACK', `Este projeto precisa do Java ${needed}, que não está instalado; usando o Java ${major}. Para instalar o correto: https://adoptium.net/temurin/releases/?version=${needed}`);
    }
  }
  try {
    if (localSource && await carryNativeProject({ from: localSource, to: work, platform }).catch(() => 0)) await log('info', 'NATIVE_PROJECT_LOCAL', `O projeto nativo ${platform === 'ios' ? 'do iPhone' : 'do Android'} da sua pasta foi usado como ponto de partida, como no ${platform === 'ios' ? 'Xcode' : 'Android Studio'}.`);
    for (const [index, step] of steps.entries()) {
      signal?.throwIfAborted();
      let argv = step.argv;
      if (step.podInstall) {
        const dir = path.dirname((await xcodeContainer(work)).path);
        if (!(await exists(path.join(work, dir, 'Podfile'))) || await exists(path.join(work, dir, 'Pods/Manifest.lock'))) continue;
        argv = ['pod', 'install'];
        step.cwd = dir;
      }
      if (step.gradle && !(await access(path.join(work, 'android/gradlew')).then(() => true, () => false))) throw new RunnerError('NATIVE_PROJECT_MISSING', { platform: 'android' });
      // A compile that runs out of disk dies late and looks like a project failure: refuse before it starts.
      if ((step.gradle || step.xcode) && await freeBytes(work) < NATIVE_MIN_FREE_BYTES) throw new RunnerError('NATIVE_DISK_INSUFFICIENT');
      if (step.gradle || step.xcode) {
        // The files the person keeps out of Git (SDK location, Firebase configuration, signing keys) are what makes the build work in their terminal.
        if (localSource) {
          const skipped = [];
          const carried = await carryLocalFiles({ from: localSource, to: work, platform, onSkip: (relative, bytes) => skipped.push(`${relative} (${Math.ceil(bytes / 1024 / 1024)} MB)`) }).catch(() => []);
          if (skipped.length) await log('warn', 'LOCAL_FILES_SKIPPED', `Arquivos locais grandes demais para levar para a sessão: ${skipped.join(', ')}. O build pode falhar sem eles; coloque-os no projeto ou use um caminho absoluto.`);
          if (carried.length) await log('info', 'LOCAL_FILES_CARRIED', `${carried.length} ${carried.length === 1 ? 'arquivo local' : 'arquivos locais'} da sua pasta levados para esta sessão.\n${carried.join(', ')}`);
        }
        await learnSecrets();
        if (step.gradle && env.ANDROID_HOME === undefined) {
          const chosen = await adoptSdkDir({ work, fallback: childEnv.ANDROID_HOME }).catch(() => null);
          if (chosen && chosen !== childEnv.ANDROID_HOME) pointAtSdk(childEnv, chosen);
        }
        await beforeCompile?.();
      }
      if (step.gradle) {
        const task = await gradleTask(work, stage, profile?.flavor, flavorByStage);
        variant = task.replace(/^assemble/, '').replace(/^./, first => first.toLowerCase());
        argv = [...argv, task];
      }
      if (step.xcode) {
        // Plugin sources are regenerated by the project's own steps, so patch right before compiling.
        const patched = await patchAdvancedHttpHeaders(work);
        if (patched.length) await log('trace', 'IOS_COMPAT_PATCH', `Ajuste de compatibilidade com o Xcode 26 aplicado só nesta sessão: ${patched.join(', ')}.`);
        const container = await xcodeContainer(work);
        argv = ['xcodebuild', container.flag, container.path, ...argv.slice(1)];
        if (physicalDevice) {
          const signing = await appSigningSettings(work, argv, { env: childEnv });
          // The project's own team is kept; else the profile that covers this app id; else the team of this Mac's own development certificate (what Xcode itself offers).
          const found = await developmentTeamFor(signing);
          const team = found ? { id: found } : signing.team ? null : await signingTeam().catch(() => null);
          if (team) {
            argv.push(`DEVELOPMENT_TEAM=${team.id}`);
            await log('info', 'NATIVE_SIGNING_TEAM', `Assinando o app do iPhone com ${team.name ? `a equipe ${team.name}` : 'a equipe de desenvolvimento deste Mac'}.`);
          } else if (!signing.team) await log('warn', 'NATIVE_SIGNING_TEAM_MISSING', 'Nenhuma equipe de desenvolvimento Apple foi encontrada neste Mac: o Xcode vai tentar assinar com a conta dele.');
        } else argv.push(`ARCHS=${await simulatorArch(path.join(work, path.dirname(container.path), 'Pods'))}`);
      }
      const label = commandText(argv);
      await onStep?.({ index, total: steps.length, label });
      await log('info', 'NATIVE_STEP', `Passo ${index + 1} de ${steps.length}: ${label}`);
      const cwd = path.join(work, step.cwd ?? '');
      const execute = async (command, directory = cwd) => {
        const { file, args } = await resolveCommand(command, { work, nodePath, npmCliPath, cliPath });
        const compiles = step.gradle || step.xcode;
        const rawPath = compiles ? await ownedPath(sessionRoot, `native-step-${index + 1}.raw.log`).catch(() => null) : null;
        const before = step.gradle ? await gradleDaemonPids() : undefined;
        try { return await runStep({ file, args, cwd: directory, env: compiles ? withoutCi(childEnv, ciGiven) : childEnv, logStore, secretValues, workspaceRoot: sessionWorkspace(sessionRoot), signal, idleMs, rawPath, beautifier: step.xcode ? beautifier : null }); }
        // The warm daemon this build started outlives it on purpose (the next build is faster); the Runner records it, so it ends with the Runner. One that was already running is not the Runner's and is never touched.
        finally { if (before) for (const pid of await gradleDaemonPids()) if (!before.has(pid)) await childRegistry.remember(pid); }
      };
      let result = await execute(argv);
      while (result.code !== 0) {
        // The tool ran out of disk halfway (xcodebuild, gradle, npm or pod): that is the cause, whatever else its output says.
        if (DISK_FULL_OUTPUT.test(result.output)) {
          await log('error', 'NATIVE_STEP_FAILED', `O passo ${index + 1} falhou por falta de espaço em disco (código ${result.code}): ${label}`);
          throw new RunnerError('NATIVE_DISK_INSUFFICIENT', { step: index + 1, exitCode: result.code });
        }
        const detected = detectNativeCause(result.output, step);
        if (!detected || !policy.shouldRepair(detected.cause)) {
          await log('error', 'NATIVE_STEP_FAILED', `O passo ${index + 1} falhou (código ${result.code}): ${label}`);
          // A step that dies silently on a full disk looks like a project failure: say so when the disk is the likelier cause.
          const free = await freeBytesOf(work);
          if (free < 1024 ** 3) await log('warn', 'DISK_FULL', `O disco está quase cheio (${Math.round(free / 1024 ** 2)} MB livres): o passo pode ter falhado por falta de espaço. Libere espaço em Ajustes e rode de novo.`);
          // O log de eventos só guarda linhas reconhecidas; sem o fim da saída crua a causa real se perde.
          const dump = await saveStepOutput(sessionRoot, index + 1, result.output, secretValues, sessionWorkspace(sessionRoot));
          if (dump) await log('info', 'NATIVE_STEP_OUTPUT', `O fim da saída do passo ${index + 1} foi salvo para consulta.\nArquivo: ${path.basename(dump)}, na pasta da sessão.`);
          // What the tool itself said went wrong goes with the failure, so the person reads the cause and not only that the build failed.
          const cause = buildFailureCause(result.output, step);
          throw new RunnerError(nativeFailureCode(detected?.cause), { step: index + 1, exitCode: result.code, repairs, ...(cause ? { cause: redactValues(cause, secretValues).split(sessionWorkspace(sessionRoot) + path.sep).join('') } : {}) });
        }
        const { repairCode } = NATIVE_CAUSES[detected.cause];
        const applied = await repairNativeCause(detected, { work, platform, argv, execute, childEnv, signal });
        repairs.push({ code: repairCode, step: index + 1, action: applied?.action ?? null });
        await log(applied ? 'warn' : 'error', repairCode, applied ? `O passo ${index + 1} parou por uma falha conhecida e o Runner já corrigiu: ${applied.action}. Os erros acima foram tratados; repetindo o passo.` : 'Reparo automático indisponível nesta máquina.');
        if (!applied) throw new RunnerError(nativeFailureCode(detected.cause), { step: index + 1, exitCode: result.code, repairs });
        signal?.throwIfAborted();
        result = await execute(applied.argv ?? argv);
      }
    }
  } finally { await logStore.close(); }
  return { steps: steps.length, repairs, ...(variant ? { variant } : {}) };
}

/**
 * A pod's http archive that CocoaPods' curl could not finish (some CDNs stall every fresh connection but serve a ranged one):
 * download it again with Range resume until complete, then hand it to CocoaPods' own cache so `pod install` finds it.
 */
export async function downloadResumable(url, file, { env = process.env, open = openDownload, attempts = 40, idleLimit = 5, stallMs = 30000 } = {}) {
  let offset = 0, total = null, idle = 0;
  await writeFile(file, '');
  for (let attempt = 0; attempt < attempts && idle < idleLimit && (total === null || offset < total); attempt++) {
    const before = offset;
    try {
      const response = await open(url, { env, rangeStart: offset || undefined, signal: AbortSignal.timeout(stallMs * 2) });
      if (response.statusCode === 200 && offset) { offset = 0; await writeFile(file, ''); }
      const range = /\/(\d+)$/.exec(String(response.headers?.['content-range'] ?? ''))?.[1];
      total = range ? Number(range) : response.statusCode === 200 && response.headers?.['content-length'] ? Number(response.headers['content-length']) : total;
      for await (const chunk of response) { await appendFile(file, chunk); offset += chunk.length; }
    } catch { /* a stalled or reset connection resumes from the bytes already written */ }
    idle = offset > before ? 0 : idle + 1;
  }
  return total !== null && offset === total ? { bytes: offset } : null;
}

const PRIME_RUBY = `
require 'cocoapods'; require 'tmpdir'
archive, url, name = ARGV
request = Pod::Downloader::Request.new(name: name, params: { http: url })
cache = Pod::Downloader::Cache.new(Pod::Config.instance.cache_root + 'Pods')
Dir.mktmpdir do |dir|
  Pod::Downloader.for_target(Pathname(dir), { http: "file://#{archive}" }).download
  file = Dir[File.join(dir, '*.podspec'), File.join(dir, '*.podspec.json')].first or abort 'podspec not found'
  spec = Pod::Specification.from_file(Pathname(file))
  opts = { name: name, params: { http: url } }
  cache.send(:copy_and_clean, Pathname(dir), cache.send(:path_for_pod, request, **opts), spec)
  cache.send(:write_spec, spec, cache.send(:path_for_spec, request, **opts))
end`;

/** The Ruby that runs CocoaPods: a gem binstub's own interpreter, or the one a wrapper script (Homebrew) execs with its GEM_HOME. */
async function cocoaPodsRuby(podFile, env) {
  const text = await readFile(podFile, 'utf8').catch(() => '');
  const gemHome = /GEM_HOME="([^"]+)"/.exec(text)?.[1];
  const exec = /exec "([^"]+)"/.exec(text)?.[1];
  const script = exec ? await readFile(exec, 'utf8').catch(() => '') : text;
  const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(script);
  const ruby = shebang ? (shebang[1].endsWith('/env') ? shebang[2] ?? 'ruby' : shebang[1]) : 'ruby';
  return { ruby: ruby.startsWith('/') ? ruby : await resolveBinary(ruby, { env }).catch(() => ruby), env: gemHome ? { ...env, GEM_HOME: gemHome } : env };
}

export async function recoverPodDownload({ pod, url, directory, env = process.env, download = downloadResumable, prime }) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    // CocoaPods tells the archive type from the file name: keep the URL's own.
    const archive = path.join(directory, path.basename(new URL(url).pathname) || `${pod}.archive`);
    if (!(await download(url, archive, { env }))) return false;
    if (prime) return await prime({ archive, url, pod });
    const { ruby, env: rubyEnv } = await cocoaPodsRuby(await resolveBinary('pod', { env }), env);
    await execFileAsync(ruby, ['-e', PRIME_RUBY, archive, url, pod], { env: rubyEnv, timeout: 120000, maxBuffer: 1024 * 1024 });
    return true;
  } catch { return false; } finally { await rm(directory, { recursive: true, force: true }); }
}

/** One sdkmanager run with the answers its prompts need ("y"); its exit code, or 1 when it could not start. */
function runSdkmanager(sdkmanager, args, { childEnv, hostPlatform, signal }) {
  return new Promise(resolve => {
    const target = spawnTarget(sdkmanager, args, { env: childEnv });
    const child = spawn(target.file, target.args, { ...target.options, env: childEnv, shell: false, detached: hostPlatform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    const idle = createIdleDeadline(SDKMANAGER_IDLE_MS, kill, { ceilingMs: LONG_OPERATION_CEILING_MS, onCeiling: kill });
    signal?.addEventListener('abort', kill, { once: true });
    if (signal?.aborted) kill();
    for (const stream of [child.stdout, child.stderr]) stream.on('data', () => idle.touch());
    const finish = result => { idle.clear(); signal?.removeEventListener('abort', kill); resolve(result); };
    child.stdin.on('error', () => {});
    child.stdin.end('y\n'.repeat(32)); child.once('error', () => finish(1)); child.once('close', finish);
  });
}

/** Idempotent repair for one detected cause, confined to the session workspace or the tool's own user location; null when impossible. */
export async function repairNativeCause(detected, { work, platform, argv, execute, childEnv, signal, hostPlatform = process.platform, installTools = defaultInstallTools }) {
  const podDirectory = async () => path.join(work, path.dirname((await xcodeContainer(work)).path));
  switch (detected.cause) {
    case 'pods-out-of-sync':
    case 'pods-specs-outdated': {
      const command = detected.cause === 'pods-out-of-sync' ? ['pod', 'install'] : ['pod', 'install', '--repo-update'];
      return (await execute(command, await podDirectory())).code === 0 ? { action: command.join(' ') } : null;
    }
    case 'pods-incomplete': {
      const podsRoot = path.join(await podDirectory(), 'Pods'), target = path.resolve(podsRoot, detected.pod);
      if (!/^[\w.-]+$/.test(detected.pod) || path.dirname(target) !== podsRoot) return null;
      await rm(target, { recursive: true, force: true });
      return (await execute(['pod', 'install'], path.dirname(podsRoot))).code === 0 ? { action: `Pod ${detected.pod} refeito (pod install)` } : null;
    }
    case 'pods-download': {
      if (!detected.url) return { action: `download de ${detected.pod} repetido` };
      const saved = await recoverPodDownload({ ...detected, directory: path.join(work, '.runner-pod-download'), env: childEnv });
      return saved ? { action: `o download de ${detected.pod} parou no servidor e foi retomado até completar` } : null;
    }
    case 'derived-data-stale':
      await rm(path.join(work, DERIVED_DATA), { recursive: true, force: true });
      return { action: `rm ${DERIVED_DATA} (sessão)` };
    case 'web-assets-stale': // never `cap sync`
      return (await execute(['npx', 'cap', 'copy', platform], work)).code === 0 ? { action: `npx cap copy ${platform}` } : null;
    case 'gradle-cache-corrupt':
      await execute([...gradleLauncher(hostPlatform), '-p', 'android', '--stop'], work);
      return { action: 'gradlew --stop; clean', argv: [...argv.slice(0, -1), 'clean', argv.at(-1)] };
    case 'jdk-incompatible': {
      const home = await installedJdk(detected.javaMajor);
      if (!home) return null;
      const key = pathKeyOf(childEnv);
      childEnv.JAVA_HOME = home; childEnv[key] = [path.join(home, 'bin'), childEnv[key]].join(path.delimiter);
      return { action: `JAVA_HOME=JDK ${detected.javaMajor} instalado` };
    }
    case 'sdk-licenses':
    case 'sdk-packages': {
      // Only what the project's Gradle reported: its packages, or the license prompt for its components and then the packages it listed.
      const runs = detected.cause === 'sdk-packages' ? [detected.packages] : [['--licenses'], ...(detected.packages?.length ? [detected.packages] : [])];
      if (runs.some(args => !args.length || args.some(item => item !== '--licenses' && !/^[a-z-]+(?:;[\w.-]+)?$/.test(item)))) return null;
      const sdk = childEnv.ANDROID_HOME;
      let manager = await findSdkManager(sdk, hostPlatform);
      let installed = false;
      // The Android Studio SDK often has no Command-line Tools (or only an old one): they are added to that SDK, and nothing else of it changes.
      if (!manager || manager.legacy) {
        const placed = await installTools({ sdk, signal, platform: hostPlatform }).catch(() => null);
        if (placed) { manager = { file: placed, legacy: false }; installed = true; }
      }
      if (!manager) return null;
      for (const args of runs) if (await runSdkmanager(manager.file, args, { childEnv, hostPlatform, signal }) !== 0) return null;
      return { action: `${installed ? 'Command-line Tools instalado no Android SDK; ' : ''}sdkmanager ${runs.map(args => args.join(' ')).join(' e ')}` };
    }
    default: return null;
  }
}
