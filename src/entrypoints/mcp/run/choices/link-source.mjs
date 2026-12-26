// @ts-check
import { label } from '../../../../shared/domain/values/choice/resolution.mjs';
import { Stop, orQuestion, pick } from '../../request/question/ask.mjs';
import { asChoice } from '../../request/projects/projects.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */

/**
 * Switches one linked project of a running session between the provider's own code and the published address (same session, only its server restarts).
 * @param {any} args @param {Call} call
 * @returns {Promise<string>}
 */
async function relink(args, call) {
  if (!args.session || !args.project || !['local', 'published'].includes(args.source)) throw new Stop('Informe session, project (o projeto ligado) e source ("local" para o código dele, "published" para o endereço publicado).');
  /** @type {any[]} */
  const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
  const session = sessions.find(item => item.id === args.session);
  if (!session) throw new Stop(`A sessão ${args.session} não existe.`);
  const linked = (session.links ?? []).map((/** @type {any} */ link) => {
    const project = catalog.find((/** @type {any} */ item) => item.id === link.repositoryId);
    return { ...(project ? asChoice(project) : {}), id: link.repositoryId };
  });
  if (!linked.length) throw new Stop('Esta sessão não usa nenhum projeto ligado.');
  const project = pick('Projeto ligado', args.project, linked, 'project');
  const result = await call('session.relink', { sessionId: args.session, repositoryId: project.id, source: args.source });
  const now = result?.links?.find((/** @type {any} */ link) => link.repositoryId === project.id)?.source ?? args.source;
  return now === 'published'
    ? `${label(project)}: o app agora usa o endereço publicado. Só o servidor do app reiniciou. A sessão de ${label(project)} continua rodando; use session_stop nela se não for mais usar.`
    : `${label(project)}: o app agora usa o seu código. Só o servidor do app reiniciou.`;
}

/** @param {any} args @param {Call} call @returns {Promise<string>} */
export async function linkSource(args, call) {
  const done = await orQuestion(() => relink(args, call));
  return 'question' in done ? done.question : done.id;
}
