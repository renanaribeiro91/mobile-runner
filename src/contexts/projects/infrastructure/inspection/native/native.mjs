// @ts-check
// Read-only facts about a Capacitor project's native side, taken from source text. Nothing here runs
// project code: a capacitor.config.ts is read for literal values only, never evaluated.

const literal = (source, key) => new RegExp(`\\b${key}\\s*:\\s*(['"\`])([^'"\`\\n]{1,200})\\1`).exec(source)?.[2] ?? null;

/** appId, appName and webDir from capacitor.config.(json|ts|js); values built at runtime stay null. */
export function capacitorConfigFacts(source, file) {
  if (file.endsWith('.json')) {
    let config = null;
    try { config = JSON.parse(source); } catch { /* reported as null fields */ }
    const text = value => typeof value === 'string' && value.length <= 200 ? value : null;
    return { file, appId: text(config?.appId), appName: text(config?.appName), webDir: text(config?.webDir),
      liveServer: typeof config?.server?.url === 'string' };
  }
  return { file, appId: literal(source, 'appId'), appName: literal(source, 'appName'), webDir: literal(source, 'webDir'),
    liveServer: /\bserver\s*:\s*\{[^}]*\burl\s*:/.test(source) };
}

/** Capacitor major version and native plugins declared in package.json. */
export function capacitorPackageFacts(pkg) {
  const dependencies = { ...pkg?.devDependencies, ...pkg?.dependencies };
  const version = dependencies['@capacitor/core'] ?? dependencies['@capacitor/cli'] ?? null;
  const plugins = Object.keys(dependencies).filter(name => /^@capacitor\/(?!(core|cli|android|ios)$)/.test(name)
    || /^@capacitor-community\//.test(name) || /^cordova-plugin-/.test(name) || /capacitor-plugin/.test(name)).sort();
  return { version: typeof version === 'string' ? version : null, major: Number(/(\d+)/.exec(version ?? '')?.[1]) || null, plugins };
}

/** Top-level `name { ... }` blocks inside the first `<block> {` of a Gradle file, with their bodies. */
function gradleBlocks(source, block) {
  const start = new RegExp(`\\b${block}\\s*\\{`).exec(source);
  if (!start) return [];
  let depth = 1, at = start.index + start[0].length, name = '', nameStart = -1;
  const found = [];
  for (; at < source.length && depth > 0; at++) {
    const char = source[at];
    if (char === '{') {
      if (depth === 1) {
        const head = source.slice(Math.max(0, at - 160), at);
        name = /(?:create\(\s*["']|register\(\s*["']|getByName\(\s*["']|\b)([A-Za-z][A-Za-z0-9_]*)["']?\s*\)?\s*$/.exec(head)?.[1] ?? '';
        nameStart = at + 1;
      }
      depth++;
    } else if (char === '}') {
      depth--;
      if (depth === 1 && name) { found.push({ name, body: source.slice(nameStart, at) }); name = ''; }
    }
  }
  return found;
}

const gradleValue = (source, key) => new RegExp(`\\b${key}\\s*(?:=\\s*)?["']([^"'\\n]{1,200})["']`).exec(source)?.[1] ?? null;

/** applicationId, flavors and build types from android/app/build.gradle(.kts); `variables` is android/variables.gradle. */
export function androidFacts(source, variables = '') {
  const flavors = gradleBlocks(source, 'productFlavors').map(({ name, body }) => ({
    name, applicationId: gradleValue(body, 'applicationId'), applicationIdSuffix: gradleValue(body, 'applicationIdSuffix'),
    dimension: gradleValue(body, 'dimension') }));
  const declaredTypes = gradleBlocks(source, 'buildTypes').map(item => item.name);
  return {
    applicationId: gradleValue(/\bdefaultConfig\s*\{[\s\S]*?\n\s*\}/.exec(source)?.[0] ?? '', 'applicationId'),
    namespace: gradleValue(source, 'namespace'),
    flavors,
    buildTypes: [...new Set(['debug', 'release', ...declaredTypes])],
    minSdk: minSdkOf(source, variables),
  };
}

// Capacitor templates write `minSdkVersion rootProject.ext.minSdkVersion` and set the number in variables.gradle.
// Only an active, whole-line declaration counts: comments and expressions ("21 + 3") are not resolved statically.
const withoutComments = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
function minSdkOf(source, variables) {
  const declared = /^\s*minSdk(?:Version)?\s*(?:=\s*)?([\w.]+)\s*;?\s*$/m.exec(withoutComments(source))?.[1];
  if (!declared) return null;
  if (/^\d+$/.test(declared)) return Number(declared);
  const name = declared.split('.').pop();
  return Number(new RegExp(`^\\s*${name}\\s*=\\s*(\\d+)\\s*;?\\s*$`, 'm').exec(withoutComments(variables))?.[1]) || null;
}

/** Gradle tasks the Runner can run: one per flavor and build type, or plain build types without flavors. */
export function androidTasks(facts) {
  const cap = text => text[0].toUpperCase() + text.slice(1);
  const types = facts.buildTypes.filter(type => ['debug', 'release'].includes(type));
  return facts.flavors.length
    ? facts.flavors.flatMap(flavor => types.map(type => `assemble${cap(flavor.name)}${cap(type)}`))
    : types.map(type => `assemble${cap(type)}`);
}

/** The Apple teams a project signs with, as written in it; a value that comes from a variable is not one. @param {string} pbxproj */
export const declaredTeams = pbxproj => [...new Set([...pbxproj.matchAll(/\bDEVELOPMENT_TEAM(?:\[[^\]]*\])?"? = "?([A-Z0-9]{10})"?;/g)].map(match => match[1]))];

/** Bundle ids and deployment target from project.pbxproj; schemes come from the shared .xcscheme files. */
export function iosFacts(pbxproj, files) {
  const bundleIds = [...new Set([...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([\w.$()-]+)"?;/g)].map(match => match[1]))]
    .filter(id => !/Tests?$/.test(id));
  const schemes = [...new Set(files.map(file => /\/xcshareddata\/xcschemes\/([^/]+)\.xcscheme$/.exec(file)?.[1]).filter(Boolean))].sort();
  return {
    bundleIds,
    deploymentTarget: /IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+);/.exec(pbxproj)?.[1] ?? null,
    schemes,
    dependencies: files.some(file => /(^|\/)ios\/App\/Podfile$/.test(file)) ? 'cocoapods'
      : files.some(file => /(^|\/)ios\/App\/CapApp-SPM\/Package\.swift$/.test(file)) ? 'swift-package-manager' : 'none',
  };
}
