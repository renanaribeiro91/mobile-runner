import { exec as execFileAsync } from '../../../../../shared/process/execution/child.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

export const DERIVED_DATA = '.runner-derived';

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
