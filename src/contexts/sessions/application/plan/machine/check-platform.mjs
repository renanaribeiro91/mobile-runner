import path from 'node:path';
import { nativeChoice } from '../../../../../shared/domain/sessions/pipeline/pipeline.mjs';
import { appleAccountVerdict } from '../../../../devices/domain/identity/apple/apple-account.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../../projects/application/contract/reading/project-contract.constants.mjs';
import { readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { requiredFields } from '../../../../projects/infrastructure/contracts/config-contracts.mjs';
import { issue, pending } from '../report/plan-report.mjs';
import { checkTools } from './check-tools.mjs';
import { checkDevice } from './check-device.mjs';

/** The flavor or scheme to build, when the project has more than one and the environment does not say which. */
function choiceProblem({ selection: { platform, stage }, nativeFacts, runProfile, repository }) {
  const choice = nativeChoice(platform, stage, { flavors: (nativeFacts?.android?.flavors ?? []).map(flavor => flavor.name),
    schemes: nativeFacts?.ios?.schemes ?? [], chosen: platform === 'android' ? runProfile?.flavor : runProfile?.scheme,
    mapped: repository.manifest.platforms?.android?.flavorByStage?.[stage] });
  return choice?.needed ? issue(choice.kind === 'flavor' ? 'ANDROID_FLAVOR_REQUIRED' : 'IOS_SCHEME_REQUIRED', `Escolha a variante do ambiente "${stage}": ${choice.options.join(', ')}.`) : null;
}

/** Only an app built for a real iPhone is signed: the account matters there and nowhere else. */
async function accountNotes({ chosenDevice, toolProbes, repository }, teams) {
  if (!chosenDevice?.physical || !teams || !toolProbes.teams) return [];
  const { ok, message } = appleAccountVerdict({ teams: await toolProbes.teams(), projects: [{ name: repository.manifest.displayName ?? 'Este projeto', teams }] });
  return ok ? [] : [{ code: 'APPLE_ACCOUNT_MISSING', message }];
}

/** android/ is often gitignored: only the project's own scripts (cap add android, a generator script) can create it. */
async function nativeProjectProblem({ selection, projectRun, sourceRoot, gitSource, repository }) {
  if (selection.platform !== 'android' || projectRun?.declared) return null;
  const gradlew = await readRevisionFile(sourceRoot, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', 'android/gradlew'), true).catch(() => null);
  return gradlew === null ? issue('NATIVE_PROJECT_MISSING', `Esta versão do código não tem o projeto Android e o ${PROJECT_CONTRACT_FILE} não configura um script que o gere. Configure o Android no ${PROJECT_CONTRACT_FILE}.`) : null;
}

/** What does not stop the session goes with the final result as a warning: every other check (project, devices, images, LAN) still runs. */
const withNotes = (result, notes) => result.status === 'blocked' || !notes.length ? result : { ...result, status: 'warn', code: result.code ?? notes[0].code, message: [result.message, ...notes.map(note => note.message)].join(' ') };

export async function checkPlatform(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir a plataforma.');
  // Without the chosen code there is no .mobile-runner.json: checking the registration instead would report false problems.
  if (!plan.evidence.commitSha) return pending(plan.branchPending('a plataforma'));
  if (!plan.contract) return pending('A plataforma é conferida depois da configuração.');
  requiredFields(plan.contract, { ...plan.selection, manifest: plan.repository.manifest });
  const { platform } = plan.selection;
  if (platform === 'ios' && plan.platform !== 'darwin') return issue('PLATFORM_UNSUPPORTED', 'iOS requer macOS.');
  const choice = choiceProblem(plan);
  if (choice) return choice;
  if (platform === 'web') return { status: 'ok', quiet: true, message: 'Roda no navegador.' };
  const tools = await checkTools[platform](plan);
  const problem = tools.problem ?? await nativeProjectProblem(plan);
  if (problem) return problem;
  const result = await checkDevice(plan);
  return withNotes(result, [...(tools.notes ?? []), ...await accountNotes(plan, tools.teams)]);
}
