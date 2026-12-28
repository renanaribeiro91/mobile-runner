// @ts-check
import os from 'node:os';
import path from 'node:path';
import { intent } from '../../request/run/run-intent.mjs';
import { runnablePlatforms } from '../../request/projects/project-platforms.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';
import { CONFIRM } from '../../server/kit/tool-kit.constants.mjs';

/** @param {{ paths: any[], notices: any[] }} known */
const knownText = ({ paths, notices }) => [
  ...(paths.length ? ['Caminhos salvos (device_flow com goTo):', ...paths.map(path => `- "${path.name}": ${path.steps.length} ${path.steps.length === 1 ? 'passo' : 'passos'}${path.from ? `, sai de "${path.from}"` : ''}${path.changed ? ' (o app mudou: aprenda de novo)' : ''}`)] : ['Nenhum caminho salvo.']),
  ...(notices.length ? ['Avisos conhecidos:', ...notices.map(notice => `- "${notice.see}", fecha em "${notice.tap}": ${notice.on ? 'ligado' : 'desligado'} (id ${notice.id})`)] : ['Nenhum aviso conhecido.'])].join('\n');

/** The way from the place found to the server, a line per file, and what is not on this machine said as such. @param {{ calls: any[], steps: any[] }} way */
const wayText = ({ calls, steps }, /** @type {(id: string) => string} */ named) => {
  const step = (/** @type {any} */ at) => `    ${at.kind} ${named(at.project)} ${at.file}:${at.line}${at.name ? ` ${at.name}` : ''}`;
  if (!calls.length) return steps.length ? ['  Não achei chamada ao servidor a partir daqui. Fui até:', ...steps.map(step)] : ['  Daqui não consigo seguir pelo código: abra o arquivo.'];
  return calls.flatMap(call => [`  Caminho de ${[call.verb, call.address ?? `(endereço montado em outro lugar: ${call.written})`].filter(Boolean).join(' ')}:`, ...call.steps.map(step), ...(call.server ? [] : ['    servidor: não está nesta máquina'])]);
};

/** Where each term is, with each project's folder and what to do about a server that is not here said once. @param {{ results: any[], projects: any[], unread?: string[] }} found */
const codeText = ({ results, projects, unread }) => {
  const folders = projects.map(place => path.basename(place.root));
  // The id of a project is long and comes on every line: its folder says the same, unless two of them share the name.
  const named = (/** @type {string} */ id) => { const folder = folders[projects.findIndex(place => place.project === id)]; return folder && folders.indexOf(folder) === folders.lastIndexOf(folder) ? folder : id; };
  const away = results.some(({ path: way }) => way?.calls.some((/** @type {any} */ call) => !call.server));
  return [
    ...projects.map(place => `${named(place.project)} = ${place.root}${place.sha ? ` (commit ${place.sha.slice(0, 7)}, pode ser diferente da pasta)` : ''}`),
    ...results.flatMap(({ term, places, more, path: way }) => ['', `"${term}"${places.length ? '' : ': não achei. Tente um trecho menor, a rota ou o endereço da chamada.'}`,
      ...places.map((/** @type {any} */ place) => `- ${named(place.project)} ${place.file}:${place.line} · ${place.partial ? 'parecido, ' : ''}${place.why}${place.code ? ` · código em ${place.code}` : ''}\n  ${place.text}`),
      ...(more ? [`  e mais ${more} ${more === 1 ? 'arquivo' : 'arquivos'}`] : []), ...(way ? wayText(way, named) : [])]),
    ...(away ? ['', 'O código do servidor não está nesta máquina, ou não o reconheci: prove pela requisição; se precisar dele, pergunte à pessoa em que pasta está e repita com server.'] : []),
    ...(unread?.length ? ['', `Não consegui ler: ${unread.join(', ')}.`] : []),
  ].join('\n').trim();
};

/** The registered projects, their file and their code. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const projectsTools = [
  { name: 'projects_list', annotations: hints('Projetos cadastrados', true), description: 'Lista os projetos cadastrados com os ambientes e plataformas que o .mobile-runner.json da pasta de cada um oferece; noConfiguration diz que a pasta ainda não tem o arquivo.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call) {
      const projects = await call('catalog.list', {});
      // What runs comes from the project folder's .mobile-runner.json, the same source session_run uses, never the registration snapshot.
      const offers = await Promise.all(projects.map((/** @type {any} */ project) => project.problem ? null : call('session.options', { repositoryId: project.id, sourceMode: 'local' })));
      return text(projects.map((/** @type {any} */ project, /** @type {number} */ index) => {
        const options = offers[index];
        if (!options) return compact({ id: project.id, name: project.manifest?.displayName, problem: project.problem });
        return compact({ id: project.id, name: project.manifest?.displayName,
          environments: Object.entries(options.stages ?? {}).map(([id, stage]) => compact({ id, name: options.contract?.names.environments[id], description: /** @type {any} */ (stage).description })),
          variants: options.variants?.length ? options.variants : undefined,
          platforms: runnablePlatforms(options),
          noConfiguration: options.noConfiguration, unreadable: options.unreadable });
      }));
    } },
  { name: 'project_options', annotations: hints('Opções do projeto', true), description: 'O que dá para escolher em um projeto antes de planejar: branches e tags (com a atual e se há alterações na pasta), ambientes, plataformas e variantes da versão escolhida, o que ele exige (requires) e quais projetos ligados podem atendê-lo, com as sessões deles já rodando (versão, porta, quem usa) para reaproveitar, subir ao lado ou parar. Sem ref, vale a pasta do projeto. Com find (início do SHA), devolve o commit.',
    inputSchema: { type: 'object', properties: { project: string('Id do projeto (projects_list).'), ref: string('Branch, tag ou SHA da versão a consultar. Sem ele, a pasta do projeto.'), find: string('Início do SHA (7 a 64 hex) de um commit a localizar.') }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      if (args.find) return text(await call('git.branches', { repositoryId: args.project, find: args.find }));
      const selection = { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) };
      const [refs, options, linkable] = await Promise.all([call('git.branches', { repositoryId: args.project }), call('session.options', selection), call('session.linkable', selection)]);
      if (!options) return text(`O projeto ${args.project} não tem configuração que o Runner consiga ler para rodar${args.ref ? ` nesta versão (${args.ref})` : ''}. Confira o .mobile-runner.json do projeto.`);
      const named = (/** @type {Record<string, string> | undefined} */ names, /** @type {string} */ id) => names?.[id];
      return text(compact({ current: refs.current, changes: refs.changes, branches: refs.branches.slice(0, 100).map((/** @type {any} */ branch) => compact({ name: branch.name, subject: branch.subject, unpushed: branch.unpushed || undefined })),
        tags: refs.tags.slice(0, 50).map((/** @type {any} */ tag) => tag.name),
        environments: Object.entries(options.stages ?? {}).map(([id, stage]) => compact({ id, name: named(options.contract?.names.environments, id), description: /** @type {any} */ (stage).description })),
        platforms: Object.entries(options.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name),
        variants: options.contract?.names.variants && Object.keys(options.contract.names.variants).length ? options.contract.names.variants : options.variants?.length ? options.variants : undefined,
        availability: options.contract?.availability, requires: options.contract?.requires?.length ? options.contract.requires : undefined, provides: options.contract?.provides ?? undefined,
        linkable: linkable.length ? linkable : undefined, noConfiguration: options.noConfiguration, unreadable: options.unreadable }));
    } },
  { name: 'project_add', annotations: hints('Cadastrar projeto', false, false, true), description: 'Cadastra no Runner a pasta de um projeto (um repositório Git com um app Angular, Ionic ou Capacitor). A pasta não muda: o Runner só lê. Cadastrar de novo a mesma pasta devolve o projeto que já existe. Depois use project_options e session_run.',
    inputSchema: { type: 'object', properties: { path: string('Caminho da pasta do repositório; ~ vale a pasta da pessoa.'), app: string('Nome do app, quando a pasta tem mais de um.') }, required: ['path'], additionalProperties: false },
    async run(args, call) {
      const added = await call('catalog.add', { path: args.path.replace(/^~(?=\/|$)/, os.homedir()), ...(args.app ? { app: args.app } : {}) });
      const options = await call('session.options', { repositoryId: added.id, sourceMode: 'local' });
      return text(compact({ id: added.id, name: added.manifest?.displayName, platforms: runnablePlatforms(options),
        environments: Object.keys(options?.stages ?? {}), noConfiguration: options?.noConfiguration }));
    } },
  { name: 'project_remove', annotations: hints('Tirar projeto do Runner', false, true, true), description: 'Tira um projeto da lista do Runner. A pasta do projeto não é apagada; sessões em andamento dele impedem. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), confirm: string(CONFIRM) }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      const done = await call('catalog.remove', { id: args.project, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(done.removed ? `O projeto ${args.project} saiu da lista.` : `O projeto ${args.project} não estava na lista.`);
    } },
  { name: 'contract_read', annotations: hints('Ler a configuração do projeto', true), description: 'Lê o .mobile-runner.json do projeto (o contrato: ambientes, plataformas, passos e variáveis) numa versão (ref) ou na pasta. Devolve o contrato lido, o que a versão oferece, os scripts do package.json, o problema se o arquivo é inválido e um rascunho quando o projeto ainda não tem arquivo. Use antes de contract_save.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), ref: string('Branch, tag ou SHA. Sem ele, a pasta do projeto.') }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      const view = await call('contract.read', { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) });
      return text(compact({ file: view.file, version: view.version, editable: view.editable, present: view.present, contract: view.contract, invalid: view.invalid?.message, availability: view.availability, scripts: view.scripts, draft: view.draft }));
    } },
  { name: 'contract_save', annotations: hints('Salvar a configuração do projeto', false, true, true), description: 'Grava o .mobile-runner.json na pasta do projeto, validado como a tela valida (contrato fechado: cada propriedade tem papel definido, sem campos livres); só vale na branch em que a pasta está. Leia antes com contract_read e mande o contrato inteiro. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita igual, com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), contract: { type: 'object', description: 'O contrato inteiro (o conteúdo do .mobile-runner.json), como contract_read devolve.' }, ref: string('Branch da pasta; sem ele, a pasta do projeto.'), confirm: string(CONFIRM) }, required: ['project', 'contract'], additionalProperties: false },
    async run(args, call) {
      const contract = typeof args.contract === 'string' ? (() => { try { return JSON.parse(args.contract); } catch { throw new ToolError('ARGUMENT_INVALID'); } })() : args.contract;
      const done = await call('contract.save', { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }), contract, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Salvei ${done.file} (branch ${done.branch}).${done.missingScripts?.length ? ` Scripts que o contrato chama e o package.json não tem: ${done.missingScripts.join(', ')}.` : ''}`);
    } },
  { name: 'project_screens', annotations: hints('O que o agente lembra do app', false, false, true), description: 'O que o Runner já conhece das telas de um projeto. list: caminhos salvos e avisos. notice_add: ensina um aviso informativo que atrapalha (see é um trecho do aviso, tap o botão que o fecha); ele nasce desligado. notice_on só quando a pessoa pedir: daí em diante o Runner fecha o aviso ao agir pelo agente e conta na atividade. notice_off, notice_remove e path_remove desfazem. Avisos que gravam, apagam, compram ou aceitam algo são recusados. Para salvar um caminho, use device_flow com saveAs.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), op: { enum: ['list', 'notice_add', 'notice_on', 'notice_off', 'notice_remove', 'path_remove'], description: 'Padrão list.' },
      see: string('Trecho do aviso, ex.: "Novidades da versão".'), tap: string('Nome do botão que fecha, ex.: "Agora não".'), id: string('Id do aviso (list).'), name: string('Nome do caminho, em path_remove.') }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      const { project, op = 'list', ...rest } = args;
      const known = await call(op === 'list' ? 'screens.known' : 'screens.change', { repositoryId: project, ...(op === 'list' ? {} : { op, ...compact(rest) }) });
      return text(`${op === 'notice_add' ? 'Aviso guardado, desligado. Pergunte à pessoa se quer ligá-lo.\n' : ''}${knownText(known)}`);
    } },
  { name: 'project_variables', annotations: hints('Variáveis do projeto', true), description: 'Quais variáveis o projeto pede num ambiente e plataforma, e quais já estão preenchidas ou faltam. Só os nomes: os valores ficam fora do agente, e quem preenche é a pessoa na aba Variáveis do Runner.',
    inputSchema: { type: 'object', properties: { project: intent.project, environment: intent.environment, platform: { enum: ['web', 'android', 'ios'] }, variant: intent.variant }, required: ['project', 'environment', 'platform'], additionalProperties: false },
    async run(args, call) {
      const { fields } = await call('secrets.status', { repositoryId: args.project, stage: args.environment, platform: args.platform, variant: args.variant ?? '' });
      const lines = fields.map((/** @type {any} */ field) => `- ${field.key}: ${field.present ? 'preenchida' : field.optional ? 'vazia (opcional)' : 'falta'}`);
      return text(fields.length ? lines.join('\n') : 'Este projeto não pede variáveis aqui.');
    } },
  { name: 'code_find', sessionOptional: true, annotations: hints('Achar no código', true), description: 'Acha onde um fluxo está no código, sem ler o repositório: mande de uma vez, em terms, os textos da tela, as rotas, os endereços das chamadas e os erros. Devolve até 3 lugares por termo, com projeto, arquivo, linha, trecho e motivo (define a rota, faz a chamada, texto da tela, usa a tradução). Com session, procura no código que a sessão roda (a pasta ou o commit da branch) e nos projetos ligados a ela; depois nos outros cadastrados. Com follow, mostra também o caminho a partir do lugar achado: tela, componente, serviço, chamada e, se o código do servidor estiver na máquina, a linha que responde. Só lê. Use antes de abrir arquivos e abra só o trecho apontado.',
    inputSchema: { type: 'object', properties: { terms: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10, description: 'O que procurar, um item por termo: "Meus pedidos", "/pedidos/12", "GET https://api.exemplo.com/pedidos", "Cannot read properties".' },
      session: string('Id da sessão do app, quando há uma.'), project: string('Id ou nome do projeto, quando não há sessão. Sem os dois, procura em todos os cadastrados.'),
      follow: { type: 'boolean', description: 'true: segue do lugar achado até a chamada e o servidor, arquivo por arquivo. Use para explicar um defeito.' }, server: string('Pasta do código do servidor, só quando a pessoa disser onde está.') }, required: ['terms'], additionalProperties: false },
    async run(args, call) {
      const done = await call('code.find', compact({ sessionId: args.session, repositoryId: args.session ? undefined : args.project, terms: args.terms, follow: args.follow, server: args.server }));
      return text(codeText(done));
    } },
];
