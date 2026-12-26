import { createHash } from 'node:crypto';
import { resolveConfiguration } from '../../../../projects/application/configuration/document/configuration.mjs';
import { withProjectFields } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../../projects/application/contract/reading/project-contract.constants.mjs';
import { loadConfigurationContract, requiredFields } from '../../../../projects/infrastructure/contracts/config-contracts.mjs';
import { computeConfigDigest, configDigestParts } from '../../../domain/plan/plan-digest.mjs';
import { getPlanDigestKey } from '../../../infrastructure/plan-digest-key.mjs';
import { issue, pending } from '../report/plan-report.mjs';

export async function checkConfig(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir a configuração.');
  const variants = plan.repository.manifest.variants;
  if (variants.length && !variants.includes(plan.selection.variant)) return issue('CONFIG_INVALID', `Selecione a variante: ${variants.join(', ')}.`);
  plan.contract = withProjectFields(await loadConfigurationContract(plan.repository.id, plan.root), plan.projectContract, { owns: plan.projectRun?.declared });
  if (plan.contract.status === 'AUDIT_CANDIDATE' && !plan.runProfile) {
    // No run profile because the chosen code could not be read is not a missing "start" script.
    return pending(plan.evidence.commitSha ? `Este app não tem o script "start" no package.json. Configure o projeto no ${PROJECT_CONTRACT_FILE}.` : plan.branchPending('a configuração'));
  }
  const fields = requiredFields(plan.contract, { ...plan.selection, manifest: plan.repository.manifest });
  plan.evidence.contractDigest = createHash('sha256').update(JSON.stringify(plan.contract)).digest('hex');
  const configuration = await resolveConfiguration({
    manifest: plan.repository.manifest, contract: plan.contract, selection: plan.selection, secretBridge: plan.secretBridge, env: plan.env, root: plan.root,
  });
  const values = Object.fromEntries(fields.filter(field => Object.hasOwn(configuration.values, field.key))
    .map(field => [field.key, configuration.values[field.key]]));
  const key = await getPlanDigestKey(plan.root);
  plan.evidence.configDigest = computeConfigDigest(plan.contract, fields, values, plan.runProfile, key);
  plan.evidence.configParts = configDigestParts(plan.contract, fields, values, plan.runProfile, key);
  // A variable the person did not fill in here is not sent: the project's own definition (scripts, its .env, gradle.properties) stands, so nothing is missing.
  return { status: 'ok', quiet: true, message: 'Configuração do ambiente pronta.' };
}

export async function checkStage(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir o ambiente.');
  if (!plan.evidence.commitSha) return pending(plan.branchPending('o ambiente'));
  if (!Object.hasOwn(plan.repository.manifest.stages, plan.selection.stage)) return issue('STAGE_UNSUPPORTED', 'Este ambiente não existe no projeto. Escolha outro ambiente.');
  if (!plan.runProfile) return { status: 'ok', quiet: true, message: 'Ambiente configurado.' };
  if (!plan.evidence.commitSha) return pending(plan.branchPending('o comando do ambiente'));
  if (plan.runProfile.command) return { status: 'ok', message: `Comando: ${plan.runProfile.command.join(' ')}.` };
  // Live Reload on a device serves the Web app: it needs the same Web command the Start will run.
  if (plan.served) {
    const { web, profile } = plan.liveWebProfile();
    if (!profile?.command || web.missing.length) {
      return issue('LIVE_RELOAD_PROFILE_REQUIRED', plan.selection.sourceMode === 'local'
        ? `Sem o servidor web configurado para este ambiente, o app é instalado empacotado, sem Live Reload: alterações no código só chegam ao aparelho com uma nova sessão. Para ter Live Reload, configure a Web deste ambiente no ${PROJECT_CONTRACT_FILE}.`
        : `Sem o servidor web configurado para este ambiente, o app abre completo no aparelho e o Runner só o observa. Para testar a branch pelo Runner, configure a Web deste ambiente no ${PROJECT_CONTRACT_FILE}.`, 'warn');
    }
  }
  const prep = plan.runProfile.steps?.length ? plan.runProfile.steps.map(argv => argv.join(' ')).join(' → ') : 'build do projeto + cap copy';
  return { status: 'ok', message: `Build: ${prep}, depois ${plan.selection.platform === 'android' ? 'Gradle' : 'Xcode'}.` };
}
