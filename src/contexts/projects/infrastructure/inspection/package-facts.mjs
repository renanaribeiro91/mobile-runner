import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { gitBlobFact } from '../../../source/infrastructure/evidence/source-evidence.mjs';
import { gitText } from './git.mjs';
import { androidFacts, androidTasks, capacitorConfigFacts, capacitorPackageFacts, iosFacts } from './native.mjs';

const { posix } = path;
const CAPACITOR_CONFIGS = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json'];
const NODE_VERSION_FILES = ['.nvmrc', '.node-version'];
const GRADLE_FILES = ['build.gradle', 'build.gradle.kts'];
const NODE_RANGE = /^(?:>=|\^|~)?\s*\d+(?:\.\d+){0,2}$/;
const XCODE_CONTAINERS = [/^(ios\/(?:App\/)?[^/]+\.xcworkspace)\//, /^(ios\/(?:App\/)?[^/]+\.xcodeproj)\//];
const NODE_VERSION_BYTES = 4096;
const XCODE_PROJECT_BYTES = 4 * 1024 * 1024;

export function parseJson(source) {
  try { return JSON.parse(source); }
  catch { throw new RunnerError('INSPECTION_INVALID'); }
}

/** The files of one commit. Every read that says something about a project leaves its evidence in `facts`. */
export function createRevision({ checkout, sha, tree }) {
  const read = (name, options) => gitText(checkout, sha, tree, name, options);
  return { names: [...tree.files.keys()], has: name => tree.files.has(name), read,
    async evidence(facts, name, consumer, options) {
      const source = await read(name, options);
      facts.push(gitBlobFact(source, sha, name, consumer));
      return source;
    } };
}

/** What a package.json and the files beside it say: which kind of app it is and the Node it asks for. */
export async function readPackage(revision, packagePath, facts) {
  const root = posix.dirname(packagePath), at = name => root === '.' ? name : posix.join(root, name);
  const first = names => names.map(at).find(revision.has);
  const pkg = parseJson(await revision.evidence(facts, packagePath, 'project-inspector'));
  requireCondition(pkg && typeof pkg === 'object' && !Array.isArray(pkg), 'INSPECTION_INVALID');
  const engine = typeof pkg.engines?.node === 'string' ? pkg.engines.node.trim() : '';
  const files = { angular: first(['angular.json']), ionic: first(['ionic.config.json']), capacitor: first(CAPACITOR_CONFIGS), nodeVersion: first(NODE_VERSION_FILES), gradle: first(GRADLE_FILES.map(name => `android/app/${name}`)),
    xcode: revision.names.find(name => name.startsWith(`${at('ios')}/`) && name.endsWith('.xcodeproj/project.pbxproj')) };
  return { root, at, pkg, files, nodeEngine: NODE_RANGE.test(engine) ? engine : null };
}

export const readNodeVersion = (revision, { files }, facts) => files.nodeVersion && revision.evidence(facts, files.nodeVersion, 'toolchain', { maxBytes: NODE_VERSION_BYTES });

async function readAndroid(revision, { at, files }, facts) {
  if (!files.gradle) return null;
  const gradle = await revision.evidence(facts, files.gradle, 'android-inspector');
  const variables = at('android/variables.gradle');
  const found = androidFacts(gradle, revision.has(variables) ? await revision.evidence(facts, variables, 'android-inspector') : '');
  return { ...found, tasks: androidTasks(found) };
}

async function readIos(revision, { root, at, files }, facts) {
  if (!files.xcode) return null;
  const project = await revision.evidence(facts, files.xcode, 'ios-inspector', { maxBytes: XCODE_PROJECT_BYTES });
  const inside = revision.names.filter(name => name.startsWith(`${at('ios')}/`)).map(name => root === '.' ? name : name.slice(root.length + 1));
  const container = XCODE_CONTAINERS.map(pattern => inside.map(name => pattern.exec(name)?.[1]).find(found => found && !/\/Pods\./.test(found))).find(Boolean) ?? null;
  return { ...iosFacts(project, inside), container };
}

/** The native projects of a Capacitor app; null when it has none. */
export async function readNative(revision, project, facts) {
  const { pkg, files } = project;
  if (!files.capacitor) return null;
  const config = await revision.evidence(facts, files.capacitor, 'capacitor-inspector');
  return { capacitor: { ...capacitorConfigFacts(config, files.capacitor), ...capacitorPackageFacts(pkg) },
    android: await readAndroid(revision, project, facts), ios: await readIos(revision, project, facts) };
}
