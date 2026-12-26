import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { forSourceMode } from '../../../../projects/application/registration/catalog.mjs';
import { readHead } from '../../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { resolveLinks } from '../../links/project-links.mjs';
import { versionOf, versionText } from '../../links/link-version.mjs';
import { issue, pending } from '../report/plan-report.mjs';

/** What the person reads when the linked projects could not be worked out. */
function linkFailure(error) {
  if (error?.code === 'LINKED_PROVIDER_FAILED') return issue('LINKED_PROVIDER_FAILED', `${error.details.provider}: ${error.details.reason}`);
  if (error?.code === 'REMOTE_LINK_DUPLICATE') return issue('REMOTE_LINK_DUPLICATE', 'Dois projetos ligados atendem o mesmo item de requires: deixe só um para cada.');
  if (error?.code === 'REMOTE_LINK_PROVIDER_ENVIRONMENT') return issue('REMOTE_LINK_PROVIDER_ENVIRONMENT', `${error.details.provider} tem mais de um ambiente Web ou nenhum: deixe só um no arquivo do projeto para o Runner saber qual iniciar.`);
  if (error?.code === 'REMOTE_LINK_UNVERIFIED' && error.details?.reason) return issue('REMOTE_LINK_UNVERIFIED', `${error.details.provider ? `${error.details.provider}: ` : ''}${error.details.reason} Escolha outra versão ou desligue Do seu código.`);
  return issue('REMOTE_LINK_UNVERIFIED', errorMessages.REMOTE_LINK_UNVERIFIED);
}

/** Why a linked project that has to start cannot, with the action that solves it. */
function providerBlocked(report, { name, provider }, linked) {
  const blocker = report.items.find(item => item.status === 'blocked') ?? report.items.find(item => item.status === 'pending');
  // Another version of the same project holds the fixed port: say whose it is and how to run both.
  const other = blocker?.code === 'PORT_IN_USE' && linked.find(item => item.repository.id === provider.id)?.live[0];
  if (other) {
    const there = versionText(versionOf(other), other.commit?.branch);
    return { ...issue('PORT_IN_USE', `O ${name} usa a porta ${/\d+/.exec(blocker.message)?.[0]} fixa, e ela está em uso pela sessão em ${there}. Só uma versão dele roda por vez.`),
      action: { kind: 'stop-session', sessionId: other.id, label: 'Parar a outra e usar esta', project: name, users: other.users } };
  }
  return { ...issue(blocker?.code ?? 'LINKED_PROVIDER_NOT_READY', `${name} não pode iniciar: ${blocker?.message ?? 'a verificação dele não terminou.'}`), ...(blocker?.action ? { action: blocker.action } : {}) };
}

export async function checkRemote(plan) {
  if (!plan.repository || !plan.evidence.commitSha) return pending('Outro projeto conferido depois das dependências.');
  // A project contract owns how it uses a linked address: the Runner only hands it over (AD-15).
  if (plan.selection.links && plan.selection.platform !== 'web' && plan.install) {
    return issue('INSTALL_LINKS_UNSUPPORTED', errorMessages.INSTALL_LINKS_UNSUPPORTED);
  }
  if (!plan.selection.links) return { status: 'ok', quiet: true, message: 'Usa o endereço padrão do app para os outros projetos.' };
  let linked;
  try { linked = await resolveLinks(plan.root, plan.projectContract, plan.selection.links, plan.repository.id); }
  catch (error) { return linkFailure(error); }
  const lines = [], starting = [];
  for (const { repository: provider, version, running, web } of linked) {
    const name = provider.manifest.displayName;
    const chosen = versionText(version, (await readHead(forSourceMode(provider, 'local').checkoutPath).catch(() => ({}))).branch);
    if (running) { lines.push(`${name}: ${chosen}, já em execução`); continue; }
    lines.push(`${name}: ${chosen}, inicia com a sessão`);
    starting.push({ provider, web, version, name });
  }
  // A provider that has to start is planned like any session of its own: its first blocker is the answer.
  const reports = await Promise.all(starting.map(({ provider, web, version }) => plan.planLinked({ repositoryId: provider.id, stage: web.environment, platform: 'web', variant: web.variant,
    sourceMode: version.sourceMode, ...(version.ref ? { ref: version.ref } : {}) })));
  for (const [index, report] of reports.entries()) {
    if (report.status === 'READY') continue;
    return providerBlocked(report, starting[index], linked);
  }
  return { status: 'ok', message: `O app recebe o endereço de cada projeto ligado. ${lines.join('; ')}.` };
}
