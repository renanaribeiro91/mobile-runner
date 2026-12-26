// @ts-check
import { string } from '../../server/kit/tool-kit.mjs';

export const intent = { project: string('Id do projeto (projects_list).'), environment: string('Id do ambiente do projeto (projects_list).'), platform: { enum: ['web', 'android', 'ios'] }, variant: string('Variante do projeto, quando ele declara variantes (projects_list).'),
  ref: string('Branch, tag ou SHA a rodar. Sem ele, usa a pasta do projeto (Live Reload).'), device: string('Id do aparelho (devices_list).'),
  linkTo: { type: 'array', maxItems: 16, items: { type: 'object', required: ['project'], properties: { project: string('Id do projeto cadastrado (projects_list).'), ref: string('Branch ou tag do projeto. Sem ele, usa a pasta dele.') } },
    description: 'Projetos cadastrados que esta sessão usa, um para cada item de requires. O Runner reaproveita a sessão dele na mesma versão ou inicia o projeto junto.' } };
/** @param {any} args */
export function buildIntent(args) {
  return { repositoryId: args.project, stage: args.environment, platform: args.platform, variant: args.variant ?? '',
    ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }),
    ...(args.device ? { device: args.device } : {}), ...(Array.isArray(args.linkTo) && args.linkTo.length ? { links: args.linkTo.map(({ project, ref }) => ref ? { repositoryId: project, sourceMode: 'ref', ref } : { repositoryId: project, sourceMode: 'local' }) } : {}) };
}
