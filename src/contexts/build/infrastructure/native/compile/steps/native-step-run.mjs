import path from 'node:path';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { DISK_FULL_OUTPUT } from '../../../../../../shared/files/disk/disk-free.constants.mjs';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { childRegistry } from '../../../../../../shared/process/execution/child/child-registry.mjs';
import { redactValues } from '../../../../../../shared/text/secrets/sanitize.mjs';
import { resolveCommand, sessionWorkspace } from '../../../../../toolchain/infrastructure/environment/login/project-command.mjs';
import { detectNativeCause } from '../../../../domain/native-cause.mjs';
import { buildFailureCause, nativeFailureCode } from '../../../../domain/native-repair.mjs';
import { NATIVE_CAUSES } from '../../../../domain/native-repair.constants.mjs';
import { freeOrUnknown } from '../build/native-compile.mjs';
import { withoutCi } from '../build/native-env.mjs';
import { fitToXcode } from '../../xcode/fit-to-xcode.mjs';
import { repairNativeCause } from '../repair/native-repair.mjs';
import { gradleDaemonPids } from '../../gradle/gradle-daemons.mjs';
import { runStep } from '../../../steps/run-step.mjs';
import { saveStepOutput } from '../../../steps/step-output.mjs';
import { DISK_ALMOST_FULL } from './native-step-run.constants.mjs';

/** The warm daemon a build starts outlives it on purpose (the next build is faster); the Runner records it, so it ends with the Runner. One that was already running is not the Runner's and is never touched. */
async function recordingDaemons(work) {
  const before = await gradleDaemonPids();
  try { return await work(); }
  finally { for (const pid of await gradleDaemonPids()) if (!before.has(pid)) await childRegistry.remember(pid); }
}

/** Says what the step printed and why it failed, and gives the failure to raise. */
async function stepFailure(result, detected, { step, number, label, work, sessionRoot, secretValues, repairs, log }) {
  await log('error', 'NATIVE_STEP_FAILED', `O passo ${number} falhou (código ${result.code}): ${label}`);
  // A step that dies silently on a full disk looks like a project failure: say so when the disk is the likelier cause.
  const free = await freeOrUnknown(work);
  if (free < DISK_ALMOST_FULL) await log('warn', 'DISK_FULL', `O disco está quase cheio (${Math.round(free / 1024 ** 2)} MB livres): o passo pode ter falhado por falta de espaço. Libere espaço em Ajustes e rode de novo.`);
  // The event log keeps only recognised lines; without the end of the raw output the real cause would be lost.
  const workspace = sessionWorkspace(sessionRoot);
  const dump = await saveStepOutput(sessionRoot, number, result.output, secretValues, workspace);
  if (dump) await log('info', 'NATIVE_STEP_OUTPUT', `O fim da saída do passo ${number} foi salvo para consulta.\nArquivo: ${path.basename(dump)}, na pasta da sessão.`);
  // What the tool itself said went wrong goes with the failure, so the person reads the cause and not only that the build failed.
  const cause = buildFailureCause(result.output, step);
  return new RunnerError(nativeFailureCode(detected?.cause), { step: number, exitCode: result.code, repairs, ...(cause ? { cause: redactValues(cause, secretValues).split(workspace + path.sep).join('') } : {}) });
}

/** Runs one step until it succeeds: a failure the Runner knows is repaired once and the step runs again, any other ends the build with its cause. */
export async function runNativeStep(argv, job) {
  const { step, number, label, work, sessionRoot, platform, nodePath, npmCliPath, cliPath, childEnv, ciGiven, secretValues, logStore, log, signal, idleMs, beautifier, policy, repairs } = job;
  const compiles = Boolean(step.gradle || step.xcode);
  const env = compiles ? withoutCi(childEnv, ciGiven) : childEnv;
  const execute = async (command, directory = path.join(work, step.cwd ?? '')) => {
    const { file, args } = await resolveCommand(command, { work, nodePath, npmCliPath, cliPath });
    const rawPath = compiles ? await ownedPath(sessionRoot, `native-step-${number}.raw.log`).catch(() => null) : null;
    const run = () => runStep({ file, args, cwd: directory, env, logStore, secretValues, workspaceRoot: sessionWorkspace(sessionRoot), signal, idleMs, rawPath, beautifier: step.xcode ? beautifier() : null });
    return step.gradle ? recordingDaemons(run) : run();
  };
  let result = await execute(argv);
  while (result.code !== 0) {
    // The tool ran out of disk halfway (xcodebuild, gradle, npm or pod): that is the cause, whatever else its output says.
    if (DISK_FULL_OUTPUT.test(result.output)) {
      await log('error', 'NATIVE_STEP_FAILED', `O passo ${number} falhou por falta de espaço em disco (código ${result.code}): ${label}`);
      throw new RunnerError('NATIVE_DISK_INSUFFICIENT', { step: number, exitCode: result.code });
    }
    const detected = detectNativeCause(result.output, step);
    if (!detected || !policy.shouldRepair(detected.cause)) throw await stepFailure(result, detected, job);
    const { repairCode } = NATIVE_CAUSES[detected.cause];
    const applied = await repairNativeCause(detected, { work, platform, argv, execute, childEnv, signal });
    repairs.push({ code: repairCode, step: number, action: applied?.action ?? null });
    await log(applied ? 'warn' : 'error', repairCode, applied ? `O passo ${number} parou por uma falha conhecida e o Runner já corrigiu: ${applied.action}. Os erros acima foram tratados; repetindo o passo.` : 'Reparo automático indisponível nesta máquina.');
    if (!applied) throw new RunnerError(nativeFailureCode(detected.cause), { step: number, exitCode: result.code, repairs });
    signal?.throwIfAborted();
    // A repair that installs the pods again writes their project again.
    if (step.xcode) await fitToXcode(work);
    result = await execute(applied.argv ?? argv);
  }
}
