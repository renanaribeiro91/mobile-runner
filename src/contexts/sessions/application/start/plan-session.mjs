import { commandText, expandArguments } from '../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { freeBytesOf } from '../../../../shared/files/disk/disk-free.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { detectSystemProxy } from '../../../../shared/network/system-proxy.mjs';
import { portFree } from '../../../../shared/process/ports/ports.mjs';
import { oldestTarget } from '../../../build/infrastructure/native/xcode/ios-target.mjs';
import { chooseDeviceHost } from '../../../device-route/infrastructure/host/device-host.mjs';
import { macSigning } from '../../../devices/infrastructure/ios/device/signing/signing-team.mjs';
import { deviceFacts } from '../../../devices/infrastructure/inventory/identity/device-identity.mjs';
import { listTargets } from '../../../devices/infrastructure/inventory/list/device-targets.mjs';
import { resolveRunProfile } from '../../../projects/application/execution/run-profile.mjs';
import { resolveProjectRun } from '../../../projects/domain/run/project-run.mjs';
import { dependencyKey } from '../../../source/infrastructure/dependencies/key/dependency-key.mjs';
import { stageGitSource } from '../../../source/infrastructure/git/sources/git-stage.mjs';
import { pingRegistry } from '../../../source/infrastructure/dependencies/registry/registry-ping.mjs';
import { servingJdk } from '../../../toolchain/infrastructure/java/jdk.mjs';
import { resolveNode } from '../../../toolchain/infrastructure/node/resolve/resolve-node.mjs';
import { forgetToolProbes, javaProbe, xcodeProbe } from '../../../toolchain/infrastructure/environment/tools/tool-probes.mjs';
import { settleRegistry } from '../plan/machine/check-dependencies.mjs';
import { diagnostic } from '../plan/report/plan-report.mjs';
import { planSelection } from '../plan/selection/plan-selection.mjs';
import { fixedPortConflict } from '../stop/port-conflict.mjs';
import { SHOWN_PLAN_MS, MAX_SHOWN_PLANS, IN_ORDER, TOGETHER } from './plan-session.constants.mjs';
import { planReport } from './plan-report.mjs';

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
    toolProbes = { java: () => javaProbe(), xcode: () => xcodeProbe(), oldestIos: oldestTarget, jdk: servingJdk, signing: () => macSigning() }, deviceList = listTargets, factsOf = deviceFacts,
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
  const plan = createPlan({ root, env, secretBridge, platform, portProbe, portConflict, runtimeResolver, stageSource, fingerprintDependencies, toolProbes, deviceList, deviceFacts: factsOf, registryPing, diskStat, pruneSafe,
    deviceHost, install, selection, served, planLinked: intent => planSession(intent, options) });
  for (const [id, action] of IN_ORDER) await runCheck(plan, id, action);
  await Promise.all(TOGETHER.map(([id, action]) => runCheck(plan, id, action)));
  await settleRegistry(plan);
  const report = await planReport(plan, input);
  rememberPlan(shownKey, report);
  return report;
}
