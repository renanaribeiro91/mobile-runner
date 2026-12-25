import { createHash } from 'node:crypto';
import { commandText, expandArguments } from '../../../shared/domain/sessions/pipeline.mjs';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { portFree } from '../../../shared/process/ports/ports.mjs';
import { chooseDeviceHost } from '../../device-route/infrastructure/host/device-host.mjs';
import { macTeams } from '../../devices/infrastructure/ios/device/signing-team.mjs';
import { listTargets } from '../../devices/infrastructure/inventory/device-targets.mjs';
import { resolveRunProfile } from '../../projects/application/execution/run-profile.mjs';
import { resolveProjectRun } from '../../projects/domain/project-run.mjs';
import { dependencyKey } from '../../source/infrastructure/dependencies/dependency-key.mjs';
import { stageGitSource } from '../../source/infrastructure/git/git-sources.mjs';
import { pingRegistry } from '../../source/infrastructure/dependencies/registry.mjs';
import { whatOf } from '../../toolchain/domain/check-copy.mjs';
import { servingJdk } from '../../toolchain/infrastructure/java/jdk.mjs';
import { resolveNode } from '../../toolchain/infrastructure/node/resolve-node.mjs';
import { forgetToolProbes, javaProbe, xcodeProbe } from '../../toolchain/infrastructure/environment/tool-probes.mjs';
import { computeSessionPlanDigest } from '../domain/plan-digest.mjs';
import { findIdenticalSession } from './identical-session.mjs';
import { checkBranch } from './plan/check-code.mjs';
import { checkConfig, checkStage } from './plan/check-configuration.mjs';
import { checkRegistry, checkWorkspace, settleRegistry } from './plan/check-dependencies.mjs';
import { checkRemote } from './plan/check-links.mjs';
import { checkDisk, checkPort } from './plan/check-machine.mjs';
import { checkNode } from './plan/check-node.mjs';
import { checkPlatform } from './plan/check-platform.mjs';
import { diagnostic } from './plan/plan-report.mjs';
import { planSelection } from './plan/plan-selection.mjs';
import { shownVersionOf } from './plan/revision-facts.mjs';
import { fixedPortConflict } from './port-conflict.mjs';

const SHOWN_PLAN_MS = 30000;
const MAX_SHOWN_PLANS = 20;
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

/** The checks in the order the screens show them. The first ones feed each other; the rest are read at the same time: the dependencies, the linked projects, the devices, the disk and the port. */
const IN_ORDER = [['branch', checkBranch], ['node', checkNode], ['registry', checkRegistry], ['config', checkConfig], ['stage', checkStage]];
const TOGETHER = [['workspace', checkWorkspace], ['remote', checkRemote], ['platform', checkPlatform], ['disk', checkDisk], ['port', checkPort]];
const PROOFS = ['commitSha', 'dependencyKey', 'configDigest'];

function provenBy(evidence) {
  const proven = Object.fromEntries(PROOFS.filter(name => evidence[name]).map(name => [name, evidence[name]]));
  if (evidence.configDigest && evidence.configParts) proven.configParts = evidence.configParts;
  if (evidence.sourceGraph) Object.assign(proven, { sourceGraph: evidence.sourceGraph, runnerSourceHash: evidence.runnerSourceHash });
  return proven;
}

function fingerprintOf(items, evidence) {
  // The free space in the disk's message moves with every file written: the fingerprint names the diagnostic, not the figure.
  const stable = items.map(item => item.id === 'disk' ? { id: item.id, status: item.status, code: item.code } : item);
  const sorted = Object.fromEntries(Object.entries(evidence).sort(([a], [b]) => a.localeCompare(b)));
  return createHash('sha256').update(JSON.stringify({ evidence: sorted, items: stable })).digest('hex');
}

/** What the screens and the agent receive. Only a report whose every check is ok/warn and whose proofs exist may authorize Start. */
async function planReport({ root, items, evidence, timings, npmHost, chosenDevice, deviceList, selection, sourceRoot, gitSource, repository }, input) {
  const preflightFingerprint = fingerprintOf(items, evidence), proven = provenBy(evidence);
  const ready = items.every(item => ['ok', 'warn'].includes(item.status)) && PROOFS.every(name => proven[name]);
  // Beside the branch; neither this nor the session already open is evidence, so they are not part of the digest.
  const shownVersion = await shownVersionOf(sourceRoot, gitSource, repository?.manifest?.packageRoot);
  // The screens and the agent open this session instead of starting a second one.
  const running = (await findIdenticalSession(root, input, { commitSha: evidence.commitSha, deviceList: async () => chosenDevice ? [chosenDevice] : deviceList(selection.platform) }).catch(() => null)) ?? null;
  return { status: ready ? 'READY' : items.some(item => item.status === 'blocked') ? 'BLOCKED' : 'INCOMPLETE',
    items: items.map(item => ({ ...item, what: whatOf(item.id, npmHost) })), planDigest: ready ? computeSessionPlanDigest(input, proven) : null,
    evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
}

function rememberPlan(key, report) {
  if (report.status !== 'READY') { shownPlans.delete(key); return; }
  shownPlans.set(key, { at: Date.now(), report });
  if (shownPlans.size > MAX_SHOWN_PLANS) shownPlans.delete(shownPlans.keys().next().value);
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
    toolProbes = { java: () => javaProbe(), xcode: () => xcodeProbe(), jdk: servingJdk, teams: () => macTeams() }, deviceList = listTargets,
    registryPing = pingRegistry, diskStat = async directory => ({ bavail: await freeBytesOf(directory), bsize: 1 }), pruneSafe = null, deviceHost = chooseDeviceHost, install = input?.install === true,
  } = options;
  // "Verificar de novo" and a window coming back to focus ask for fresh probes: an Xcode updated meanwhile, a switched selection, a Java installed by hand.
  if (input?.fresh === true) forgetToolProbes();
  if (env === process.env) await detectSystemProxy();
  const selection = planSelection(input);
  const shownKey = JSON.stringify([root, selection, install]);
  // Start asks again right after the screen showed this plan: what it read a moment ago stands, and Start itself re-reads the commit, the dependencies and the variables.
  const shownPlan = options.reuseShown === true && input?.fresh !== true ? shownPlans.get(shownKey) : undefined;
  if (shownPlan && Date.now() - shownPlan.at < SHOWN_PLAN_MS) return shownPlan.report;
  // A native session loads the project's dev server through the Runner (Desenvolver: the folder, Testar uma branch: a fixed branch); installing leaves a complete app that does not.
  const served = selection.platform !== 'web' && !install;
  const plan = createPlan({ root, env, secretBridge, platform, portProbe, portConflict, runtimeResolver, stageSource, fingerprintDependencies, toolProbes, deviceList, registryPing, diskStat, pruneSafe,
    deviceHost, install, selection, served, planLinked: intent => planSession(intent, options) });
  for (const [id, action] of IN_ORDER) await runCheck(plan, id, action);
  await Promise.all(TOGETHER.map(([id, action]) => runCheck(plan, id, action)));
  await settleRegistry(plan);
  const report = await planReport(plan, input);
  rememberPlan(shownKey, report);
  return report;
}
