// @ts-check
import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { WDA_VERSION } from '../../../../../toolchain/infrastructure/install/apple/webdriveragent/install-webdriveragent.constants.mjs';
import { deviceFailure, reasonOf, runLogged } from './wda-output.mjs';
import { agentSource } from './wda-source.mjs';
import { AGENT_SOURCE_VERSION } from './wda-source.constants.mjs';

/** @type {Map<string, string>} The build of each Xcode program, as it last answered. */
const xcodeBuilds = new Map();

/** The builds going on now, by folder. */
const builds = new Map();

export const agentEnv = () => ({ PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' });

export async function tool(/** @type {string | undefined} */ given, /** @type {string} */ name) {
  if (given) return given;
  try { return await resolveBinary(name, { extraDirs: ['/usr/bin'] }); } catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: name }); }
}

async function locate(/** @type {string} */ derived) {
  const products = path.join(derived, 'Build', 'Products');
  const found = (await readdir(products).catch(() => /** @type {string[]} */ ([]))).find(name => name.endsWith('.xctestrun'));
  return found ? path.join(products, found) : undefined;
}

/** The xctestrun of a finished build: the marker is written last, so a build cut short is never reused. */
async function built(/** @type {string} */ derived) {
  return await access(path.join(derived, 'built')).then(() => true, () => false) ? locate(derived) : undefined;
}

/**
 * The build of the agent, cached per Xcode (and team, architecture and phone for a physical iPhone).
 * @param {{ root: string, install: typeof import('../../../../../toolchain/infrastructure/install/apple/webdriveragent/install-webdriveragent.mjs').installWebDriverAgent, xcodebuild?: string, buildIdleMs: number, onBuilding: () => void,
 *   spawnImpl: typeof import('../../../../../../shared/process/execution/child/child.mjs').spawn, registry: import('../client/wda-agent.d.mts').ProcessRegistry }} deps
 */
export function createWdaBuild({ root, install, xcodebuild, buildIdleMs, onBuilding, spawnImpl, registry }) {
  const env = agentEnv();

  async function readXcodeBuild(/** @type {string} */ program) {
    const run = runLogged(program, ['-version'], { env, timeoutMs: 60000, spawnImpl });
    const code = await run.done, lines = run.tail();
    const build = /Build version (\S+)/.exec(lines.join('\n'))?.[1];
    if (code !== 0 || !build) throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'xcode' });
    return build;
  }

  /** `Build version 17F42` of the selected Xcode: the build is cached per Xcode, so an update rebuilds. Asking takes over 1 s: the answer known is used at once and asked again behind it, for the next opening. */
  async function xcodeBuild() {
    const program = await tool(xcodebuild, 'xcodebuild');
    const known = xcodeBuilds.get(program);
    const asked = readXcodeBuild(program).then(build => { xcodeBuilds.set(program, build); return build; }, error => { xcodeBuilds.delete(program); throw error; });
    if (known) asked.catch(() => {});
    return { program, build: known ?? await asked };
  }

  async function ensureBuilt(/** @type {import('../client/wda-agent.d.mts').DeviceTarget | undefined} */ device) {
    const { program, build } = await xcodeBuild();
    const derived = path.join(root, WDA_VERSION, device ? `build-device-${build}-${device.team}-${device.arch}-${device.hardwareUdid}-runner${AGENT_SOURCE_VERSION}` : `build-${build}`);
    const existing = await built(derived);
    if (existing) return { program, xctestrun: existing };
    // Two sessions on two Simulators share one build: the second waits for the first.
    if (!builds.has(derived)) {
      onBuilding();
      builds.set(derived, (async () => {
        const { source: pinned } = await install({ root });
        // A physical iPhone's agent carries the relay of the app's route to this Mac (the iPhone's `adb reverse`) and light frames for Wi-Fi; a Simulator shares the Mac's network and needs neither.
        const source = device ? await agentSource(pinned) : pinned;
        await rm(derived, { recursive: true, force: true });
        await mkdir(derived, { recursive: true, mode: 0o700 });
        const common = ['-derivedDataPath', derived];
        const tail = ['GCC_TREAT_WARNINGS_AS_ERRORS=0', 'COMPILER_INDEX_STORE_ENABLE=NO'];
        const args = ['build-for-testing', '-project', path.join(source, 'WebDriverAgent.xcodeproj'), '-scheme', 'WebDriverAgentRunner',
          ...(device
            ? ['-destination', `id=${device.hardwareUdid}`, ...common, '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration', 'CODE_SIGN_STYLE=Automatic',
              `DEVELOPMENT_TEAM=${device.team}`, `PRODUCT_BUNDLE_IDENTIFIER=${device.bundleId}`, ...tail]
            : ['-destination', 'generic/platform=iOS Simulator', ...common, 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', 'CODE_SIGN_IDENTITY=', ...tail])];
        const run = runLogged(program, args, { env, idleMs: buildIdleMs, spawnImpl, registry });
        const code = await run.done, lines = run.tail();
        const text = lines.join('\n');
        if (/license|first launch|agree/i.test(text) && code !== 0) throw new RunnerError('NATIVE_XCODE_FIRST_LAUNCH');
        const xctestrun = code === 0 ? await locate(derived) : undefined;
        if (!xctestrun) throw device ? deviceFailure(lines, 'WDA_BUILD_FAILED') : new RunnerError('WDA_BUILD_FAILED', { reason: reasonOf(lines) || `o xcodebuild terminou com código ${code}` });
        await writeFile(path.join(derived, 'built'), `${WDA_VERSION}\n`);
        return xctestrun;
      })().finally(() => builds.delete(derived)));
    }
    return { program, xctestrun: await builds.get(derived) };
  }

  return { ensureBuilt };
}
