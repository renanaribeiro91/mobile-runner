import { createHash } from 'node:crypto';
import { requireCondition } from '../../../shared/domain/errors.mjs';
import { commandText, expandArguments } from '../../../shared/domain/pipeline.mjs';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { portFree } from '../../../shared/process/ports.mjs';
import { chooseDeviceHost } from '../../device-route/infrastructure/device-host.mjs';
import { ANDROID_USER_CHOICE } from '../../devices/infrastructure/android/android-profiles.mjs';
import { listTargets } from '../../devices/infrastructure/device-targets.mjs';
import { resolveRunProfile } from '../../projects/application/run-profile.mjs';
import { resolveProjectRun } from '../../projects/domain/project-run.mjs';
import { dependencyKey } from '../../source/infrastructure/dependency-key.mjs';
import { stageGitSource } from '../../source/infrastructure/git-sources.mjs';
import { pingRegistry } from '../../source/infrastructure/registry.mjs';
import { whatOf } from '../../toolchain/domain/check-copy.mjs';
import { resolveNode } from '../../toolchain/infrastructure/node/resolve-node.mjs';
import { forgetToolProbes, javaProbe, xcodeProbe } from '../../toolchain/infrastructure/tool-probes.mjs';
import { computeSessionPlanDigest } from '../domain/plan-digest.mjs';
import { findIdenticalSession } from './identical-session.mjs';
import { checkBranch, checkNode } from './plan/check-code.mjs';
import { checkConfig, checkStage } from './plan/check-configuration.mjs';
import { checkRegistry, checkWorkspace, settleRegistry } from './plan/check-dependencies.mjs';
import { checkRemote } from './plan/check-links.mjs';
import { checkDisk, checkPort } from './plan/check-machine.mjs';
import { checkPlatform } from './plan/check-platform.mjs';
import { diagnostic } from './plan/plan-report.mjs';
import { shownVersionOf } from './plan/revision-facts.mjs';
import { fixedPortConflict } from './port-conflict.mjs';

const DEVICE_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const SHOWN_PLAN_MS = 30000;
/** The last READY plan of each choice, in this process: Start reuses it instead of asking git, the registry and the devices again. */
const shownPlans = new Map();

/** What the checks read and find out, in one place: each check fills its part and the next ones read it. */
function createPlan(facts) {
  const plan = { ...facts, items: [], timings: {}, evidence: { selection: facts.selection },
    repository: undefined, gitSource: undefined, sourceRoot: undefined, contract: undefined, selectedPackageText: undefined, nodeRuntime: undefined, runProfile: undefined,
    registryCheck: undefined, npmHost: undefined, projectContract: undefined, projectContractText: undefined, pipelineVariables: undefined, projectRun: undefined,
    nativeFacts: null, chosenDevice: null,
    /** The commands as the session runs them: the contract's variables replaced, the port once it is observed. */
    showPipeline(server = {}) {
      const shown = argv => commandText(expandArguments(argv, { ...plan.pipelineVariables, ...server }));
      plan.evidence.pipeline = { steps: (plan.runProfile?.steps ?? []).map(shown), start: plan.runProfile?.command ? shown(plan.runProfile.command) : null };
    },
    branchPending: what => plan.items.find(item => item.id === 'branch')?.status === 'blocked'
      ? `Corrija a versão do código para conferir ${what}.` : `Escolha a versão do código para conferir ${what}.`,
    /** The Web run of this environment, which Live Reload on a device serves. */
    liveWebProfile() {
      const { stage, variant } = plan.selection;
      const web = resolveProjectRun(plan.projectContract, { environment: stage, variant, platform: 'web' }, { scripts: JSON.parse(plan.selectedPackageText)?.scripts ?? {} });
      return { web, profile: resolveRunProfile(plan.repository, { platform: 'web', stage, variant }, web.profile, plan.selectedPackageText, { contract: Boolean(plan.projectContract) }) };
    },
  };
  return plan;
}

/** Runs one check into its own place in the report; durations stay outside the items: they explain a slow plan without making it non-deterministic. */
async function runCheck(plan, id, action) {
  const item = { id };
  plan.items.push(item);
  const started = performance.now();
  try { Object.assign(item, await action(plan)); }
  catch (error) { Object.assign(item, diagnostic(id, error)); }
  finally { plan.timings[id] = Math.round(performance.now() - started); }
}

/**
 * Read-only preflight for a RunIntent. A BLOCKED report includes a diagnostic
 * fingerprint, but no valid PlanDigest. The final digest requires proof of the
 * staged commit, dependencyKey and materialized config digest.
 */
export async function planSession(input, options = {}) {
  const {
    root = dataDir, env = process.env, secretBridge, platform = process.platform,
    portProbe = portFree, portConflict = fixedPortConflict, runtimeResolver = resolveNode,
    stageSource = stageGitSource, fingerprintDependencies = dependencyKey,
    toolProbes = { java: () => javaProbe(), xcode: () => xcodeProbe() }, deviceList = listTargets,
    registryPing = pingRegistry, diskStat = async directory => ({ bavail: await freeBytesOf(directory), bsize: 1 }), pruneSafe = null, deviceHost = chooseDeviceHost, install = input?.install === true,
  } = options;
  // "Verificar de novo" and a window coming back to focus ask for fresh probes: an Xcode updated meanwhile, a switched selection, a Java installed by hand.
  if (input?.fresh === true) forgetToolProbes();
  if (env === process.env) await detectSystemProxy();
  requireCondition(input?.device === undefined || input.device === null || input.device === '' || (typeof input.device === 'string' && DEVICE_ID.test(input.device)), 'COMMAND_INVALID', { field: 'device', reason: 'o identificador do aparelho tem caracteres que nenhum aparelho usa; escolha-o na lista de aparelhos.' });
  const selection = {
    repositoryId: input?.repositoryId,
    stage: input?.stage,
    platform: input?.platform,
    variant: input?.variant ?? '',
    sourceMode: input?.sourceMode ?? 'local',
    ref: input?.ref,
    ...(input?.branchSide === 'local' || input?.branchSide === 'remote' ? { branchSide: input.branchSide } : {}),
    ...(typeof input?.device === 'string' && input.device ? { device: input.device } : {}),
    ...(ANDROID_USER_CHOICE.test(String(input?.androidUser)) ? { androidUser: String(input.androidUser) } : {}),
    ...(Array.isArray(input?.links) && input.links.length ? { links: input.links.filter(link => typeof link?.repositoryId === 'string').map(({ repositoryId, sourceMode, ref }) => ({ repositoryId, sourceMode: sourceMode === 'ref' ? 'ref' : 'local', ...(sourceMode === 'ref' && typeof ref === 'string' ? { ref } : {}) })) } : {}),
  };
  const shownKey = JSON.stringify([root, selection, install]);
  // Start asks again right after the screen showed this plan: what it read a moment ago stands, and Start itself re-reads the commit, the dependencies and the variables.
  const shownPlan = options.reuseShown === true && input?.fresh !== true ? shownPlans.get(shownKey) : undefined;
  if (shownPlan && Date.now() - shownPlan.at < SHOWN_PLAN_MS) return shownPlan.report;
  // A native session loads the project's dev server through the Runner (Desenvolver: the folder, Testar uma branch: a fixed branch); installing leaves a complete app that does not.
  const served = selection.platform !== 'web' && !install;
  const plan = createPlan({ root, env, secretBridge, platform, portProbe, portConflict, runtimeResolver, stageSource, fingerprintDependencies, toolProbes, deviceList, registryPing, diskStat, pruneSafe,
    deviceHost, install, selection, served, planLinked: intent => planSession(intent, options) });
  for (const [id, action] of [['branch', checkBranch], ['node', checkNode], ['registry', checkRegistry], ['config', checkConfig], ['stage', checkStage]]) await runCheck(plan, id, action);
  // From here on nothing waits for its neighbour: the dependencies, the linked projects, the devices, the disk and the port are read at the same time.
  await Promise.all([['workspace', checkWorkspace], ['remote', checkRemote], ['platform', checkPlatform], ['disk', checkDisk], ['port', checkPort]].map(([id, action]) => runCheck(plan, id, action)));
  await settleRegistry(plan);
  const { items, evidence, timings, npmHost, chosenDevice, sourceRoot, gitSource, repository } = plan;

  // The free space in the disk's message moves with every file written: the fingerprint names the diagnostic, not the figure.
  const stable = items.map(item => item.id === 'disk' ? { id: item.id, status: item.status, code: item.code } : item);
  const preflightFingerprint = createHash('sha256').update(JSON.stringify({ evidence: Object.fromEntries(Object.entries(evidence).sort(([a], [b]) => a.localeCompare(b))), items: stable })).digest('hex');
  /** What the screens show beside the branch; it is not evidence, so it is not part of the digest. */
  const shownVersion = await shownVersionOf(sourceRoot, gitSource, repository?.manifest?.packageRoot);
  const proven = {
    ...(evidence.commitSha ? { commitSha: evidence.commitSha } : {}),
    ...(evidence.dependencyKey ? { dependencyKey: evidence.dependencyKey } : {}),
    ...(evidence.configDigest ? { configDigest: evidence.configDigest, ...(evidence.configParts ? { configParts: evidence.configParts } : {}) } : {}),
    ...(evidence.sourceGraph ? { sourceGraph: evidence.sourceGraph, runnerSourceHash: evidence.runnerSourceHash } : {}),
  };
  const described = items.map(item => ({ ...item, what: whatOf(item.id, npmHost) }));
  // Not evidence, so not part of the digest: the screens and the agent open this session instead of starting a second one.
  const running = (await findIdenticalSession(root, input, { commitSha: evidence.commitSha, deviceList: async () => chosenDevice ? [chosenDevice] : deviceList(selection.platform) }).catch(() => null)) ?? null;
  // Only a report whose every check is ok/warn and whose proofs exist may authorize Start.
  const ready = items.every(item => ['ok', 'warn'].includes(item.status)) &&
    proven.commitSha && proven.dependencyKey && proven.configDigest;
  if (!ready) shownPlans.delete(shownKey);
  if (!ready) return { status: items.some(item => item.status === 'blocked') ? 'BLOCKED' : 'INCOMPLETE',
    items: described, planDigest: null, evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
  const report = { status: 'READY', items: described, planDigest: computeSessionPlanDigest(input, proven), evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
  shownPlans.set(shownKey, { at: Date.now(), report });
  if (shownPlans.size > 20) shownPlans.delete(shownPlans.keys().next().value);
  return report;
}
