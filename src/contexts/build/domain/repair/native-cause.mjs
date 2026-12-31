 // session-scoped Xcode derived data inside the workspace

/** Detects a known native cause (domain/repair/native-repair.mjs) from the tool's own output; null when unknown. */
export function detectNativeCause(output, step = {}) {
  // CocoaPods gave up on a download (any step that runs `pod install`, even through a project script): the same step runs again.
  const download = /\[!\] Failed to download '([\w.-]+)'/.exec(output);
  if (download) {
    const url = /curl\b[^\n]*?\s(https:\/\/[^\s'"]+)/.exec(output.slice(download.index))?.[1];
    return { cause: 'pods-download', pod: download[1], ...(url ? { url } : {}) };
  }
  // The list of pods did not come: its site stalled, and asking again is all there is to do.
  if (/CDN: trunk (?:Repo update failed|URL couldn't be downloaded)/.test(output)) return { cause: 'pods-download' };
  // A busy computer interrupted a script while it wrote: nothing is wrong with the project, and the same step runs again.
  if (/: Interrupted system call$/m.test(output)) return { cause: 'interrupted' };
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
