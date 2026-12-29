import { hasFixedPort } from '../../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { portReleased } from '../../../../../shared/process/ports/port-wait.mjs';
import { argumentVariables } from '../../../../build/domain/steps/server-variables.mjs';
import { diskVerdict, gibText } from '../../../../toolchain/domain/check-copy.mjs';
import { GIB } from '../../../../toolchain/domain/check-copy.constants.mjs';
import { issue, pending } from '../report/plan-report.mjs';
import { NATIVE_BUILD_MIN_GIB } from './check-machine.constants.mjs';

export async function checkDisk(plan) {
  let space = await plan.diskStat(plan.root);
  let free = space.bavail * space.bsize;
  if (!Number.isSafeInteger(free)) return pending('Não foi possível medir o espaço em disco.');
  const nativeMinimum = NATIVE_BUILD_MIN_GIB[plan.selection.platform];
  let freedText = '';
  // Below what a native build usually needs, the Runner first frees what it can rebuild (the same safe prune as "Liberar espaço").
  if (nativeMinimum && free < nativeMinimum * GIB) {
    const pruned = await plan.pruneSafe?.({ root: plan.root, groups: ['sessions', 'artifacts'] }).catch(() => null);
    if (pruned?.bytesFreed > 0) { space = await plan.diskStat(plan.root); free = space.bavail * space.bsize; freedText = ` Liberei ${gibText(pruned.bytesFreed)} GB de cópias e apps antigos do Runner.`; }
  }
  return diskVerdict(free, { nativeMinimumGib: nativeMinimum, build: plan.selection.platform === 'ios' ? 'iOS' : 'Android', freedText });
}

export async function checkPort(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir a porta.');
  if (!plan.evidence.commitSha) return pending(plan.branchPending('a porta'));
  // A native app in Live Reload loads the Web server of its environment: it needs the same port the Start will take.
  const serverProfile = plan.selection.platform === 'web' ? plan.runProfile : plan.served && plan.selectedPackageText ? plan.liveWebProfile().profile : null;
  if (plan.selection.platform !== 'web' && !hasFixedPort(serverProfile?.command)) return { status: 'ok', quiet: true, message: 'Não precisa de porta local.' };
  const first = serverProfile?.port ?? plan.repository.manifest.devServer?.port;
  if (!Number.isInteger(first) || first < 1 || first > 65535) return issue('MANIFEST_INVALID', 'A porta padrão do projeto é inválida.');
  if (hasFixedPort(serverProfile?.command)) {
    if (!(await plan.portProbe(first))) {
      const { message, action, releaseMs } = await plan.portConflict(plan.root, first);
      if (!releaseMs || !(await portReleased(first, { probe: plan.portProbe, waitMs: releaseMs }))) return { ...issue('PORT_IN_USE', message), ...(action ? { action } : {}) };
    }
    if (plan.selection.platform === 'web') {
      plan.evidence.portObserved = first;
      if (plan.evidence.pipeline) plan.showPipeline(argumentVariables(first));
    }
    return { status: 'ok', observedPort: first, reserved: false, message: `Porta ${first} livre.` };
  }
  // Bound the search. The later Start must still atomically own its port.
  const last = Math.min(65535, first + 20);
  for (let port = first; port <= last; port++) {
    if (await plan.portProbe(port)) {
      plan.evidence.portObserved = port;
      if (plan.evidence.pipeline) plan.showPipeline(argumentVariables(port));
      if (port !== first) return { ...issue('PORT_IN_USE', `A porta ${first} está ocupada; a sessão usará a ${port}.`, 'warn'), observedPort: port, reserved: false };
      return { status: 'ok', observedPort: port, reserved: false, message: `Porta ${port} livre.` };
    }
  }
  return issue('PORT_IN_USE', `As portas ${first} a ${last} estão ocupadas. Pare as sessões ou programas que as usam e tente de novo.`);
}
